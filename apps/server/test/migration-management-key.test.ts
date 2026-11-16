import { mkdtemp, mkdir, copyFile, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { describe, expect, it } from 'vitest';
import { openDatabase } from '../src/db/client.js';
import { runMigrations } from '../src/db/migrate.js';
import { hashSecret } from '../src/lib/ids.js';

const DRIZZLE_DIR = fileURLToPath(new URL('../drizzle', import.meta.url));
const NOW = Date.UTC(2026, 10, 14, 8, 0, 0);
const LEGACY_KEY = 'legacy-management-key-for-migration-test';

const BUSINESS_TABLES = [
  'players',
  'player_sessions',
  'rooms',
  'admin_sessions',
  'image_assets',
  'questions',
  'game_sessions',
  'submissions',
  'idempotency_keys',
] as const;

/**
 * 0004 必须能在真实旧库（只有 management_key_hash、且已有关联业务数据）上原地
 * 迁移：只 ADD COLUMN / 换索引，不重建 rooms，否则 SQLite 会级联删除题目、
 * 赛次、提交等数据。本测试用 0000–0003 生成旧 schema，再运行当前迁移。
 */
describe('management_key 迁移兼容旧库', () => {
  it('保留全部业务行与引用，且可通过原值补录旧 Key', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'terralens-migrate-'));
    const oldMigrations = path.join(dir, 'drizzle-before-0004');
    const dbPath = path.join(dir, 'legacy.sqlite');
    const handle = openDatabase(dbPath);
    try {
      await mkdir(path.join(oldMigrations, 'meta'), { recursive: true });
      const journalText = await readFile(
        path.join(DRIZZLE_DIR, 'meta', '_journal.json'),
        'utf8',
      );
      const journal = JSON.parse(journalText) as {
        entries: Array<{ idx: number; tag: string }>;
      };
      const oldEntries = journal.entries.filter((entry) => entry.idx <= 3);
      expect(oldEntries.map((entry) => entry.idx)).toEqual([0, 1, 2, 3]);
      await writeFile(
        path.join(oldMigrations, 'meta', '_journal.json'),
        JSON.stringify({ ...journal, entries: oldEntries }),
      );
      for (const entry of oldEntries) {
        await copyFile(
          path.join(DRIZZLE_DIR, `${entry.tag}.sql`),
          path.join(oldMigrations, `${entry.tag}.sql`),
        );
      }
      migrate(handle.db, { migrationsFolder: oldMigrations });

      const legacyHash = hashSecret(LEGACY_KEY);
      handle.sqlite
        .prepare(
          `INSERT INTO rooms
            (id, join_code, management_key_hash, settings_json, question_ids_json, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          'room-old',
          '123456',
          legacyHash,
          '{"answerDurationSeconds":60}',
          '["question-old"]',
          NOW,
          NOW,
        );
      handle.sqlite
        .prepare('INSERT INTO players (id, nickname, created_at) VALUES (?, ?, ?)')
        .run('player-old', '旧玩家', NOW);
      handle.sqlite
        .prepare(
          `INSERT INTO image_assets
            (id, owner_room_id, file_path, media_type, byte_size, width, height, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          'image-old',
          'room-old',
          'uploads/image-old.webp',
          'image/webp',
          1024,
          800,
          600,
          NOW,
        );
      handle.sqlite
        .prepare(
          `INSERT INTO questions
            (id, owner_room_id, image_id, status, location_name, description,
             answer_lat, answer_lng, notes, tags_json, created_by_player_id, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          'question-old',
          'room-old',
          'image-old',
          'ready',
          '旧地点',
          '',
          31.2304,
          121.4737,
          '',
          '[]',
          'player-old',
          NOW,
          NOW,
        );
      handle.sqlite
        .prepare(
          `INSERT INTO game_sessions
            (id, room_id, sequence, phase, question_ids_json, settings_json,
             scoring_version, player_ids_json, current_index, last_settled_index,
             phase_version, question_started_at, deadline_at, started_at, ended_at,
             created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          'session-old',
          'room-old',
          1,
          'finished',
          '["question-old"]',
          '{"answerDurationSeconds":60}',
          'distance-v1',
          '["player-old"]',
          0,
          0,
          2,
          NOW - 20_000,
          NOW - 10_000,
          NOW - 20_000,
          NOW,
          NOW,
          NOW,
        );
      handle.sqlite
        .prepare(
          `INSERT INTO submissions
            (game_session_id, question_id, player_id, lat, lng, distance_km,
             score, revision, submitted_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          'session-old',
          'question-old',
          'player-old',
          31.2,
          121.4,
          3.7,
          95,
          1,
          NOW - 15_000,
          NOW - 15_000,
        );
      handle.sqlite
        .prepare(
          `INSERT INTO admin_sessions (token_hash, room_id, created_at, expires_at)
           VALUES (?, ?, ?, ?)`,
        )
        .run('admin-token-hash', 'room-old', NOW, NOW + 60_000);
      handle.sqlite
        .prepare(
          `INSERT INTO player_sessions (token_hash, player_id, created_at, expires_at)
           VALUES (?, ?, ?, ?)`,
        )
        .run('player-token-hash', 'player-old', NOW, NOW + 60_000);
      handle.sqlite
        .prepare(
          `INSERT INTO idempotency_keys (key, session_id, action, created_at)
           VALUES (?, ?, ?, ?)`,
        )
        .run('idem-old', 'session-old', 'finish', NOW);

      const countsBefore = countTables(handle.sqlite);
      expect(countsBefore).toMatchObject({
        players: 1,
        player_sessions: 1,
        rooms: 1,
        admin_sessions: 1,
        image_assets: 1,
        questions: 1,
        game_sessions: 1,
        submissions: 1,
        idempotency_keys: 1,
      });

      runMigrations(handle.db);

      expect(countTables(handle.sqlite)).toEqual(countsBefore);
      expect(handle.sqlite.pragma('foreign_key_check')).toEqual([]);

      const roomColumns = handle.sqlite
        .prepare('PRAGMA table_info(rooms)')
        .all() as Array<{ name: string; notnull: number }>;
      expect(
        roomColumns.find((column) => column.name === 'management_key')?.notnull,
      ).toBe(0);
      expect(
        roomColumns.find((column) => column.name === 'management_key_hash')
          ?.notnull,
      ).toBe(1);

      const oldRoom = handle.sqlite
        .prepare(
          'SELECT id, management_key, management_key_hash FROM rooms WHERE id = ?',
        )
        .get('room-old') as {
        management_key: string | null;
        management_key_hash: string;
      };
      expect(oldRoom.management_key).toBeNull();
      expect(oldRoom.management_key_hash).toBe(legacyHash);

      expect(
        handle.sqlite
          .prepare(
            `SELECT COUNT(*) AS count FROM questions
             WHERE id = 'question-old' AND owner_room_id = 'room-old' AND image_id = 'image-old'`,
          )
          .get(),
      ).toEqual({ count: 1 });
      expect(
        handle.sqlite
          .prepare(
            `SELECT COUNT(*) AS count FROM submissions
             WHERE game_session_id = 'session-old' AND question_id = 'question-old' AND player_id = 'player-old'`,
          )
          .get(),
      ).toEqual({ count: 1 });
      expect(
        handle.sqlite
          .prepare(
            `SELECT COUNT(*) AS count FROM game_sessions
             WHERE id = 'session-old' AND room_id = 'room-old'`,
          )
          .get(),
      ).toEqual({ count: 1 });

      const indexList = handle.sqlite
        .prepare('PRAGMA index_list(rooms)')
        .all() as Array<{ name: string; unique: number; partial: number }>;
      const hashIndex = indexList.find(
        (index) => index.name === 'rooms_management_key_hash_unique',
      );
      expect(hashIndex).toMatchObject({ unique: 1, partial: 1 });
      expect(
        indexList.find((index) => index.name === 'rooms_management_key_unique'),
      ).toMatchObject({ unique: 1, partial: 0 });
      const indexSql = handle.sqlite
        .prepare("SELECT sql FROM sqlite_master WHERE type = 'index' AND name = ?")
        .pluck()
        .get('rooms_management_key_hash_unique') as string;
      expect(indexSql).toContain('WHERE');
      expect(indexSql).toContain("<> ''");

      // 新房间统一写 legacy 空串，必须能多个并存，不被旧唯一索引挡住。
      const insertNewRoom = handle.sqlite.prepare(
        `INSERT INTO rooms
          (id, join_code, management_key, management_key_hash, settings_json, question_ids_json, created_at, updated_at)
         VALUES (?, ?, ?, '', ?, '[]', ?, ?)`,
      );
      insertNewRoom.run(
        'room-new-1',
        '654321',
        'new-management-key-1',
        '{"answerDurationSeconds":60}',
        NOW,
        NOW,
      );
      insertNewRoom.run(
        'room-new-2',
        '654322',
        'new-management-key-2',
        '{"answerDurationSeconds":60}',
        NOW,
        NOW,
      );
    } finally {
      handle.close();
      await rm(dir, { recursive: true, force: true });
    }
  });
});

function countTables(sqlite: ReturnType<typeof openDatabase>['sqlite']) {
  const counts: Record<string, number> = {};
  for (const table of BUSINESS_TABLES) {
    const row = sqlite
      .prepare(`SELECT COUNT(*) AS count FROM \`${table}\``)
      .get() as { count: number };
    counts[table] = row.count;
  }
  return counts;
}
