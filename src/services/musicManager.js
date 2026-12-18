import { spawn } from 'node:child_process';
import { PassThrough } from 'node:stream';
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
import { PermissionFlagsBits } from 'discord.js';
import { getGuildSettings, saveGuildSettings } from '../database/db.js';
import { findAutoplayTrack, openAudioStream } from '../providers/music/musicProvider.js';
import { logger } from '../utils/logger.js';
import { resolveFfmpegCandidates } from '../utils/voiceCheck.js';

const IDLE_DISCONNECT_MS = 3 * 60 * 1000;
const EMPTY_CHANNEL_DISCONNECT_MS = 30 * 1000;
const MAX_RECENT_HISTORY = 25;
const FIRST_PCM_TIMEOUT_MS = 12_000;
const PLAYING_STATE_TIMEOUT_MS = 10_000;
const PACKET_DIAG_DELAY_MS = 1_500;
const CRASH_SIGNALS = new Set(['SIGSEGV', 'SIGILL', 'SIGABRT', 'SIGBUS']);

function getNetworkSnapshot(connection) {
  const netState = connection?.state?.networking?.state;
  const cd = netState?.connectionData;
  const dave = netState?.dave;
  return {
    encryptionMode: cd?.encryptionMode ?? 'none',
    packetsPlayed: typeof cd?.packetsPlayed === 'number' ? cd.packetsPlayed : 0,
    speaking: Boolean(cd?.speaking),
    daveProtocol: dave?.protocolVersion ?? 0,
    daveReady: Boolean(dave?.session?.ready),
    daveStatus: dave?.session?.status ?? 'n/a',
  };
}

function inspectVoicePermissions(guild, voiceChannelId) {
  const me = guild?.members?.me;
  const voiceState = me?.voice ?? null;
  const channel = voiceChannelId ? guild?.channels?.cache?.get(voiceChannelId) : null;
  const perms = channel && me ? channel.permissionsFor(me) : null;
  const speakPerm = perms ? perms.has(PermissionFlagsBits.Speak) : true;
  const selfMute = Boolean(voiceState?.selfMute);
  const serverMute = Boolean(voiceState?.serverMute);
  const suppress = Boolean(voiceState?.suppress);

  const warnings = [];
  if (serverMute) {
    warnings.push('VOL-07 is **server-muted** in this voice channel. Unmute the bot to hear audio.');
  }
  if (selfMute) {
    warnings.push('VOL-07 is **self-muted** in voice.');
  }
  if (suppress) {
    warnings.push('VOL-07 is **suppressed** in this Stage channel. Invite it to speak to hear audio.');
  }
  if (!speakPerm) {
    warnings.push('VOL-07 is missing the **Speak** permission in this voice channel.');
  }

  return {
    selfMute,
    serverMute,
    suppress,
    speakPerm,
    warningText: warnings.length > 0 ? warnings.join(' ') : null,
  };
}

function waitForFirstPcmChunk(ffmpegProc, timeoutMs, getStderr) {
  return new Promise((resolve, reject) => {
    let settled = false;
    const cleanup = () => {
      clearTimeout(timer);
      ffmpegProc.stdout.removeListener('data', onData);
      ffmpegProc.stdout.removeListener('error', onError);
      ffmpegProc.removeListener('error', onError);
      ffmpegProc.removeListener('close', onClose);
    };

    const fail = (err) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(err);
    };

    const onData = (chunk) => {
      if (!chunk || chunk.length === 0) return;
      if (settled) return;
      settled = true;
      cleanup();
      resolve(chunk);
    };

    const onError = (err) => {
      fail(new Error(`FFmpeg failed to start: ${err.message}`));
    };

    const onClose = (code, signal) => {
      const detail = getStderr().trim();
      const err = new Error(
        detail
          ? `FFmpeg exited before producing audio (code ${code ?? signal}): ${detail.slice(0, 240)}`
          : `Audio stream ended before producing PCM data (FFmpeg code ${code ?? signal}).`
      );
      err.exitCode = code;
      err.exitSignal = signal;
      fail(err);
    };

    const timer = setTimeout(() => {
      const detail = getStderr().trim();
      fail(
        new Error(
          detail
            ? `Timed out waiting for audio data from stream: ${detail.slice(0, 240)}`
            : `Timed out after ${Math.round(timeoutMs / 1000)}s waiting for audio data from stream.`
        )
      );
    }, timeoutMs);

    ffmpegProc.stdout.once('data', onData);
    ffmpegProc.stdout.once('error', onError);
    ffmpegProc.once('error', onError);
    ffmpegProc.once('close', onClose);
  });
}

class GuildQueue {
  constructor(guildId, textChannel) {
    const saved = getGuildSettings(guildId);

    this.guildId = guildId;
    this.textChannel = textChannel ?? null;
    this.guild = textChannel?.guild ?? null;
    this.voiceChannelId = null;
    this.connection = null;
    this.subscription = null;
    this.player = createAudioPlayer({
      behaviors: {
        noSubscriber: NoSubscriberBehavior.Pause,
      },
    });

    this.tracks = [];
    this.currentTrack = null;
    this.currentResource = null;
    this.currentStream = null;
    this.sourceStream = null;
    this.sourceAbortController = null;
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
    this.startingTrack = false;
    this.advancing = false;
    this.idleTimer = null;
    this.emptyTimer = null;
    this.diagTimer = null;
    this.onTrackStart = null;
    this.onTrackError = null;
    this.onQueueEmpty = null;

    this.#bindPlayerEvents();
  }

  #bindPlayerEvents() {
    this.player.on('stateChange', (oldState, newState) => {
      logger.info(
        'AudioPlayer',
        `[${this.guildId}] State: ${oldState.status} -> ${newState.status} (playable=${this.player.playable.length}, subs=${this.player.subscribers.length})`
      );

      if (newState.status === AudioPlayerStatus.AutoPaused) {
        logger.warn(
          'AudioPlayer',
          `[${this.guildId}] Entered AutoPaused — voice connection is not Ready or player is not subscribed.`
        );
      }
    });

    this.player.on(AudioPlayerStatus.Idle, () => {
      this.#clearDiagTimer();
      this.#killFfmpeg();
      this.currentResource = null;
      this.pausedAt = null;
      this.totalPausedMs = 0;
      this.playbackStartedAt = null;

      if (this.startingTrack) {
        return;
      }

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
      logger.error('AudioPlayer', `[${this.guildId}] Playback error.`, error);
      this.#clearDiagTimer();
      this.#killFfmpeg();
      this.currentResource = null;

      if (this.startingTrack) {
        return;
      }

      if (typeof this.onTrackError === 'function' && failedTrack) {
        void this.onTrackError(this, failedTrack, error);
      }

      if (!this.stopping) {
        void this.playNext({ naturalEnd: false });
      }
    });
  }

  #clearDiagTimer() {
    if (this.diagTimer) {
      clearTimeout(this.diagTimer);
      this.diagTimer = null;
    }
  }

  #killFfmpeg() {
    if (this.sourceAbortController) {
      const controller = this.sourceAbortController;
      this.sourceAbortController = null;
      try {
        controller.abort();
      } catch {
        // Ignore abort errors
      }
    }

    if (this.sourceStream) {
      const src = this.sourceStream;
      this.sourceStream = null;
      try {
        src.removeAllListeners('error');
        src.unpipe();
        if (!src.destroyed) {
          src.destroy();
        }
      } catch {
        // Ignore source stream teardown errors
      }
    }

    if (this.currentStream) {
      const stream = this.currentStream;
      this.currentStream = null;
      try {
        stream.removeAllListeners('error');
        if (!stream.destroyed) {
          stream.destroy();
        }
      } catch {
        // Ignore stream teardown errors
      }
    }

    if (this.ffmpegProcess) {
      const proc = this.ffmpegProcess;
      this.ffmpegProcess = null;
      try {
        proc.stdin?.removeAllListeners('error');
        proc.stdin?.destroy();
        proc.stdout?.removeAllListeners('data');
        proc.stdout?.removeAllListeners('error');
        proc.stderr?.removeAllListeners('data');
        proc.removeAllListeners('error');
        proc.removeAllListeners('close');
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

  #ensureSubscribed() {
    if (!this.connection || this.connection.state.status === VoiceConnectionStatus.Destroyed) {
      return false;
    }
    const alreadySubscribed = this.player.subscribers.some(
      (sub) => sub.connection === this.connection
    );
    if (!alreadySubscribed) {
      this.subscription = this.connection.subscribe(this.player);
      logger.info(
        'Voice',
        `[${this.guildId}] Subscribed AudioPlayer to VoiceConnection (playable=${this.player.playable.length}).`
      );
    }
    return this.player.subscribers.length > 0;
  }

  #schedulePacketDiagnostics(track, initialPackets, getPcmBytes) {
    this.#clearDiagTimer();
    this.diagTimer = setTimeout(() => {
      if (this.currentTrack !== track) return;
      const net = getNetworkSnapshot(this.connection);
      const packetsDelta = Math.max(0, net.packetsPlayed - initialPackets);
      const pcmBytes = getPcmBytes();
      const perms = inspectVoicePermissions(this.guild, this.voiceChannelId);

      const summary =
        `[${this.guildId}] voice=${this.connection?.state?.status ?? 'none'} | ` +
        `player=${this.player.state.status} | subs=${this.player.subscribers.length} | ` +
        `playable=${this.player.playable.length} | packetsDelta=${packetsDelta} (total=${net.packetsPlayed}) | ` +
        `pcmBytes=${pcmBytes} | enc=${net.encryptionMode} | dave=v${net.daveProtocol}(ready:${net.daveReady},status:${net.daveStatus}) | ` +
        `speaking=${net.speaking} | vol=${this.volume}% | selfMute=${perms.selfMute} | serverMute=${perms.serverMute} | ` +
        `suppress=${perms.suppress} | speakPerm=${perms.speakPerm}`;

      if (packetsDelta === 0 && this.player.state.status !== AudioPlayerStatus.Paused) {
        logger.error(
          'AudioDiag',
          `NO AUDIO PACKETS TRANSMITTED! ${summary}`
        );
      } else if (perms.warningText) {
        logger.warn('AudioDiag', `${summary} | warning=${perms.warningText}`);
      } else {
        logger.info('AudioDiag', summary);
      }
    }, PACKET_DIAG_DELAY_MS);
    this.diagTimer.unref?.();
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
    return (
      Boolean(this.currentTrack) &&
      (this.player.state.status === AudioPlayerStatus.Playing ||
        this.player.state.status === AudioPlayerStatus.Buffering)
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
    this.#clearDiagTimer();
    this.#killFfmpeg();
    this.player.stop(true);
    return skipped;
  }

  async connect(voiceChannel) {
    this.guild = voiceChannel.guild;

    if (
      this.connection &&
      this.voiceChannelId === voiceChannel.id &&
      this.connection.state.status !== VoiceConnectionStatus.Destroyed
    ) {
      if (this.connection.state.status !== VoiceConnectionStatus.Ready) {
        logger.info(
          'Voice',
          `[${this.guildId}] Waiting for existing connection (${this.connection.state.status}) to reach Ready...`
        );
        await entersState(this.connection, VoiceConnectionStatus.Ready, 15_000);
      }
      this.#ensureSubscribed();
      return this.connection;
    }

    if (this.connection && this.connection.state.status !== VoiceConnectionStatus.Destroyed) {
      this.connection.destroy();
    }

    logger.info(
      'Voice',
      `[${this.guildId}] Joining voice channel ${voiceChannel.id} (${voiceChannel.name})...`
    );

    const connection = joinVoiceChannel({
      channelId: voiceChannel.id,
      guildId: voiceChannel.guild.id,
      adapterCreator: voiceChannel.guild.voiceAdapterCreator,
      selfDeaf: true,
      selfMute: false,
      debug: true,
    });

    this.connection = connection;
    this.voiceChannelId = voiceChannel.id;

    connection.on('debug', (message) => {
      logger.debug('VoiceDebug', `[${this.guildId}] ${message}`);
    });

    connection.on('error', (error) => {
      logger.error('Voice', `[${this.guildId}] VoiceConnection error.`, error);
    });

    connection.on('stateChange', (oldState, newState) => {
      logger.info(
        'Voice',
        `[${this.guildId}] Connection state: ${oldState.status} -> ${newState.status}`
      );
      if (
        newState.status === VoiceConnectionStatus.Ready &&
        this.connection === connection
      ) {
        this.#ensureSubscribed();
      }
    });

    connection.on(VoiceConnectionStatus.Disconnected, async () => {
      try {
        await Promise.race([
          entersState(connection, VoiceConnectionStatus.Signalling, 5000),
          entersState(connection, VoiceConnectionStatus.Connecting, 5000),
        ]);
      } catch {
        if (this.connection === connection) {
          logger.warn(
            'Voice',
            `[${this.guildId}] Could not recover disconnected voice connection; cleaning up.`
          );
          musicManager.destroy(this.guildId);
        }
      }
    });

    connection.on(VoiceConnectionStatus.Destroyed, () => {
      if (this.connection === connection) {
        this.connection = null;
        this.voiceChannelId = null;
        this.subscription = null;
      }
    });

    await entersState(connection, VoiceConnectionStatus.Ready, 15_000);
    this.#ensureSubscribed();

    const perms = inspectVoicePermissions(voiceChannel.guild, voiceChannel.id);
    const net = getNetworkSnapshot(connection);
    logger.info(
      'Voice',
      `[${this.guildId}] VoiceConnection Ready (enc=${net.encryptionMode}, dave=v${net.daveProtocol}, selfMute=${perms.selfMute}, serverMute=${perms.serverMute}, suppress=${perms.suppress}, speakPerm=${perms.speakPerm}).`
    );

    if (perms.warningText) {
      logger.warn('Voice', `[${this.guildId}] ${perms.warningText}`);
    }

    return connection;
  }

  async playTrack(track) {
    if (!this.connection || this.connection.state.status !== VoiceConnectionStatus.Ready) {
      if (this.connection && this.connection.state.status !== VoiceConnectionStatus.Destroyed) {
        await entersState(this.connection, VoiceConnectionStatus.Ready, 10_000).catch(() => {
          throw new Error('Voice connection is not Ready. Disconnect and try /play again.');
        });
      } else {
        throw new Error('Bot is not connected to a voice channel.');
      }
    }

    this.#ensureSubscribed();
    if (this.player.playable.length === 0) {
      throw new Error('Audio player could not subscribe to the Ready voice connection.');
    }

    const ffmpegCandidates = resolveFfmpegCandidates();
    if (ffmpegCandidates.length === 0) {
      throw new Error('No runnable FFmpeg binary found. Run "npm run voice:check" to inspect dependencies.');
    }

    this.#clearDiagTimer();
    this.#killFfmpeg();
    this.startingTrack = true;

    let lastError = null;
    let selectedFfmpeg = null;
    let ffmpegProc = null;
    let stderrBuffer = '';
    let pcmBytesTotal = 0;
    let firstChunk = null;

    // Try each runnable FFmpeg candidate; if one hits a crash signal (e.g. SIGSEGV on static glibc),
    // automatically retry with the next available binary.
    for (let i = 0; i < ffmpegCandidates.length; i += 1) {
      const candidate = ffmpegCandidates[i];
      selectedFfmpeg = candidate;
      stderrBuffer = '';
      pcmBytesTotal = 0;

      const abortController = new AbortController();
      this.sourceAbortController = abortController;

      let opened;
      try {
        opened = await openAudioStream(track, { signal: abortController.signal });
      } catch (error) {
        this.#killFfmpeg();
        this.startingTrack = false;
        throw error;
      }

      logger.info(
        'Player',
        `[${this.guildId}] Starting stream: "${track.title}" (${track.provider}, host=${opened.host}, status=${opened.status}, type=${opened.contentType}, vol=${this.volume}%, ffmpeg=${candidate})`
      );

      // Decode strictly from stdin (pipe:0) so FFmpeg never performs HTTPS/TLS/DNS calls
      const ffmpegArgs = [
        '-hide_banner',
        '-loglevel',
        'warning',
        '-i',
        'pipe:0',
        '-vn',
        '-f',
        's16le',
        '-ar',
        '48000',
        '-ac',
        '2',
        'pipe:1',
      ];

      ffmpegProc = spawn(candidate, ffmpegArgs, {
        stdio: ['pipe', 'pipe', 'pipe'],
      });

      this.sourceStream = opened.stream;
      this.ffmpegProcess = ffmpegProc;

      opened.stream.on('error', (error) => {
        if (!abortController.signal.aborted && this.sourceStream === opened.stream) {
          logger.warn(
            'Stream',
            `[${this.guildId}] Audio input stream error for "${track.title}": ${error.message}`
          );
          if (ffmpegProc && !ffmpegProc.stdin.destroyed) {
            ffmpegProc.stdin.destroy(error);
          }
        }
      });

      ffmpegProc.stdin.on('error', () => {
        // Expected when FFmpeg exits or is killed on skip/stop (EPIPE)
      });

      ffmpegProc.stderr.on('data', (chunk) => {
        const text = chunk.toString('utf8');
        if (stderrBuffer.length < 1500) {
          stderrBuffer += text;
        }
      });

      ffmpegProc.stdout.on('error', () => {
        // Expected on skip/stop pipe close
      });

      ffmpegProc.on('error', (error) => {
        logger.error('FFmpeg', `[${this.guildId}] Failed to spawn FFmpeg (${candidate}) for "${track.title}".`, error);
      });

      ffmpegProc.on('close', (code, signal) => {
        if ((code && code !== 0 || signal) && !ffmpegProc.killed && this.ffmpegProcess === ffmpegProc) {
          logger.warn(
            'FFmpeg',
            `[${this.guildId}] FFmpeg (${candidate}) exited (${code ?? signal}) for "${track.title}": ${stderrBuffer.trim() || 'no stderr'}`
          );
        }
      });

      // Pipe Node.js HTTP response body directly into FFmpeg stdin
      opened.stream.pipe(ffmpegProc.stdin);

      try {
        // 1. Confirm FFmpeg actually decodes real PCM bytes before claiming NOW PLAYING
        firstChunk = await waitForFirstPcmChunk(
          ffmpegProc,
          FIRST_PCM_TIMEOUT_MS,
          () => stderrBuffer
        );
        lastError = null;
        break;
      } catch (error) {
        lastError = error;
        this.#killFfmpeg();
        const crashed = CRASH_SIGNALS.has(error.exitSignal);
        const hasFallback = i + 1 < ffmpegCandidates.length;
        if (crashed && hasFallback) {
          logger.warn(
            'FFmpeg',
            `[${this.guildId}] Candidate "${candidate}" crashed with ${error.exitSignal}; retrying with "${ffmpegCandidates[i + 1]}".`
          );
          continue;
        }
        break;
      }
    }

    if (!firstChunk || !ffmpegProc) {
      this.startingTrack = false;
      this.currentTrack = null;
      this.currentResource = null;
      this.playbackStartedAt = null;
      this.#clearDiagTimer();
      this.#killFfmpeg();
      const err = lastError ?? new Error('FFmpeg did not produce audio output.');
      logger.error(
        'Player',
        `[${this.guildId}] Failed to start playback for "${track.title}" (ffmpeg=${selectedFfmpeg}): ${err.message}`
      );
      throw err;
    }

    try {
      // Preserve the first decoded chunk seamlessly via PassThrough (without premature flowing mode)
      const pcmStream = new PassThrough();
      pcmStream.on('error', () => {
        // Expected on skip/stop teardown
      });
      this.currentStream = pcmStream;

      pcmBytesTotal = firstChunk.length;
      pcmStream.write(firstChunk);
      ffmpegProc.stdout.pipe(pcmStream);
      ffmpegProc.stdout.on('data', (chunk) => {
        pcmBytesTotal += chunk.length;
      });

      const resource = createAudioResource(pcmStream, {
        inputType: StreamType.Raw,
        inlineVolume: true,
        metadata: track,
      });
      resource.volume?.setVolumeLogarithmic(this.volume / 100);

      const initialPackets = getNetworkSnapshot(this.connection).packetsPlayed;
      const perms = inspectVoicePermissions(this.guild, this.voiceChannelId);
      track._voiceWarning = perms.warningText;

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

      // 2. Wait for AudioPlayer to genuinely enter Playing state (not stuck in Buffering/Idle/AutoPaused)
      await new Promise((resolve, reject) => {
        let done = false;
        const finish = (err) => {
          if (done) return;
          done = true;
          clearTimeout(timer);
          this.player.removeListener('stateChange', onState);
          this.player.removeListener('error', onErr);
          if (err) reject(err);
          else resolve();
        };
        const onState = (_oldState, newState) => {
          if (newState.status === AudioPlayerStatus.Playing) {
            finish();
          } else if (newState.status === AudioPlayerStatus.AutoPaused) {
            finish(new Error('Audio player entered AutoPaused because the voice connection was not Ready.'));
          } else if (newState.status === AudioPlayerStatus.Idle) {
            const detail = stderrBuffer.trim();
            finish(
              new Error(
                detail
                  ? `Audio player returned to Idle before playback started: ${detail.slice(0, 220)}`
                  : 'Audio player returned to Idle before playback started.'
              )
            );
          }
        };
        const onErr = (err) => finish(err);
        const timer = setTimeout(() => {
          finish(
            new Error(
              `Audio player stayed in "${this.player.state.status}" state and did not begin playing within ${Math.round(PLAYING_STATE_TIMEOUT_MS / 1000)}s.`
            )
          );
        }, PLAYING_STATE_TIMEOUT_MS);

        if (this.player.state.status === AudioPlayerStatus.Playing) {
          finish();
          return;
        }
        this.player.on('stateChange', onState);
        this.player.once('error', onErr);
      });

      this.startingTrack = false;

      if (this.volume === 0) {
        logger.warn('Player', `[${this.guildId}] Volume is currently 0% — audio will be silent until raised with /volume.`);
      }

      logger.info(
        'Player',
        `[${this.guildId}] Playback started: "${track.title}" — ${track.artist} (${track.provider}, firstPcm=${firstChunk.length}B, vol=${this.volume}%)`
      );

      this.#schedulePacketDiagnostics(track, initialPackets, () => pcmBytesTotal);

      if (typeof this.onTrackStart === 'function') {
        void this.onTrackStart(this, track);
      }
    } catch (error) {
      this.startingTrack = false;
      this.currentTrack = null;
      this.currentResource = null;
      this.playbackStartedAt = null;
      this.#clearDiagTimer();
      this.#killFfmpeg();
      if (this.player.state.status !== AudioPlayerStatus.Idle) {
        this.stopping = true;
        this.player.stop(true);
      }
      logger.error(
        'Player',
        `[${this.guildId}] Failed to start playback for "${track.title}": ${error.message}`
      );
      throw error;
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
    this.startingTrack = false;
    this.tracks = [];
    this.currentTrack = null;
    this.currentResource = null;
    this.playbackStartedAt = null;
    this.pausedAt = null;
    this.totalPausedMs = 0;
    this.clearIdleTimer();
    this.clearEmptyTimer();
    this.#clearDiagTimer();
    this.#killFfmpeg();
    this.player.stop(true);
    if (this.connection && this.connection.state.status !== VoiceConnectionStatus.Destroyed) {
      this.connection.destroy();
    }
    this.connection = null;
    this.voiceChannelId = null;
    this.subscription = null;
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
      queue.guild = textChannel.guild ?? queue.guild;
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
