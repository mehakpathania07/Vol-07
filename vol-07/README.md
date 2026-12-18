# VOL-07 — MUSIC BEYOND SOUND

A custom, modular Discord Music Bot built from scratch with **Node.js**, **Discord.js v14**, **@discordjs/voice**, and **SQLite**.

> **Aesthetic:** Futuristic, dreamy, nostalgic CD jewel-case hardware.  
> **Brand Palette:** Midnight Plum (`#171523`) • Icy Lavender (`#AFA3E8`) • Acid Lime (`#D8F36A`) • CD Silver (`#DDE1E9`)

---

## Phase 1 Foundation (Current)

- Modular ESM architecture (`commands/`, `events/`, `core/`, `config/`, `deploy/`, `utils/`)
- Minimal, non-privileged Discord Gateway intents (`Guilds`, `GuildVoiceStates`)
- Automatic recursive slash command & event loaders
- Guild (instant) & Global slash command deployment via Discord REST API
- Voice dependency configuration (`@discordjs/voice`, `ffmpeg-static`, `libsodium-wrappers`, `opusscript`, `prism-media`)
- Branded `/ping` and `/help` slash commands using the VOL-07 CD jewel-case icon
- Fail-fast `.env` validation and structured console logging

---

## Folder Structure

```text
vol-07/
├── assets/
│   └── vol07-icon.jpg              # Brand CD jewel-case icon
├── src/
│   ├── commands/
│   │   ├── utility/
│   │   │   ├── help.js             # /help slash command
│   │   │   └── ping.js             # /ping slash command
│   │   ├── music/                  # Phase 2+: playback & queue commands
│   │   ├── lyrics/                 # Phase 3+: lyrics & karaoke commands
│   │   └── playlists/              # Phase 4+: saved playlist commands
│   ├── config/
│   │   ├── brand.js                # Brand colors, tagline, and asset paths
│   │   └── env.js                  # Dotenv loading & validation
│   ├── core/
│   │   ├── client.js               # Discord.js Client & Gateway intents
│   │   ├── commandLoader.js        # Recursive slash command loader
│   │   └── eventLoader.js          # Gateway event listener loader
│   ├── database/                   # Phase 4+: SQLite persistence
│   ├── deploy/
│   │   └── registerCommands.js     # Guild/Global slash command deployer
│   ├── events/
│   │   ├── clientReady.js          # Ready state, presence & voice check
│   │   └── interactionCreate.js    # Slash command & autocomplete router
│   ├── providers/                  # Phase 2+: legal audio & lyrics adapters
│   ├── services/                   # Phase 2+: voice, queue & sync services
│   └── utils/
│       ├── embedBuilder.js         # VOL-07 embed & icon attachment factory
│       ├── logger.js               # Structured ANSI logger
│       └── voiceCheck.js           # Voice stack diagnostics & FFmpeg setup
├── .env.example                    # Safe environment variable template
├── .gitignore
├── index.js                        # Application entrypoint
├── package.json
└── README.md
```

---

## Prerequisites

1. **Node.js v20.0.0 or higher** (recommended: Node.js 22 LTS)
2. **Visual Studio Code**
3. **A Discord Application & Bot** created in the [Discord Developer Portal](https://discord.com/developers/applications)

---

## Discord Developer Portal Setup

1. Go to the **Discord Developer Portal** → **New Application** → name it `VOL-07`.
2. Open the **Bot** tab:
   - Upload `assets/vol07-icon.jpg` as the bot avatar.
   - Click **Reset Token** and copy your **Bot Token** (keep this secret!).
   - Under **Privileged Gateway Intents**, you do **not** need to enable privileged intents for Phase 1.
3. Open **OAuth2** → **General** (or **Overview**) and copy your **Application ID / Client ID**.
4. Open **OAuth2** → **URL Generator**:
   - **Scopes:** check `bot` and `applications.commands`
   - **Bot Permissions:** check `View Channels`, `Send Messages`, `Embed Links`, `Attach Files`, `Connect`, `Speak`, `Use Voice Activity`
   - Open the generated URL in your browser and invite **VOL-07** to your test server.

---

## Installation & Running in VS Code

1. **Open the project folder (`vol-07`) in VS Code:**
   - Launch VS Code → `File` → `Open Folder...` → select `vol-07`.
2. **Open the integrated terminal** (`Ctrl + `` ` or `Terminal` → `New Terminal`).
3. **Verify Node.js version:**
   ```bash
   node -v
   ```
4. **Install dependencies:**
   ```bash
   npm install
   ```
5. **Create your `.env` file:**
   - Copy `.env.example` to `.env`:
     - macOS / Linux / Git Bash: `cp .env.example .env`
     - Windows PowerShell: `Copy-Item .env.example .env`
   - Fill in `DISCORD_TOKEN`, `DISCORD_CLIENT_ID`, and (for instant command testing) `DISCORD_GUILD_ID`.
6. **Verify voice dependencies (optional diagnostic):**
   ```bash
   npm run voice:check
   ```
7. **Register slash commands with Discord:**
   ```bash
   npm run deploy:commands
   ```
8. **Start VOL-07:**
   - Development mode (auto-restarts on file save):
     ```bash
     npm run dev
     ```
   - Production mode:
     ```bash
     npm start
     ```
9. **Test in Discord:**
   - Run `/ping` and `/help` in your server.

---

## Planned Roadmap

- **Phase 1 (Complete):** Core architecture, client, intents, command/event loaders, REST registration, voice dependency setup, `/ping` & `/help`.
- **Phase 2:** Provider-independent legal music source adapters, voice connection manager, audio player, `/play`, `/search`, `/pause`, `/resume`, `/skip`, `/stop`, `/volume`, `/nowplaying`.
- **Phase 3:** Queue management, shuffle, repeat, autoplay, interactive Discord control buttons.
- **Phase 4:** Authorized lyrics & synchronized karaoke display, SQLite database & custom `/playlist` management.
