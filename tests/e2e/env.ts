import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const REPO_ROOT = path.resolve(fileURLToPath(new URL('../..', import.meta.url)));

const parsedPort = Number(process.env.E2E_PORT ?? 3310);
if (!Number.isInteger(parsedPort) || parsedPort <= 0 || parsedPort > 65535) {
  throw new Error(`E2E_PORT 非法: ${process.env.E2E_PORT ?? ''}`);
}

export const E2E_PORT = parsedPort;

function detectLanHost(): string {
  const override = process.env.E2E_HOST?.trim();
  if (override) return override;
  const candidates = Object.values(os.networkInterfaces())
    .flatMap((entries) => entries ?? [])
    .filter((entry) => entry.family === 'IPv4' && !entry.internal)
    .map((entry) => entry.address);
  return (
    candidates.find((address) => address.startsWith('192.168.')) ??
    candidates.find((address) => address.startsWith('10.')) ??
    candidates[0] ??
    '127.0.0.1'
  );
}

export const E2E_HOST = detectLanHost();
export const E2E_BASE_URL = `http://${E2E_HOST}:${E2E_PORT}`;
export const MAPTILER_ORIGIN =
  process.env.MAPTILER_ORIGIN ?? 'http://127.0.0.1:3650';
export const ARTIFACT_DIR = path.join(
  REPO_ROOT,
  'test-results',
  'e2e-artifacts',
);
export const E2E_LOG_PATH = path.join(
  REPO_ROOT,
  'test-results',
  'e2e-server.log',
);
