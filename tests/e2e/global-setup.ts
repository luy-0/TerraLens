import { spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { createWriteStream, existsSync, type WriteStream } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import {
  E2E_BASE_URL,
  E2E_LOG_PATH,
  E2E_PORT,
  MAPTILER_ORIGIN,
  REPO_ROOT,
} from './env';

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

async function assertPortFree(port: number): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const server = net.createServer();
    server.once('error', () => {
      reject(
        new Error(
          `E2E_PORT ${port} 已被占用；测试拒绝结束任何非本测试启动的进程。`,
        ),
      );
    });
    server.listen(port, '0.0.0.0', () => {
      server.close(() => resolve());
    });
  });
}

async function assertMaptilerReadable(): Promise<void> {
  const url = new URL('/api/tiles/china-2020/0/0/0', MAPTILER_ORIGIN);
  let response: Response;
  try {
    response = await fetch(url, {
      signal: AbortSignal.timeout(5_000),
      headers: { 'accept-encoding': 'identity' },
    });
  } catch (error) {
    throw new Error(
      `MapTiler 只读预检失败 (${url.origin})：${String(error)}。测试不会启动或重启 MapTiler。`,
    );
  }
  if (!response.ok) {
    throw new Error(
      `MapTiler 预检返回 ${response.status} (${url.origin})。测试不会启动或重启 MapTiler。`,
    );
  }
  const bytes = (await response.arrayBuffer()).byteLength;
  if (bytes === 0) {
    throw new Error('MapTiler 预检返回空瓦片，无法验证真实地图。');
  }
}

async function tailLog(): Promise<string> {
  try {
    const content = await readFile(E2E_LOG_PATH, 'utf8');
    return content.split('\n').slice(-60).join('\n');
  } catch {
    return '(server log unavailable)';
  }
}

async function stopChild(
  child: ChildProcess,
  logStream: WriteStream,
): Promise<void> {
  if (child.exitCode !== null || child.signalCode !== null) {
    if (!logStream.writableEnded) logStream.end();
    return;
  }
  child.kill('SIGTERM');
  const exited = await Promise.race([
    once(child, 'exit').then(() => true),
    sleep(10_000).then(() => false),
  ]);
  if (!exited && child.pid) {
    try {
      // 只终止本测试 spawn 的 PID（不是按端口或进程名清理）。
      process.kill(child.pid, 'SIGKILL');
    } catch {
      // Already exited.
    }
    await Promise.race([once(child, 'exit'), sleep(3_000)]);
  }
  if (!logStream.writableEnded) logStream.end();
}

export default async function globalSetup(): Promise<() => Promise<void>> {
  const serverEntry = path.join(REPO_ROOT, 'apps/server/dist/index.js');
  const webIndex = path.join(REPO_ROOT, 'apps/web/dist/index.html');
  if (!existsSync(serverEntry) || !existsSync(webIndex)) {
    throw new Error(
      '缺少生产构建产物。请先运行 `pnpm build`，或用 `pnpm test:e2e`（会自动 build）。',
    );
  }

  await assertPortFree(E2E_PORT);
  await assertMaptilerReadable();

  const tempRoot = await mkdtemp(path.join(os.tmpdir(), 'terralens-e2e-'));
  const uploadsDir = path.join(tempRoot, 'uploads');
  const databasePath = path.join(tempRoot, 'terralens.sqlite');
  await mkdir(path.dirname(E2E_LOG_PATH), { recursive: true });
  const logStream = createWriteStream(E2E_LOG_PATH, { flags: 'w' });

  const child = spawn(process.execPath, [serverEntry], {
    cwd: REPO_ROOT,
    env: {
      ...process.env,
      NODE_ENV: 'production',
      HOST: '0.0.0.0',
      PORT: String(E2E_PORT),
      DATABASE_PATH: databasePath,
      STORAGE_DIR: uploadsDir,
      WEB_DIST_DIR: path.join(REPO_ROOT, 'apps/web/dist'),
      MAPS_DIR: path.join(REPO_ROOT, 'apps/web/public/maps'),
      MAPTILER_ORIGIN,
      COOKIE_SECURE: 'false',
      DEADLINE_TIMER_ENABLED: 'true',
      DEADLINE_TICK_MS: '500',
      LOG_LEVEL: 'warn',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stdout?.pipe(logStream);
  child.stderr?.pipe(logStream);

  let spawnError: Error | null = null;
  child.once('error', (error) => {
    spawnError = error;
  });
  let exited: { code: number | null; signal: NodeJS.Signals | null } | null =
    null;
  child.once('exit', (code, signal) => {
    exited = { code, signal };
  });

  const deadline = Date.now() + 30_000;
  try {
    while (Date.now() < deadline) {
      if (spawnError) throw spawnError;
      if (exited) {
        throw new Error(
          `临时 Node 服务提前退出 (${JSON.stringify(exited)}):\n${await tailLog()}`,
        );
      }
      try {
        const response = await fetch(`${E2E_BASE_URL}/api/health`, {
          signal: AbortSignal.timeout(1_000),
        });
        if (response.ok) {
          return async () => {
            await stopChild(child, logStream);
            await rm(tempRoot, { recursive: true, force: true });
          };
        }
      } catch {
        // Server not listening yet.
      }
      await sleep(250);
    }
    throw new Error(`临时 Node 服务未在 30s 内就绪:\n${await tailLog()}`);
  } catch (error) {
    await stopChild(child, logStream);
    await rm(tempRoot, { recursive: true, force: true });
    throw error;
  }
}
