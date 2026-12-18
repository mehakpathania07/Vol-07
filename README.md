# VOL-07 — MUSIC BEYOND SOUND

A custom, modular Discord Music and Lyrics Bot built with **Node.js**, **Discord.js v14**, **@discordjs/voice**, and built-in **SQLite** (`node:sqlite`).

> **Aesthetic:** Premium, futuristic, dreamy, and nostalgic CD jewel-case hardware.  
> **Brand Palette:** Midnight Plum (`#171523`) • Icy Lavender (`#AFA3E8`) • Acid Lime (`#D8F36A`) • CD Silver (`#DDE1E9`)

---

## Implemented Features (16 Slash Commands)

### Music Playback
- `/play <query>` — Search legally accessible tracks (Audius, optional Jamendo) or play a direct public audio URL (`.mp3`, `.wav`, `.ogg`, `.opus`, `.flac`, `.m4a`, `.aac`, `.webm`). Joins your voice channel and streams via FFmpeg → `@discordjs/voice`.
- `/search <query>` — Search tracks and pick from an interactive select menu to enqueue.

### Playback Controls
- `/pause` — Pause the current track.
- `/resume` — Resume paused playback.
- `/skip` — Skip to the next track in the queue.
- `/stop` — Stop playback, clear the queue, and disconnect from voice.
- `/volume <level>` — Set playback volume (`0–150%`, persisted per server in SQLite).

### Queue & Discovery
- `/queue [page]` — View the paginated playback queue with interactive Previous/Next buttons.
- `/shuffle` — Shuffle upcoming tracks in the queue (Fisher–Yates).
- `/repeat <mode>` — Cycle or set repeat mode (`off`, `track`, `queue`, persisted per server).
- `/autoplay [enabled]` — Automatically queue related trending Audius tracks when the queue ends (persisted per server).
- `/nowplaying` — Show the current track with album artwork, progress bar, and interactive player buttons (**Pause/Resume**, **Skip**, **Stop**, **Shuffle**, **Repeat**, **Lyrics**, **Queue**, **Autoplay**, **Vol −10**, **Vol +10**).

### Lyrics
- `/lyrics [query] [synced]` — Fetch plain or timestamped LRC lyrics from **LRCLIB** (free, no API key required). Defaults to the currently playing track when `query` is omitted. Paginated with interactive buttons.
  > *Note:* `synced: true` displays static timestamped LRC lines; it does not live-edit messages line-by-line during playback.

### Persistent Playlists (SQLite)
- `/playlist create <name>` — Create a server playlist stored in SQLite.
- `/playlist list` — List all saved playlists in the server.
- `/playlist view <name> [page]` — View tracks inside a playlist (with autocomplete).
- `/playlist add <name> [query]` — Add the currently playing track or search result to a playlist.
- `/playlist remove <name> <position>` — Remove a track by its 1-based position and re-index automatically.
- `/playlist play <name>` — Load and play a saved playlist in your voice channel.
- `/playlist delete <name>` — Delete a saved playlist and its tracks (cascading delete).

### Utility
- `/help` — Displays only the active, loaded slash commands grouped by category.
- `/ping` — Shows bot gateway latency, uptime, voice readiness, and loaded command count.

---

## Legitimate Audio & Lyrics Sources

VOL-07 does **not** scrape YouTube or Spotify or bypass platform restrictions.

| Source | Purpose | API Key Required? |
| --- | --- | --- |
| **Audius API** | Track search, trending autoplay, audio streaming | **No** (free, uses `AUDIUS_APP_NAME`) |
| **Jamendo API** | Additional royalty-free music search & streaming | Optional (`JAMENDO_CLIENT_ID`) |
| **Direct Audio URL** | Public HTTPS/HTTP direct audio files with SSRF protection | **No** |
| **LRCLIB API** | Plain & LRC-timestamped lyrics | **No** (free, uses `LRCLIB_USER_AGENT`) |

---

## Folder Structure

```text
.
├── assets/
│   └── vol07-icon.jpg                 # Brand CD jewel-case icon
├── src/
│   ├── commands/
│   │   ├── music/                     # play, search, pause, resume, skip, stop,
│   │   │                              # volume, queue, shuffle, repeat, autoplay, nowplaying
│   │   ├── lyrics/                    # lyrics
│   │   ├── playlists/                 # playlist (create/list/view/add/remove/play/delete)
│   │   └── utility/                   # help, ping
│   ├── config/
│   │   ├── brand.js                   # Brand colors, tagline, and icon path
│   │   └── env.js                     # Dotenv loading & strict validation
│   ├── core/
│   │   ├── client.js                  # Discord.js Client & minimal intents
│   │   ├── commandLoader.js           # Deterministic recursive command loader
│   │   └── eventLoader.js             # Deterministic gateway event loader
│   ├── database/
│   │   └── db.js                      # Built-in node:sqlite (WAL, FK cascade, playlists & settings)
│   ├── deploy/
│   │   └── registerCommands.js        # Guild/Global slash command deployer (REST v10)
│   ├── events/
│   │   ├── clientReady.js             # Presence, voice check, auto command registration
│   │   ├── interactionCreate.js       # Slash commands, autocomplete, buttons, select menus
│   │   └── voiceStateUpdate.js        # Cleanup on kick/disconnect & empty-channel auto-leave
│   ├── providers/
│   │   ├── lyrics/
│   │   │   └── lrclibProvider.js      # LRCLIB plain + synced LRC lyrics provider
│   │   └── music/
│   │       ├── audiusProvider.js      # Audius search, trending & stream URL resolver
│   │       ├── directUrlProvider.js   # Safe direct audio URL parser (SSRF-guarded)
│   │       ├── jamendoProvider.js     # Optional Jamendo music provider
│   │       └── musicProvider.js       # Unified provider facade & autoplay discovery
│   ├── services/
│   │   ├── musicManager.js            # Per-guild queue, FFmpeg PCM streamer, voice lifecycle
│   │   └── sessionCache.js            # Short-lived cache for search menus & lyrics pages
│   └── utils/
│       ├── embedBuilder.js            # VOL-07 branded embed & icon attachment factory
│       ├── format.js                  # Duration, progress bar, truncation, pagination, LRC parser
│       ├── healthServer.js            # Zero-dep HTTP health endpoint for hosting platforms
│       ├── logger.js                  # Structured ANSI logger
│       ├── nowPlayingUI.js            # Interactive player, queue & lyrics message builders
│       ├── voiceCheck.js              # Voice stack diagnostics
│       └── voiceGuard.js              # Voice channel permission & same-channel guards
├── .env.example                       # Environment variable template (no secrets)
├── .gitignore
├── index.js                           # Application entrypoint & graceful shutdown
├── package.json
├── package-lock.json
└── README.md
```

---

## Requirements

- **Node.js `>=22.12.0`** (required for `@discordjs/voice@0.19.2` and built-in `node:sqlite`)
- **npm 10+** (do **not** use `--force` or `--legacy-peer-deps`)
- A Discord Bot Application in the [Discord Developer Portal](https://discord.com/developers/applications)

---

## Discord Developer Portal Setup

1. Go to the **Discord Developer Portal** → **New Application** → name it `VOL-07`.
2. Open **Bot**:
   - Upload `assets/vol07-icon.jpg` as the bot avatar.
   - Click **Reset Token** and copy your **Bot Token** (keep it secret).
   - No privileged Gateway intents are required (`Guilds` and `GuildVoiceStates` only).
3. Open **OAuth2** → copy your **Application ID / Client ID** (17–20 digit number).
4. Open **OAuth2** → **URL Generator**:
   - **Scopes:** `bot`, `applications.commands`
   - **Bot Permissions:** `View Channels`, `Send Messages`, `Embed Links`, `Attach Files`, `Connect`, `Speak`, `Use Voice Activity`
   - Open the generated URL to invite **VOL-07** to your Discord server.

---

## Environment Variables

Copy `.env.example` to `.env` (or set them in Railway → **Variables**):

| Variable | Required | Default | Description |
| --- | --- | --- | --- |
| `DISCORD_TOKEN` | **Yes** | — | Bot token from Discord Developer Portal |
| `DISCORD_CLIENT_ID` | **Yes** | — | Application / Client ID (17–20 digits) |
| `DISCORD_GUILD_ID` | Recommended | — | Server ID for instant guild slash command registration |
| `AUTO_REGISTER_COMMANDS` | No | `false` | Set `true` to auto-register globally on startup if `DISCORD_GUILD_ID` is unset |
| `DEFAULT_VOLUME` | No | `80` | Default volume for new servers (`0–150`) |
| `SQLITE_DB_PATH` | No | `./data/vol07.sqlite` | Path to the SQLite database file |
| `AUDIUS_APP_NAME` | No | `VOL-07` | App identifier sent to Audius API |
| `JAMENDO_CLIENT_ID` | No | — | Optional Jamendo Client ID for extra royalty-free tracks |
| `LRCLIB_USER_AGENT` | No | `VOL-07/1.0.0 ...` | User-Agent header sent to LRCLIB API |
| `LOG_LEVEL` | No | `info` | `debug`, `info`, `warn`, or `error` |

---

## Local Setup

```bash
npm ci
cp .env.example .env
# Fill in DISCORD_TOKEN, DISCORD_CLIENT_ID, and DISCORD_GUILD_ID in .env
npm run voice:check
npm run register
npm start
```

---

## Railway Deployment Steps

1. Sync this repository to your GitHub repo (`mehakpathania07/Vol-07`, `main` branch).
   - Confirm no leftover nested `vol-07/` folder remains in the repository root.
2. In **Railway** → your service → **Settings**:
   - **Root Directory:** `/` (empty / repository root)
   - **Node version:** `>=22.12.0` (auto-detected from `package.json` `engines.node`)
   - **Start Command:** `npm start`
3. In **Railway** → **Volumes** → **Add Volume**:
   - **Mount Path:** `/app/data` (keeps SQLite playlists and server settings across redeploys and restarts)
4. In **Railway** → **Variables**, set:
   - `DISCORD_TOKEN`
   - `DISCORD_CLIENT_ID`
   - `DISCORD_GUILD_ID` (for instant slash command updates in your server)
   - `SQLITE_DB_PATH=/app/data/vol07.sqlite`
   - Optionally `JAMENDO_CLIENT_ID` if you want Jamendo search results alongside Audius
5. **Redeploy** the service. On startup, VOL-07 will initialize SQLite, verify voice dependencies, automatically register all 16 slash commands to `DISCORD_GUILD_ID`, and log online.
   - To register commands manually at any time from Railway shell/CLI: `npm run register`

---

## Dependency & Runtime Notes

- **`opusscript@0.0.8`**: Exact version matching `prism-media@1.3.5`'s optional peer dependency (`^0.0.8`) — zero `npm ERESOLVE` conflicts and no native C++ compilation required.
- **`libsodium-wrappers@^0.8.4`**: Compatible with Node.js 22 ESM imports.
- **`@discordjs/voice@^0.19.2`**: Includes prebuilt `@snazzah/davey` binaries for Discord DAVE E2EE voice encryption.
- **`ffmpeg-static@^5.3.0`**: Bundles FFmpeg for streaming Audius, Jamendo, and direct audio URLs into raw PCM (`s16le`, 48kHz, stereo) with automatic HTTP reconnection.
- **`node:sqlite`**: Uses Node.js 22's built-in `DatabaseSync` module (zero native `node-gyp` build dependencies). Node.js 22 currently prints a harmless `ExperimentalWarning: SQLite is an experimental feature` notice on startup.
