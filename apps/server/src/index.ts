import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { loadConfig } from './config.js';
import { openDatabase } from './db/client.js';
import { runMigrations } from './db/migrate.js';
import { buildApp } from './app.js';

const envFile = fileURLToPath(new URL('../../../.env', import.meta.url));
if (existsSync(envFile)) {
  process.loadEnvFile(envFile);
}

const config = loadConfig();
const database = openDatabase(config.databasePath);
runMigrations(database.db);

const { app, context } = await buildApp({
  config,
  db: database.db,
  logger: true,
});

context.services.identity.cleanupExpiredSessions();
const settled = context.services.sessions.settleExpiredSessions();
if (settled > 0) {
  app.log.info({ settled }, '重启恢复：已结算超时的当前题目');
}

try {
  await app.listen({ host: config.host, port: config.port });
  app.log.info(
    {
      host: config.host,
      port: config.port,
      databasePath: config.databasePath,
      storageDir: config.storageDir,
    },
    'TerraLens server started',
  );
} catch (error) {
  app.log.error({ err: error }, 'TerraLens server failed to start');
  database.close();
  process.exit(1);
}

let shuttingDown = false;
async function shutdown(signal: string): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;
  app.log.info({ signal }, 'TerraLens server shutting down');
  const closing = app.close();
  app.server.closeAllConnections?.();
  try {
    await closing;
  } finally {
    database.close();
    process.exit(0);
  }
}

process.on('SIGINT', () => {
  void shutdown('SIGINT');
});
process.on('SIGTERM', () => {
  void shutdown('SIGTERM');
});
