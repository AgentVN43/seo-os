import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
export const ROOT_DIR = path.resolve(__dirname, '..');
export const ENV_PATH = path.join(ROOT_DIR, '.env');
export const DATA_DIR = path.join(ROOT_DIR, 'data');
export const BACKUPS_DIR = path.join(DATA_DIR, 'backups');

/**
 * Parse a .env file into a key-value map without external dependencies.
 */
function parseEnvFile(filePath) {
  const result = {};
  if (!fs.existsSync(filePath)) return result;

  const raw = fs.readFileSync(filePath, 'utf8');
  const lines = raw.split(/\r?\n/);

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;

    const eqIndex = trimmed.indexOf('=');
    if (eqIndex === -1) continue;

    const key = trimmed.slice(0, eqIndex).trim();
    let value = trimmed.slice(eqIndex + 1).trim();

    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }

    result[key] = value;
  }

  return result;
}

/**
 * Dynamically load configuration from .env (and fallback to process.env).
 * Reloads on call so editing .env does not require restarting the server.
 */
export function getConfig() {
  const fileEnv = parseEnvFile(ENV_PATH);
  const env = { ...process.env, ...fileEnv };

  const rawUrl = (env.WP_URL || '').trim().replace(/\/+$/, '');
  const wpUser = (env.WP_USER || '').trim();
  const wpAppPassword = (env.WP_APP_PASSWORD || '').trim();
  const port = Number.parseInt(env.PORT || '3456', 10) || 3456;
  const syncConcurrency = Math.max(
    1,
    Math.min(15, Number.parseInt(env.SYNC_CONCURRENCY || '5', 10) || 5)
  );

  const isConfigured = Boolean(
    rawUrl &&
      wpUser &&
      wpAppPassword &&
      !rawUrl.includes('your-wordpress-site.com') &&
      wpUser !== 'your_wp_username'
  );

  return {
    wpUrl: rawUrl,
    wpUser,
    wpAppPassword,
    port,
    syncConcurrency,
    isConfigured,
    hasEnvFile: fs.existsSync(ENV_PATH),
  };
}

export function getAuthHeader(config = getConfig()) {
  const token = Buffer.from(`${config.wpUser}:${config.wpAppPassword}`, 'utf8').toString('base64');
  return `Basic ${token}`;
}
