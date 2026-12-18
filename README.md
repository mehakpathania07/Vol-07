# VOL-07 — MUSIC BEYOND SOUND

A custom, modular Discord Music and Lyrics Bot built with **Node.js**, **Discord.js v14**, and **@discordjs/voice**.

> **Aesthetic:** Premium, futuristic, dreamy, and nostalgic CD jewel-case hardware.  
> **Brand Palette:** Midnight Plum (`#171523`) • Icy Lavender (`#AFA3E8`) • Acid Lime (`#D8F36A`) • CD Silver (`#DDE1E9`)

---

## Current Status (Phase 1 — Core Foundation Only)

**Implemented & Verified Locally (without live Discord login):**
- Single-root ES Module (`type: "module"`) project architecture
- Minimal non-privileged Discord Gateway intents (`Guilds`, `GuildVoiceStates`)
- Deterministic slash command & gateway event loaders
- Guild-scoped (instant) & global slash command registration script (`src/deploy/registerCommands.js`)
- Strict `.env` validation (missing/placeholder/invalid snowflake ID checks)
- Branded `/ping` and `/help` slash commands using `assets/vol07-icon.jpg`
- Clean, conflict-free dependency tree (`package-lock.json` generated without `--force` or `--legacy-peer-deps`)
- Voice dependency stack verified (`@discordjs/voice`, `@snazzah/davey`, `libsodium-wrappers`, `opusscript`, `ffmpeg-static`)

**Not Yet Implemented (Planned for Later Phases):**
- Music playback, audio streaming, and queue management (`/play`, `/search`, `/pause`, `/resume`, `/skip`, `/stop`, `/queue`, `/volume`, `/shuffle`, `/repeat`, `/autoplay`, `/nowplaying`)
- Authorized lyrics search & synchronized karaoke (`/lyrics`, `/karaoke`)
- SQLite database & custom playlists (`/playlist`) — `better-sqlite3` was intentionally removed from Phase 1 to avoid unnecessary native compilation before Phase 4
- Interactive Discord player buttons

---

## Folder Structure

```text
.
├── assets/
│   └── vol07-icon.jpg              # Brand CD jewel-case icon
├── src/
│   ├── commands/
│   │   ├── utility/
│   │   │   ├── help.js             # /help slash command (active)
│   │   │   └── ping.js             # /ping slash command (active)
│   │   ├── music/                  # Placeholder (Phase 2+)
│   │   ├── lyrics/                 # Placeholder (Phase 3+)
│   │   └── playlists/              # Placeholder (Phase 4+)
│   ├── config/
│   │   ├── brand.js                # Brand colors, tagline, and icon path
│   │   └── env.js                  # Dotenv loading & snowflake validation
│   ├── core/
│   │   ├── client.js               # Discord.js Client & minimal intents
│   │   ├── commandLoader.js        # Recursive, deterministic command loader
│   │   └── eventLoader.js          # Deterministic gateway event loader
│   ├── database/                   # Placeholder (Phase 4+)
│   ├── deploy/
│   │   └── registerCommands.js     # Guild/Global slash command deployer
│   ├── events/
│   │   ├── clientReady.js          # Startup presence & voice dep check
│   │   └── interactionCreate.js    # Slash command & autocomplete router
│   ├── providers/                  # Placeholder (Phase 2+)
│   ├── services/                   # Placeholder (Phase 2+)
│   └── utils/
│       ├── embedBuilder.js         # VOL-07 embed & icon attachment factory
│       ├── logger.js               # Structured ANSI logger
│       └── voiceCheck.js           # Voice dependency diagnostics
├── .env.example                    # Safe environment variable template
├── .gitignore
├── index.js                        # Application entrypoint
├── package.json
├── package-lock.json
└── README.md
```

---

## Requirements

- **Node.js `>=22.12.0`** (required by `@discordjs/voice@0.19.2`)
- **npm 10+** (standard installation — do **not** use `--force` or `--legacy-peer-deps`)
- A Discord Bot Application created in the [Discord Developer Portal](https://discord.com/developers/applications)

---

## Discord Developer Portal Setup

1. Go to the **Discord Developer Portal** → **New Application** → name it `VOL-07`.
2. Open the **Bot** tab:
   - Upload `assets/vol07-icon.jpg` as the bot avatar.
   - Click **Reset Token** and copy your **Bot Token** (keep it secret).
   - No privileged Gateway intents are required for Phase 1.
3. Open **OAuth2** → copy your **Application ID / Client ID** (17–20 digit number).
4. Open **OAuth2** → **URL Generator**:
   - **Scopes:** `bot`, `applications.commands`
   - **Bot Permissions:** `View Channels`, `Send Messages`, `Embed Links`, `Attach Files`, `Connect`, `Speak`, `Use Voice Activity`
   - Open the generated URL to invite **VOL-07** to your test server.

---

## Running & Deploying from GitHub

1. **Clone the repository:**
   ```bash
   git clone https://github.com/<your-username>/<your-repo>.git
   cd <your-repo>
   ```
2. **Install dependencies cleanly using the lockfile:**
   ```bash
   npm ci
   ```
3. **Create your `.env` file locally (or configure secrets in your hosting platform):**
   ```bash
   cp .env.example .env
   ```
   Fill in:
   - `DISCORD_TOKEN` — your bot token
   - `DISCORD_CLIENT_ID` — your application ID (17–20 digits)
   - `DISCORD_GUILD_ID` — optional test server ID (17–20 digits) for instant slash command updates; leave empty for global registration
4. **Verify voice dependencies:**
   ```bash
   npm run voice:check
   ```
5. **Register slash commands with Discord:**
   ```bash
   npm run deploy:commands
   ```
6. **Start VOL-07:**
   ```bash
   npm start
   ```
   (For local development with auto-restart on file changes: `npm run dev`.)

---

## Security Notes

- Never commit `.env` or any file containing real tokens/API keys to GitHub.
- `.gitignore` excludes `.env`, `.env.*` (while keeping `.env.example`), `node_modules/`, logs, and database files.
- `package-lock.json` **should** remain committed to GitHub for reproducible builds.

---

## Dependency Notes

- **`opusscript@^0.0.8`**: Pinned to satisfy `prism-media@1.3.5`'s optional peer dependency and eliminate `npm ERESOLVE` conflicts.
- **`libsodium-wrappers@^0.8.4`**: Replaces `0.7.16`, which throws `ERR_MODULE_NOT_FOUND` under Node.js 22 ESM imports.
- **`@discordjs/voice@^0.19.2`**: Uses prebuilt `@snazzah/davey` binaries for Discord DAVE E2EE voice encryption (no local C++ compiler required) and aligns with `discord.js@^14.28.1`.
- **`better-sqlite3`**: Deferred until Phase 4 (playlists/persistence) to avoid unnecessary native build tool requirements in Phase 1.
