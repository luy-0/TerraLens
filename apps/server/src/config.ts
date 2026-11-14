import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  ADMIN_SESSION_TTL_DAYS,
  MAX_IMAGE_BYTES,
  MAX_IMAGE_PIXELS,
  PLAYER_SESSION_TTL_DAYS,
} from '@terralens/contracts';

export interface AppConfig {
  nodeEnv: 'development' | 'test' | 'production';
  host: string;
  port: number;
  databasePath: string;
  storageDir: string;
  cookieSecure: boolean;
  playerSessionTtlMs: number;
  adminSessionTtlMs: number;
  maxImageBytes: number;
  maxImagePixels: number;
  deadlineTimerEnabled: boolean;
  deadlineTickMs: number;
  logLevel: string;
  appVersion: string;
  webDistDir: string;
  mapsDir: string;
  mapTilesOrigin: string;
}

type Env = Record<string, string | undefined>;

function parseInteger(
  value: string | undefined,
  fallback: number,
  name: string,
  min: number,
  max: number,
): number {
  if (value === undefined || value === '') return fallback;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < min || parsed > max) {
    throw new Error(`${name} 必须是 ${min}–${max} 之间的整数`);
  }
  return parsed;
}

function parseBoolean(value: string | undefined, fallback: boolean): boolean {
  if (value === undefined || value === '') return fallback;
  if (['1', 'true', 'yes', 'on'].includes(value.toLowerCase())) return true;
  if (['0', 'false', 'no', 'off'].includes(value.toLowerCase())) return false;
  throw new Error(`无法解析布尔值: ${value}`);
}

const REPO_ROOT = path.resolve(fileURLToPath(new URL('../../../', import.meta.url)));

function parseHttpOrigin(value: string | undefined, fallback: string): string {
  const raw = value && value.trim().length > 0 ? value : fallback;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error(`MAPTILER_ORIGIN 必须是合法 URL: ${raw}`);
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error('MAPTILER_ORIGIN 只支持 http/https');
  }
  return url.origin;
}

export function loadConfig(env: Env = process.env): AppConfig {
  const nodeEnv =
    env.NODE_ENV === 'production'
      ? 'production'
      : env.NODE_ENV === 'test'
        ? 'test'
        : 'development';
  const cwd = process.cwd();
  return {
    nodeEnv,
    host: env.HOST ?? '0.0.0.0',
    port: parseInteger(env.PORT, 3000, 'PORT', 0, 65535),
    databasePath: path.resolve(
      cwd,
      env.DATABASE_PATH ?? path.join(REPO_ROOT, 'data/terralens.sqlite'),
    ),
    storageDir: path.resolve(
      cwd,
      env.STORAGE_DIR ?? path.join(REPO_ROOT, 'data/uploads'),
    ),
    // 局域网线下 MVP 默认通过 HTTP 访问；只有明确启用 HTTPS 时才应开启 Secure Cookie。
    cookieSecure: parseBoolean(env.COOKIE_SECURE, false),
    playerSessionTtlMs: PLAYER_SESSION_TTL_DAYS * 24 * 60 * 60 * 1000,
    adminSessionTtlMs: ADMIN_SESSION_TTL_DAYS * 24 * 60 * 60 * 1000,
    maxImageBytes: MAX_IMAGE_BYTES,
    maxImagePixels: parseInteger(
      env.MAX_IMAGE_PIXELS,
      MAX_IMAGE_PIXELS,
      'MAX_IMAGE_PIXELS',
      1_000_000,
      200_000_000,
    ),
    deadlineTimerEnabled: parseBoolean(env.DEADLINE_TIMER_ENABLED, true),
    deadlineTickMs: parseInteger(env.DEADLINE_TICK_MS, 1000, 'DEADLINE_TICK_MS', 100, 60_000),
    logLevel: env.LOG_LEVEL ?? 'info',
    appVersion: env.npm_package_version ?? '0.1.0',
    webDistDir: path.resolve(
      cwd,
      env.WEB_DIST_DIR ?? path.join(REPO_ROOT, 'apps/web/dist'),
    ),
    mapsDir: path.resolve(
      cwd,
      env.MAPS_DIR ?? path.join(REPO_ROOT, 'apps/web/public/maps'),
    ),
    mapTilesOrigin: parseHttpOrigin(
      env.MAPTILER_ORIGIN,
      'http://127.0.0.1:3650',
    ),
  };
}

export function testConfig(overrides: Partial<AppConfig>): AppConfig {
  return {
    nodeEnv: 'test',
    host: '127.0.0.1',
    port: 0,
    databasePath: ':memory:',
    storageDir: path.resolve(process.cwd(), './data/test-uploads'),
    cookieSecure: false,
    playerSessionTtlMs: PLAYER_SESSION_TTL_DAYS * 24 * 60 * 60 * 1000,
    adminSessionTtlMs: ADMIN_SESSION_TTL_DAYS * 24 * 60 * 60 * 1000,
    maxImageBytes: MAX_IMAGE_BYTES,
    maxImagePixels: MAX_IMAGE_PIXELS,
    deadlineTimerEnabled: false,
    deadlineTickMs: 1000,
    logLevel: 'silent',
    appVersion: 'test',
    webDistDir: path.resolve(process.cwd(), './data/test-web-dist'),
    mapsDir: path.resolve(process.cwd(), './data/test-maps'),
    mapTilesOrigin: 'http://127.0.0.1:3650',
    ...overrides,
  };
}
