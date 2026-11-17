import { sql } from 'drizzle-orm';
import {
  check,
  index,
  integer,
  primaryKey,
  real,
  sqliteTable,
  text,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core';
import type {
  GamePhase,
  QuestionStatus,
  RoomSettings,
  ScoringVersion,
} from '@terralens/contracts';

/**
 * 数据库行类型不对外暴露。所有 API DTO 在 services 中显式映射。
 * 时间列统一保存 Unix epoch 毫秒（整数），API 层转换为 ISO 8601。
 */

export const players = sqliteTable(
  'players',
  {
    id: text('id').primaryKey(),
    nickname: text('nickname').notNull(),
    createdAt: integer('created_at').notNull(),
  },
  (table) => [
    check(
      'players_nickname_length_check',
      sql`length(${table.nickname}) between 1 and 20`,
    ),
  ],
);

export const rooms = sqliteTable(
  'rooms',
  {
    id: text('id').primaryKey(),
    joinCode: text('join_code').notNull().unique(),
    /** 房间展示名称；空字符串表示未设置。独立于 settings JSON。 */
    displayName: text('display_name').notNull().default(''),
    /**
     * 房间管理 Key 原值。产品决定不做强保密：主持人在管理页可再次查看与复制，
     * 因此按原值保存（唯一）。旧库只有摘要的房间此列为 null，验证成功后补录。
     */
    managementKey: text('management_key'),
    /**
     * 历史兼容：旧库只保存 Key 的 SHA-256 摘要。新房间写空串，不保存摘要；
     * 旧行验证成功后补录原值并清空为 ''。
     */
    managementKeyHash: text('management_key_hash').notNull(),
    settingsJson: text('settings_json', { mode: 'json' })
      .$type<RoomSettings>()
      .notNull(),
    questionIdsJson: text('question_ids_json', { mode: 'json' })
      .$type<string[]>()
      .notNull(),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (table) => [
    check('rooms_join_code_check', sql`length(${table.joinCode}) = 6`),
    uniqueIndex('rooms_management_key_unique').on(table.managementKey),
    /**
     * 旧摘要唯一索引改为部分索引：新房间统一存空串，不能被唯一约束挡住；
     * 只有仍带 legacy 摘要的历史行参与唯一性检查。
     */
    uniqueIndex('rooms_management_key_hash_unique')
      .on(table.managementKeyHash)
      .where(sql`${table.managementKeyHash} <> ''`),
  ],
);

export const imageAssets = sqliteTable(
  'image_assets',
  {
    id: text('id').primaryKey(),
    ownerRoomId: text('owner_room_id').references(() => rooms.id, {
      onDelete: 'set null',
    }),
    filePath: text('file_path').notNull(),
    mediaType: text('media_type').$type<'image/webp'>().notNull(),
    byteSize: integer('byte_size').notNull(),
    width: integer('width').notNull(),
    height: integer('height').notNull(),
    createdAt: integer('created_at').notNull(),
  },
  (table) => [
    index('image_assets_owner_room_idx').on(table.ownerRoomId),
    check('image_assets_size_check', sql`${table.byteSize} > 0`),
    check(
      'image_assets_dimensions_check',
      sql`${table.width} > 0 and ${table.height} > 0`,
    ),
  ],
);

export const questions = sqliteTable(
  'questions',
  {
    id: text('id').primaryKey(),
    ownerRoomId: text('owner_room_id')
      .notNull()
      .references(() => rooms.id, { onDelete: 'cascade' }),
    imageId: text('image_id').references(() => imageAssets.id, {
      onDelete: 'set null',
    }),
    status: text('status').$type<QuestionStatus>().notNull(),
    locationName: text('location_name'),
    description: text('description').notNull().default(''),
    answerLat: real('answer_lat'),
    answerLng: real('answer_lng'),
    notes: text('notes').notNull(),
    tagsJson: text('tags_json', { mode: 'json' }).$type<string[]>().notNull(),
    createdByPlayerId: text('created_by_player_id').references(() => players.id, {
      onDelete: 'set null',
    }),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (table) => [
    index('questions_owner_room_idx').on(table.ownerRoomId),
    index('questions_image_idx').on(table.imageId),
    check(
      'questions_status_check',
      sql`${table.status} in ('empty', 'draft', 'ready')`,
    ),
    check(
      'questions_answer_pair_check',
      sql`(${table.answerLat} is null) = (${table.answerLng} is null)`,
    ),
    check(
      'questions_answer_range_check',
      sql`(${table.answerLat} is null or (${table.answerLat} between -90 and 90)) and (${table.answerLng} is null or (${table.answerLng} between -180 and 180))`,
    ),
  ],
);

export const gameSessions = sqliteTable(
  'game_sessions',
  {
    id: text('id').primaryKey(),
    roomId: text('room_id')
      .notNull()
      .references(() => rooms.id, { onDelete: 'cascade' }),
    sequence: integer('sequence').notNull(),
    phase: text('phase').$type<GamePhase>().notNull(),
    questionIdsJson: text('question_ids_json', { mode: 'json' })
      .$type<string[]>()
      .notNull(),
    settingsJson: text('settings_json', { mode: 'json' })
      .$type<RoomSettings>()
      .notNull(),
    scoringVersion: text('scoring_version')
      .$type<ScoringVersion>()
      .notNull(),
    playerIdsJson: text('player_ids_json', { mode: 'json' })
      .$type<string[]>()
      .notNull(),
    currentIndex: integer('current_index').notNull(),
    lastSettledIndex: integer('last_settled_index').notNull(),
    phaseVersion: integer('phase_version').notNull(),
    questionStartedAt: integer('question_started_at'),
    deadlineAt: integer('deadline_at'),
    startedAt: integer('started_at'),
    endedAt: integer('ended_at'),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (table) => [
    index('game_sessions_room_idx').on(table.roomId),
    uniqueIndex('game_sessions_room_sequence_unique').on(
      table.roomId,
      table.sequence,
    ),
    uniqueIndex('game_sessions_one_unfinished_per_room')
      .on(table.roomId)
      .where(sql`${table.phase} <> 'finished'`),
    check(
      'game_sessions_phase_check',
      sql`${table.phase} in ('waiting', 'answering', 'question_result', 'finished')`,
    ),
    check('game_sessions_phase_version_check', sql`${table.phaseVersion} >= 0`),
    check(
      'game_sessions_index_check',
      sql`${table.currentIndex} >= -1 and ${table.lastSettledIndex} >= -1`,
    ),
    check(
      'game_sessions_scoring_version_check',
      sql`${table.scoringVersion} = 'distance-v1'`,
    ),
  ],
);

export const submissions = sqliteTable(
  'submissions',
  {
    gameSessionId: text('game_session_id')
      .notNull()
      .references(() => gameSessions.id, { onDelete: 'cascade' }),
    questionId: text('question_id')
      .notNull()
      .references(() => questions.id, { onDelete: 'restrict' }),
    playerId: text('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'restrict' }),
    lat: real('lat').notNull(),
    lng: real('lng').notNull(),
    distanceKm: real('distance_km').notNull(),
    score: integer('score').notNull(),
    revision: integer('revision').notNull(),
    submittedAt: integer('submitted_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (table) => [
    primaryKey({
      name: 'submissions_pk',
      columns: [table.gameSessionId, table.questionId, table.playerId],
    }),
    index('submissions_session_idx').on(table.gameSessionId),
    index('submissions_player_idx').on(table.playerId),
    check(
      'submissions_coordinates_check',
      sql`${table.lat} between -90 and 90 and ${table.lng} between -180 and 180`,
    ),
    check(
      'submissions_distance_score_check',
      sql`${table.distanceKm} >= 0 and ${table.score} between 0 and 100`,
    ),
    check('submissions_revision_check', sql`${table.revision} >= 1`),
  ],
);

export const playerSessions = sqliteTable(
  'player_sessions',
  {
    tokenHash: text('token_hash').primaryKey(),
    playerId: text('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    createdAt: integer('created_at').notNull(),
    expiresAt: integer('expires_at').notNull(),
  },
  (table) => [
    index('player_sessions_player_idx').on(table.playerId),
    index('player_sessions_expiry_idx').on(table.expiresAt),
  ],
);

export const adminSessions = sqliteTable(
  'admin_sessions',
  {
    tokenHash: text('token_hash').primaryKey(),
    roomId: text('room_id')
      .notNull()
      .references(() => rooms.id, { onDelete: 'cascade' }),
    createdAt: integer('created_at').notNull(),
    expiresAt: integer('expires_at').notNull(),
  },
  (table) => [
    index('admin_sessions_room_idx').on(table.roomId),
    index('admin_sessions_expiry_idx').on(table.expiresAt),
  ],
);

export const idempotencyKeys = sqliteTable(
  'idempotency_keys',
  {
    key: text('key').primaryKey(),
    sessionId: text('session_id')
      .notNull()
      .references(() => gameSessions.id, { onDelete: 'cascade' }),
    action: text('action').notNull(),
    createdAt: integer('created_at').notNull(),
  },
  (table) => [index('idempotency_keys_session_idx').on(table.sessionId)],
);

export type RoomRow = typeof rooms.$inferSelect;
export type ImageAssetRow = typeof imageAssets.$inferSelect;
export type QuestionRow = typeof questions.$inferSelect;
export type GameSessionRow = typeof gameSessions.$inferSelect;
export type SubmissionRow = typeof submissions.$inferSelect;
export type PlayerRow = typeof players.$inferSelect;
export type PlayerSessionRow = typeof playerSessions.$inferSelect;
export type AdminSessionRow = typeof adminSessions.$inferSelect;
