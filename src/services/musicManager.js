import { spawn } from 'node:child_process';
import {
  AudioPlayerStatus,
  NoSubscriberBehavior,
  StreamType,
  VoiceConnectionStatus,
  createAudioPlayer,
  createAudioResource,
  entersState,
  joinVoiceChannel,
} from '@discordjs/voice';
import ffmpegStatic from 'ffmpeg-static';
import { getGuildSettings, saveGuildSettings } from '../database/db.js';
import { findAutoplayTrack, resolveStreamUrl } from '../providers/music/musicProvider.js';
import { logger } from '../utils/logger.js';

const IDLE_DISCONNECT_MS = 3 * 60 * 1000;
const EMPTY_CHANNEL_DISCONNECT_MS = 30 * 1000;
const MAX_RECENT_HISTORY = 25;

function getFfmpegBinary() {
  return process.env.FFMPEG_PATH || ffmpegStatic;
}

class GuildQueue {
  constructor(guildId, textChannel) {
    const saved = getGuildSettings(guildId);

    this.guildId = guildId;
    this.textChannel = textChannel ?? null;
    this.voiceChannelId = null;
    this.connection = null;
    this.player = createAudioPlayer({
      behaviors: {
        noSubscriber: NoSubscriberBehavior.Pause,
      },
    });

    this.tracks = [];
    this.currentTrack = null;
    this.currentResource = null;
    this.ffmpegProcess = null;
    this.recentTrackKeys = [];

    this.volume = saved.volume;
    this.autoplay = saved.autoplay;
    this.repeatMode = saved.repeatMode; // 'off' | 'track' | 'queue'

    this.playbackStartedAt = null;
    this.pausedAt = null;
    this.totalPausedMs = 0;

    this.stopping = false;
    this.skipping = false;
    this.advancing = false;
    this.idleTimer = null;
    this.emptyTimer = null;
    this.onTrackStart = null;
    this.onTrackError = null;
    this.onQueueEmpty = null;

    this.#bindPlayerEvents();
  }

  #bindPlayerEvents() {
    this.player.on(AudioPlayerStatus.Idle, () => {
      this.#killFfmpeg();
      this.currentResource = null;
      this.pausedAt = null;
      this.totalPausedMs = 0;
      this.playbackStartedAt = null;

      if (this.stopping) {
        this.stopping = false;
        this.skipping = false;
        return;
      }

      const naturalEnd = !this.skipping;
      this.skipping = false;
      void this.playNext({ naturalEnd });
    });

    this.player.on(AudioPlayerStatus.Paused, () => {
      if (!this.pausedAt) {
        this.pausedAt = Date.now();
      }
    });

    this.player.on(AudioPlayerStatus.Playing, () => {
      if (this.pausedAt) {
        this.totalPausedMs += Date.now() - this.pausedAt;
        this.pausedAt = null;
      }
      this.clearIdleTimer();
    });

    this.player.on('error', (error) => {
      const failedTrack = this.currentTrack;
      logger.error('AudioPlayer', `Playback error in guild ${this.guildId}.`, error);
      this.#killFfmpeg();
      this.currentResource = null;

      if (typeof this.onTrackError === 'function' && failedTrack) {
        void this.onTrackError(this, failedTrack, error);
      }

      if (!this.stopping) {
        void this.playNext({ naturalEnd: false });
      }
    });
  }

  #killFfmpeg() {
    if (this.ffmpegProcess) {
      const proc = this.ffmpegProcess;
      this.ffmpegProcess = null;
      try {
        proc.stdout?.removeAllListeners('error');
        proc.stderr?.removeAllListeners('data');
        proc.removeAllListeners('error');
        if (!proc.killed) {
          proc.kill('SIGKILL');
        }
      } catch {
        // Ignore process teardown errors
      }
    }
  }

  #recordRecent(track) {
    if (!track) return;
    const key = `${track.provider}:${track.id}`;
    this.recentTrackKeys = this.recentTrackKeys.filter((item) => item !== key);
    this.recentTrackKeys.push(key);
    if (this.recentTrackKeys.length > MAX_RECENT_HISTORY) {
      this.recentTrackKeys.shift();
    }
  }

  clearIdleTimer() {
    if (this.idleTimer) {
      clearTimeout(this.idleTimer);
      this.idleTimer = null;
    }
  }

  scheduleIdleDisconnect(onDisconnect) {
    this.clearIdleTimer();
    this.idleTimer = setTimeout(() => {
      if (!this.currentTrack && this.tracks.length === 0) {
        logger.info('Voice', `Disconnecting idle player in guild ${this.guildId}.`);
        onDisconnect?.();
      }
    }, IDLE_DISCONNECT_MS);
    this.idleTimer.unref?.();
  }

  clearEmptyTimer() {
    if (this.emptyTimer) {
      clearTimeout(this.emptyTimer);
      this.emptyTimer = null;
    }
  }

  scheduleEmptyDisconnect(onDisconnect) {
    this.clearEmptyTimer();
    this.emptyTimer = setTimeout(() => {
      logger.info('Voice', `Disconnecting from empty voice channel in guild ${this.guildId}.`);
      onDisconnect?.();
    }, EMPTY_CHANNEL_DISCONNECT_MS);
    this.emptyTimer.unref?.();
  }

  getElapsedSeconds() {
    if (!this.playbackStartedAt) return 0;
    const now = this.pausedAt ?? Date.now();
    return Math.max(0, Math.floor((now - this.playbackStartedAt - this.totalPausedMs) / 1000));
  }

  isPaused() {
    return this.player.state.status === AudioPlayerStatus.Paused;
  }

  isPlaying() {
    return Boolean(this.currentTrack) && (
      this.player.state.status === AudioPlayerStatus.Playing ||
      this.player.state.status === AudioPlayerStatus.Buffering
    );
  }

  setVolume(value) {
    const clamped = Math.min(Math.max(Math.round(value), 0), 150);
    this.volume = clamped;
    saveGuildSettings(this.guildId, { volume: clamped });
    if (this.currentResource?.volume) {
      this.currentResource.volume.setVolumeLogarithmic(clamped / 100);
    }
    return clamped;
  }

  setRepeatMode(mode) {
    const next = ['off', 'track', 'queue'].includes(mode) ? mode : 'off';
    this.repeatMode = next;
    saveGuildSettings(this.guildId, { repeatMode: next });
    return next;
  }

  cycleRepeatMode() {
    const order = ['off', 'track', 'queue'];
    const idx = order.indexOf(this.repeatMode);
    return this.setRepeatMode(order[(idx + 1) % order.length]);
  }

  setAutoplay(enabled) {
    this.autoplay = Boolean(enabled);
    saveGuildSettings(this.guildId, { autoplay: this.autoplay });
    return this.autoplay;
  }

  shuffle() {
    for (let i = this.tracks.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      [this.tracks[i], this.tracks[j]] = [this.tracks[j], this.tracks[i]];
    }
    return this.tracks.length;
  }

  pause() {
    if (this.player.state.status === AudioPlayerStatus.Paused) {
      return false;
    }
    return this.player.pause(true);
  }

  resume() {
    if (this.player.state.status !== AudioPlayerStatus.Paused) {
      return false;
    }
    return this.player.unpause();
  }

  skip() {
    if (!this.currentTrack) return null;
    const skipped = this.currentTrack;
    this.stopping = false;
    this.skipping = true;
    this.#killFfmpeg();
    this.player.stop(true);
    return skipped;
  }

  async connect(voiceChannel) {
    if (
      this.connection &&
      this.voiceChannelId === voiceChannel.id &&
      this.connection.state.status !== VoiceConnectionStatus.Destroyed
    ) {
      return this.connection;
    }

    if (this.connection && this.connection.state.status !== VoiceConnectionStatus.Destroyed) {
      this.connection.destroy();
    }

    const connection = joinVoiceChannel({
      channelId: voiceChannel.id,
      guildId: voiceChannel.guild.id,
      adapterCreator: voiceChannel.guild.voiceAdapterCreator,
      selfDeaf: true,
    });

    this.connection = connection;
    this.voiceChannelId = voiceChannel.id;

    connection.on(VoiceConnectionStatus.Disconnected, async () => {
      try {
        await Promise.race([
          entersState(connection, VoiceConnectionStatus.Signalling, 5000),
          entersState(connection, VoiceConnectionStatus.Connecting, 5000),
        ]);
      } catch {
        if (this.connection === connection) {
          musicManager.destroy(this.guildId);
        }
      }
    });

    connection.on(VoiceConnectionStatus.Destroyed, () => {
      if (this.connection === connection) {
        this.connection = null;
        this.voiceChannelId = null;
      }
    });

    await entersState(connection, VoiceConnectionStatus.Ready, 15000);
    connection.subscribe(this.player);
    return connection;
  }

  async playTrack(track) {
    const streamUrl = await resolveStreamUrl(track);
    if (!streamUrl) {
      throw new Error(`Could not resolve a playable audio stream for "${track.title}".`);
    }

    const ffmpegPath = getFfmpegBinary();
    if (!ffmpegPath) {
      throw new Error('FFmpeg binary is missing. Run "npm run voice:check" to inspect dependencies.');
    }

    this.#killFfmpeg();

    const ffmpegArgs = [
      '-reconnect',
      '1',
      '-reconnect_streamed',
      '1',
      '-reconnect_delay_max',
      '5',
      '-i',
      streamUrl,
      '-analyzeduration',
      '0',
      '-loglevel',
      'error',
      '-vn',
      '-f',
      's16le',
      '-ar',
      '48000',
      '-ac',
      '2',
      'pipe:1',
    ];

    const ffmpegProc = spawn(ffmpegPath, ffmpegArgs, {
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    let stderrBuffer = '';
    ffmpegProc.stderr.on('data', (chunk) => {
      if (stderrBuffer.length < 1000) {
        stderrBuffer += chunk.toString('utf8');
      }
    });

    ffmpegProc.stdout.on('error', () => {
      // Expected on skip/stop pipe close
    });

    ffmpegProc.on('error', (error) => {
      logger.error('FFmpeg', `Failed to spawn FFmpeg for "${track.title}".`, error);
    });

    ffmpegProc.on('close', (code) => {
      if (code && code !== 0 && !ffmpegProc.killed && this.ffmpegProcess === ffmpegProc) {
        logger.warn('FFmpeg', `FFmpeg exited with code ${code} for "${track.title}": ${stderrBuffer.trim()}`);
      }
    });

    this.ffmpegProcess = ffmpegProc;

    const resource = createAudioResource(ffmpegProc.stdout, {
      inputType: StreamType.Raw,
      inlineVolume: true,
      metadata: track,
    });
    resource.volume?.setVolumeLogarithmic(this.volume / 100);

    this.currentTrack = track;
    this.currentResource = resource;
    this.playbackStartedAt = Date.now();
    this.pausedAt = null;
    this.totalPausedMs = 0;
    this.stopping = false;
    this.skipping = false;
    this.clearIdleTimer();
    this.#recordRecent(track);

    this.player.play(resource);
    logger.info('Player', `[${this.guildId}] Now playing: ${track.title} — ${track.artist} (${track.provider})`);

    if (typeof this.onTrackStart === 'function') {
      void this.onTrackStart(this, track);
    }
  }

  async playNext({ naturalEnd = false } = {}) {
    if (this.advancing) return;
    this.advancing = true;

    let attemptedTrack = null;
    try {
      const previous = this.currentTrack;

      if (naturalEnd && previous) {
        if (this.repeatMode === 'track') {
          attemptedTrack = previous;
          await this.playTrack(previous);
          return;
        }
        if (this.repeatMode === 'queue') {
          this.tracks.push(previous);
        }
      }

      if (this.tracks.length > 0) {
        const next = this.tracks.shift();
        attemptedTrack = next;
        await this.playTrack(next);
        return;
      }

      if (this.autoplay && previous) {
        try {
          const autoTrack = await findAutoplayTrack(previous, new Set(this.recentTrackKeys));
          if (autoTrack) {
            autoTrack.requestedById = null;
            autoTrack.requestedByTag = 'Autoplay';
            autoTrack.isAutoplay = true;
            attemptedTrack = autoTrack;
            await this.playTrack(autoTrack);
            return;
          }
        } catch (error) {
          logger.warn('Autoplay', `Failed to fetch autoplay track in guild ${this.guildId}.`, error);
        }
      }

      this.currentTrack = null;
      this.currentResource = null;
      this.playbackStartedAt = null;
      this.scheduleIdleDisconnect(() => musicManager.destroy(this.guildId));
      if (typeof this.onQueueEmpty === 'function') {
        void this.onQueueEmpty(this);
      }
    } catch (error) {
      logger.error('Queue', `Failed to advance queue in guild ${this.guildId}.`, error);
      const failedTrack = attemptedTrack ?? this.currentTrack;
      if (typeof this.onTrackError === 'function' && failedTrack) {
        void this.onTrackError(this, failedTrack, error);
      }
      this.currentTrack = null;
      if (this.tracks.length > 0) {
        this.advancing = false;
        await this.playNext({ naturalEnd: false });
        return;
      }
      this.scheduleIdleDisconnect(() => musicManager.destroy(this.guildId));
    } finally {
      this.advancing = false;
    }
  }

  stopAndClear() {
    this.stopping = true;
    this.skipping = false;
    this.tracks = [];
    this.currentTrack = null;
    this.currentResource = null;
    this.playbackStartedAt = null;
    this.pausedAt = null;
    this.totalPausedMs = 0;
    this.clearIdleTimer();
    this.clearEmptyTimer();
    this.#killFfmpeg();
    this.player.stop(true);
    if (this.connection && this.connection.state.status !== VoiceConnectionStatus.Destroyed) {
      this.connection.destroy();
    }
    this.connection = null;
    this.voiceChannelId = null;
  }
}

class MusicManager {
  constructor() {
    this.queues = new Map();
  }

  get(guildId) {
    return this.queues.get(guildId) ?? null;
  }

  getOrCreate(guildId, textChannel = null) {
    let queue = this.queues.get(guildId);
    if (!queue) {
      queue = new GuildQueue(guildId, textChannel);
      this.queues.set(guildId, queue);
    } else if (textChannel) {
      queue.textChannel = textChannel;
    }
    return queue;
  }

  destroy(guildId) {
    const queue = this.queues.get(guildId);
    if (!queue) return false;
    queue.stopAndClear();
    this.queues.delete(guildId);
    return true;
  }

  destroyAll() {
    for (const guildId of [...this.queues.keys()]) {
      this.destroy(guildId);
    }
  }
}

export const musicManager = new MusicManager();
