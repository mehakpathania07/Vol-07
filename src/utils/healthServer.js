import fs from 'node:fs';
import http from 'node:http';
import { BRAND } from '../config/brand.js';
import { logger } from './logger.js';

function escapeHtml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function renderStatusPage(state) {
  const discordLabel = state.discordConnected
    ? `Connected (${state.botTag ?? 'online'})`
    : state.discordError
      ? state.discordError
      : state.credentialsConfigured
        ? 'Connecting to Discord Gateway...'
        : 'Waiting for DISCORD_TOKEN and DISCORD_CLIENT_ID';

  const voiceLabel = state.voiceReady
    ? `Ready (${state.opusBackend} / libsodium / ffmpeg)`
    : state.voiceChecked
      ? 'Missing dependencies'
      : 'Checking...';

  const commandList =
    state.commands.length > 0
      ? state.commands.map((name) => `<code>/${escapeHtml(name)}</code>`).join(' ')
      : '<code>none</code>';

  const iconMarkup = BRAND.hasLocalIcon()
    ? `<img src="/assets/vol07-icon.jpg" alt="${escapeHtml(BRAND.name)} icon" class="icon" />`
    : '';

  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${escapeHtml(BRAND.name)} — ${escapeHtml(BRAND.tagline)}</title>
    <style>
      * { box-sizing: border-box; margin: 0; padding: 0; }
      body {
        min-height: 100vh;
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 24px;
        background: ${BRAND.hex.midnightPlum};
        color: ${BRAND.hex.cdSilver};
        font-family: ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      }
      .card {
        width: 100%;
        max-width: 520px;
        border: 1px solid rgba(175, 163, 232, 0.28);
        border-radius: 14px;
        padding: 28px;
        background: rgba(255, 255, 255, 0.03);
      }
      .header {
        display: flex;
        align-items: center;
        gap: 16px;
        margin-bottom: 20px;
      }
      .icon {
        width: 64px;
        height: 64px;
        border-radius: 10px;
        object-fit: cover;
        border: 1px solid rgba(221, 225, 233, 0.25);
        flex-shrink: 0;
      }
      h1 {
        font-size: 1.5rem;
        letter-spacing: 0.08em;
        color: ${BRAND.hex.cdSilver};
      }
      .tagline {
        margin-top: 4px;
        font-size: 0.78rem;
        letter-spacing: 0.16em;
        color: ${BRAND.hex.icyLavender};
      }
      .note {
        font-size: 0.9rem;
        line-height: 1.55;
        color: rgba(221, 225, 233, 0.82);
        margin-bottom: 20px;
      }
      .rows {
        border-top: 1px solid rgba(175, 163, 232, 0.18);
      }
      .row {
        display: flex;
        justify-content: space-between;
        gap: 16px;
        padding: 12px 0;
        border-bottom: 1px solid rgba(175, 163, 232, 0.14);
        font-size: 0.88rem;
      }
      .label { color: ${BRAND.hex.icyLavender}; }
      .value { text-align: right; color: ${BRAND.hex.cdSilver}; }
      .accent { color: ${BRAND.hex.acidLime}; }
      code {
        display: inline-block;
        padding: 2px 6px;
        border-radius: 4px;
        background: rgba(175, 163, 232, 0.14);
        color: ${BRAND.hex.acidLime};
        font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
        font-size: 0.82rem;
      }
      .footer {
        margin-top: 18px;
        font-size: 0.75rem;
        color: rgba(221, 225, 233, 0.55);
      }
    </style>
  </head>
  <body>
    <main class="card">
      <div class="header">
        ${iconMarkup}
        <div>
          <h1>${escapeHtml(BRAND.name)}</h1>
          <div class="tagline">${escapeHtml(BRAND.tagline)}</div>
        </div>
      </div>
      <p class="note">
        This HTTP endpoint is a lightweight health check for the VOL-07 Discord bot process (Phase 1 foundation).
        Music playback, lyrics, and playlists are not implemented yet.
      </p>
      <div class="rows">
        <div class="row">
          <span class="label">Process</span>
          <span class="value accent">Running</span>
        </div>
        <div class="row">
          <span class="label">Discord Gateway</span>
          <span class="value">${escapeHtml(discordLabel)}</span>
        </div>
        <div class="row">
          <span class="label">Voice Dependencies</span>
          <span class="value">${escapeHtml(voiceLabel)}</span>
        </div>
        <div class="row">
          <span class="label">Loaded Commands</span>
          <span class="value">${commandList}</span>
        </div>
      </div>
      <p class="footer">Health JSON: <code>/health</code></p>
    </main>
  </body>
</html>`;
}

/**
 * Starts a zero-dependency Node.js HTTP health server bound to 0.0.0.0.
 * Used when PORT is set by a host or when running `npm run dev` in a preview container.
 *
 * @param {number} port
 * @param {() => {
 *   discordConnected: boolean,
 *   botTag: string | null,
 *   credentialsConfigured: boolean,
 *   voiceChecked: boolean,
 *   voiceReady: boolean,
 *   opusBackend: string,
 *   commands: string[],
 *   uptimeSeconds: number,
 * }} getStatus
 * @returns {Promise<import('node:http').Server>}
 */
export function startHealthServer(port, getStatus) {
  const server = http.createServer((req, res) => {
    const requestUrl = new URL(req.url ?? '/', 'http://127.0.0.1');
    const pathname = requestUrl.pathname;

    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');

    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Method Not Allowed');
      return;
    }

    if (pathname === '/health') {
      const state = getStatus();
      const body = JSON.stringify({
        status: 'ok',
        name: BRAND.name,
        tagline: BRAND.tagline,
        discordConnected: state.discordConnected,
        credentialsConfigured: state.credentialsConfigured,
        discordError: state.discordError ?? null,
        voiceDependenciesReady: state.voiceReady,
        commandsLoaded: state.commands,
        uptimeSeconds: Math.floor(state.uptimeSeconds),
      });
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(req.method === 'HEAD' ? undefined : body);
      return;
    }

    if (pathname === '/assets/vol07-icon.jpg') {
      if (!BRAND.hasLocalIcon()) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Not Found');
        return;
      }
      const stat = fs.statSync(BRAND.iconPath);
      res.writeHead(200, {
        'Content-Type': 'image/jpeg',
        'Content-Length': stat.size,
        'Cache-Control': 'public, max-age=3600',
      });
      if (req.method === 'HEAD') {
        res.end();
        return;
      }
      fs.createReadStream(BRAND.iconPath).pipe(res);
      return;
    }

    if (pathname === '/') {
      const html = renderStatusPage(getStatus());
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(req.method === 'HEAD' ? undefined : html);
      return;
    }

    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not Found');
  });

  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '0.0.0.0', () => {
      server.removeListener('error', reject);
      logger.info('Health', `HTTP health server listening on http://0.0.0.0:${port}`);
      resolve(server);
    });
  });
}
