const LEVELS = Object.freeze({
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
});

const ANSI = Object.freeze({
  reset: '\x1b[0m',
  dim: '\x1b[2m',
  lavender: '\x1b[38;2;175;163;232m',
  lime: '\x1b[38;2;216;243;106m',
  silver: '\x1b[38;2;221;225;233m',
  amber: '\x1b[38;2;255;196;107m',
  coral: '\x1b[38;2;255;118;118m',
});

function getThreshold() {
  const configured = (process.env.LOG_LEVEL ?? 'info').toLowerCase();
  return LEVELS[configured] ?? LEVELS.info;
}

function formatTimestamp() {
  return new Date().toISOString().replace('T', ' ').slice(0, 19);
}

function writeLog(level, color, label, scope, message, meta) {
  if (LEVELS[level] < getThreshold()) return;

  const timestamp = `${ANSI.dim}${formatTimestamp()}${ANSI.reset}`;
  const brandTag = `${ANSI.lavender}[VOL-07]${ANSI.reset}`;
  const levelTag = `${color}${label.padEnd(5)}${ANSI.reset}`;
  const scopeTag = scope ? `${ANSI.silver}[${scope}]${ANSI.reset} ` : '';
  const line = `${timestamp} ${brandTag} ${levelTag} ${scopeTag}${message}`;

  if (level === 'error') {
    console.error(line);
  } else if (level === 'warn') {
    console.warn(line);
  } else {
    console.log(line);
  }

  if (meta !== undefined) {
    if (meta instanceof Error) {
      console.error(`${ANSI.coral}${meta.stack ?? meta.message}${ANSI.reset}`);
    } else {
      console.log(`${ANSI.dim}${JSON.stringify(meta, null, 2)}${ANSI.reset}`);
    }
  }
}

export const logger = Object.freeze({
  debug: (scope, message, meta) => writeLog('debug', ANSI.dim, 'DEBUG', scope, message, meta),
  info: (scope, message, meta) => writeLog('info', ANSI.lime, 'INFO', scope, message, meta),
  warn: (scope, message, meta) => writeLog('warn', ANSI.amber, 'WARN', scope, message, meta),
  error: (scope, message, meta) => writeLog('error', ANSI.coral, 'ERROR', scope, message, meta),
});
