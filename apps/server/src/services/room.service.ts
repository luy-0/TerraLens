import { and, desc, eq, inArray, isNull, ne } from 'drizzle-orm';
import {
  DEFAULT_ANSWER_DURATION_SECONDS,
  DEFAULT_ROOM_SETTINGS,
  DEFAULT_SCORE_DECAY_METERS,
  MAX_SCORE_DECAY_METERS,
  MAX_ANSWER_DURATION_SECONDS,
  MAX_ROOM_DISPLAY_NAME_LENGTH,
  MIN_ANSWER_DURATION_SECONDS,
  type PublicRoomInfo,
  type RoomAdminView,
  type RoomSettings,
  type UpdateRoomSettingsRequest,
} from '@terralens/contracts';
import type { AppConfig } from '../config.js';
import type { Clock } from '../lib/clock.js';
import type { Db, Transaction } from '../db/client.js';
import {
  gameSessions,
  questions,
  rooms,
  type GameSessionRow,
  type RoomRow,
} from '../db/schema.js';
import { badRequest, conflict, notFound } from '../lib/errors.js';
import {
  constantTimeEqualHex,
  constantTimeEqualText,
  hashSecret,
  newEntityId,
  newJoinCode,
  newManagementKey,
} from '../lib/ids.js';
import { toIsoRequired } from '../lib/time.js';

const RUNNING_PHASES = ['answering', 'question_result'] as const;

export class RoomService {
  constructor(
    private readonly db: Db,
    private readonly clock: Clock,
    private readonly _config: AppConfig,
  ) {}

  /**
   * 按管理 Key 原值查找所属房间。
   *
   * 新房间只保存原值；旧房间只有 `management_key_hash`，因此按“原值优先、
   * 摘要兼容”的顺序查找。只要有一种方式验证成功，就把原值补录进
   * `management_key` 并清空 legacy 摘要；失败不改变任何数据。
   */
  findByManagementKey(managementKey: string): RoomRow | null {
    const direct =
      this.db
        .select()
        .from(rooms)
        .where(eq(rooms.managementKey, managementKey))
        .get() ?? null;
    if (direct) return direct;

    const legacy =
      this.db
        .select()
        .from(rooms)
        .where(
          and(
            isNull(rooms.managementKey),
            ne(rooms.managementKeyHash, ''),
            eq(rooms.managementKeyHash, hashSecret(managementKey)),
          ),
        )
        .get() ?? null;
    if (!legacy?.managementKeyHash) return null;
    if (!constantTimeEqualHex(legacy.managementKeyHash, hashSecret(managementKey))) {
      return null;
    }
    return this.adoptLegacyManagementKey(legacy, managementKey);
  }

  /**
   * 校验房间管理 Key，成功时返回（可能已补录原值的）房间行。
   *
   * 原值比较用常量时间；旧房间回退到摘要比较，成功后补录原值并清除摘要。
   * 验证失败返回 null，不修改任何字段，也不影响已有权限判断。
   */
  verifyManagementKey(room: RoomRow, managementKey: string): RoomRow | null {
    if (room.managementKey !== null) {
      return constantTimeEqualText(room.managementKey, managementKey) ? room : null;
    }
    if (!room.managementKeyHash) return null;
    if (!constantTimeEqualHex(room.managementKeyHash, hashSecret(managementKey))) {
      return null;
    }
    return this.adoptLegacyManagementKey(room, managementKey);
  }

  /** 旧行验证成功后补录 Key 原值并清空 legacy 摘要（仅迁移兼容用）。 */
  private adoptLegacyManagementKey(
    room: RoomRow,
    managementKey: string,
  ): RoomRow {
    return this.db.transaction((tx) => {
      tx.update(rooms)
        .set({ managementKey, managementKeyHash: '' })
        .where(eq(rooms.id, room.id))
        .run();
      const updated = tx.select().from(rooms).where(eq(rooms.id, room.id)).get();
      if (!updated) throw new Error('房间不存在');
      return updated;
    });
  }

  getByJoinCode(joinCode: string): RoomRow {
    const room = this.db
      .select()
      .from(rooms)
      .where(eq(rooms.joinCode, joinCode))
      .get();
    if (!room) throw notFound('room_not_found', '房间不存在。');
    return room;
  }

  getPublicInfo(joinCode: string): PublicRoomInfo {
    const room = this.getByJoinCode(joinCode);
    const active = this.getActiveSession(room.id);
    return {
      joinCode: room.joinCode,
      displayName: room.displayName,
      createdAt: toIsoRequired(room.createdAt),
      activeSession: active
        ? {
            id: active.id,
            sequence: active.sequence,
            phase: active.phase,
            questionCount: active.questionIdsJson.length,
          }
        : null,
    };
  }

  getAdminView(room: RoomRow): RoomAdminView {
    const active = this.getActiveSession(room.id);
    const latest = this.getLatestSession(room.id);
    const roomQuestions = this.db
      .select({ id: questions.id, status: questions.status })
      .from(questions)
      .where(eq(questions.ownerRoomId, room.id))
      .all();
    const byId = new Map(roomQuestions.map((question) => [question.id, question.status]));
    const ordered = new Set(room.questionIdsJson);
    const readyQuestionCount = roomQuestions.filter(
      (question) => question.status === 'ready' && ordered.has(question.id),
    ).length;
    return {
      joinCode: room.joinCode,
      displayName: room.displayName,
      settings: normalizeRoomSettings(room.settingsJson),
      questionIds: room.questionIdsJson,
      questionCount: room.questionIdsJson.length,
      readyQuestionCount,
      activeSessionId: active?.id ?? null,
      latestSessionId: latest?.id ?? null,
      createdAt: toIsoRequired(room.createdAt),
      updatedAt: toIsoRequired(room.updatedAt),
    };
  }

  getActiveSession(roomId: string): GameSessionRow | null {
    return (
      this.db
        .select()
        .from(gameSessions)
        .where(
          and(eq(gameSessions.roomId, roomId), ne(gameSessions.phase, 'finished')),
        )
        .orderBy(desc(gameSessions.sequence))
        .get() ?? null
    );
  }

  getLatestSession(roomId: string): GameSessionRow | null {
    return (
      this.db
        .select()
        .from(gameSessions)
        .where(eq(gameSessions.roomId, roomId))
        .orderBy(desc(gameSessions.sequence))
        .get() ?? null
    );
  }

  getRunningSession(roomId: string): GameSessionRow | null {
    return (
      this.db
        .select()
        .from(gameSessions)
        .where(
          and(
            eq(gameSessions.roomId, roomId),
            inArray(gameSessions.phase, [...RUNNING_PHASES]),
          ),
        )
        .orderBy(desc(gameSessions.sequence))
        .get() ?? null
    );
  }

  assertRoomEditable(roomId: string): void {
    const running = this.getRunningSession(roomId);
    if (running) {
      throw conflict(
        'room_locked',
        '进行中的赛次已锁定房间设置、题目顺序与所用题目内容。请先结束本赛次。',
        { sessionId: running.id, phase: running.phase },
      );
    }
  }

  mergeSettings(
    base: RoomSettings,
    patch: UpdateRoomSettingsRequest,
  ): RoomSettings {
    if (!hasSettingsFields(patch)) {
      throw badRequest('至少需要提供一项房间设置字段。');
    }
    const normalized = normalizeRoomSettings(base);
    let enableCitySearch =
      patch.enableCitySearch ?? normalized.enableCitySearch;
    let enablePreciseSearch =
      patch.enablePreciseSearch ?? normalized.enablePreciseSearch;
    if (patch.enablePreciseSearch === true) {
      // 精确搜索必定包含城市搜索；与显式 city=false 同时出现时以精确搜索为准。
      enableCitySearch = true;
      enablePreciseSearch = true;
    } else if (patch.enableCitySearch === false) {
      // 关闭城市搜索时，若没有显式请求精确搜索，则精确搜索一并关闭。
      enableCitySearch = false;
      enablePreciseSearch = false;
    } else if (enablePreciseSearch) {
      enableCitySearch = true;
    }
    const merged: RoomSettings = {
      scoreDecayMeters: patch.scoreDecayMeters ?? normalized.scoreDecayMeters,
      answerDurationSeconds:
        patch.answerDurationSeconds ?? normalized.answerDurationSeconds,
      enableCitySearch,
      enablePreciseSearch,
    };
    validateSettings(merged);
    return merged;
  }

  createRoom(patch: UpdateRoomSettingsRequest = {}): {
    room: RoomRow;
    managementKey: string;
  } {
    const settings = hasSettingsFields(patch)
      ? this.mergeSettings(DEFAULT_ROOM_SETTINGS, patch)
      : { ...DEFAULT_ROOM_SETTINGS };
    const displayName = normalizeRoomDisplayName(patch.displayName ?? '');
    const managementKey = newManagementKey();
    const now = this.clock.now();
    const room = this.db.transaction((tx) => {
      const joinCode = this.generateUniqueJoinCode(tx);
      const id = newEntityId();
      tx.insert(rooms)
        .values({
          id,
          joinCode,
          displayName,
          managementKey,
          managementKeyHash: '',
          settingsJson: settings,
          questionIdsJson: [],
          createdAt: now,
          updatedAt: now,
        })
        .run();
      const created = tx.select().from(rooms).where(eq(rooms.id, id)).get();
      if (!created) throw new Error('房间创建失败');
      return created;
    });
    return { room, managementKey };
  }

  updateSettings(
    room: RoomRow,
    patch: UpdateRoomSettingsRequest,
  ): RoomRow {
    this.assertRoomEditable(room.id);
    const settingsPatch = hasSettingsFields(patch);
    if (!settingsPatch && patch.displayName === undefined) {
      throw badRequest('至少需要提供一项房间设置字段或展示名称。');
    }
    const settings = settingsPatch
      ? this.mergeSettings(normalizeRoomSettings(room.settingsJson), patch)
      : null;
    const displayName =
      patch.displayName === undefined
        ? room.displayName
        : normalizeRoomDisplayName(patch.displayName);
    return this.db.transaction((tx) => {
      tx.update(rooms)
        .set({
          displayName,
          ...(settings ? { settingsJson: settings } : {}),
          updatedAt: this.clock.now(),
        })
        .where(eq(rooms.id, room.id))
        .run();
      const updated = tx.select().from(rooms).where(eq(rooms.id, room.id)).get();
      if (!updated) throw new Error('房间不存在');
      return updated;
    });
  }

  setQuestionOrder(room: RoomRow, questionIds: string[]): RoomRow {
    this.assertRoomEditable(room.id);
    if (new Set(questionIds).size !== questionIds.length) {
      throw badRequest('题目顺序中不能出现重复题目。');
    }
    if (questionIds.length > 0) {
      const owned = this.db
        .select({ id: questions.id })
        .from(questions)
        .where(
          and(
            eq(questions.ownerRoomId, room.id),
            inArray(questions.id, questionIds),
          ),
        )
        .all();
      const ownedIds = new Set(owned.map((row) => row.id));
      const foreign = questionIds.filter((id) => !ownedIds.has(id));
      if (foreign.length > 0) {
        throw badRequest('题目顺序包含不属于该房间的题目。', { questionIds: foreign });
      }
    }
    return this.db.transaction((tx) => {
      tx.update(rooms)
        .set({ questionIdsJson: questionIds, updatedAt: this.clock.now() })
        .where(eq(rooms.id, room.id))
        .run();
      const updated = tx.select().from(rooms).where(eq(rooms.id, room.id)).get();
      if (!updated) throw new Error('房间不存在');
      return updated;
    });
  }

  copyRoom(source: RoomRow): { room: RoomRow; managementKey: string } {
    const sourceQuestions = this.db
      .select()
      .from(questions)
      .where(eq(questions.ownerRoomId, source.id))
      .orderBy(questions.createdAt)
      .all();
    const managementKey = newManagementKey();
    const now = this.clock.now();
    const newRoom = this.db.transaction((tx) => {
      const joinCode = this.generateUniqueJoinCode(tx);
      const roomId = newEntityId();
      tx.insert(rooms)
        .values({
          id: roomId,
          joinCode,
          displayName: source.displayName,
          managementKey,
          managementKeyHash: '',
          settingsJson: normalizeRoomSettings(source.settingsJson),
          questionIdsJson: [],
          createdAt: now,
          updatedAt: now,
        })
        .run();
      const idMap = new Map<string, string>();
      for (const question of sourceQuestions) {
        const newQuestionId = newEntityId();
        idMap.set(question.id, newQuestionId);
        tx.insert(questions)
          .values({
            id: newQuestionId,
            ownerRoomId: roomId,
            imageId: question.imageId,
            status: question.status,
            locationName: question.locationName,
            description: question.description,
            answerLat: question.answerLat,
            answerLng: question.answerLng,
            notes: question.notes,
            tagsJson: [...question.tagsJson],
            createdByPlayerId: null,
            createdAt: now,
            updatedAt: now,
          })
          .run();
      }
      const copiedOrder = source.questionIdsJson
        .map((id) => idMap.get(id))
        .filter((id): id is string => id !== undefined);
      tx.update(rooms)
        .set({ questionIdsJson: copiedOrder })
        .where(eq(rooms.id, roomId))
        .run();
      const created = tx.select().from(rooms).where(eq(rooms.id, roomId)).get();
      if (!created) throw new Error('房间复制失败');
      return created;
    });
    return { room: newRoom, managementKey };
  }

  private generateUniqueJoinCode(tx: Transaction): string {
    for (let attempt = 0; attempt < 100; attempt += 1) {
      const code = newJoinCode();
      const existing = tx
        .select({ id: rooms.id })
        .from(rooms)
        .where(eq(rooms.joinCode, code))
        .get();
      if (!existing) return code;
    }
    throw new Error('无法生成唯一房间号，请重试');
  }
}

/**
 * 房间设置包含评分参数 D、作答时长、城市搜索与精确搜索开关。旧数据库的 settings JSON
 * 可能带有 questionCount 等已废弃字段或缺少搜索开关：读取时丢弃未知字段、
 * 缺失 D 使用默认值，缺失开关规范化为 false；精确搜索开启时城市搜索必定开启。
 */
export function normalizeRoomSettings(raw: unknown): RoomSettings {
  const source = (raw ?? {}) as Partial<Record<string, unknown>>;
  const duration = source.answerDurationSeconds;
  const decay = source.scoreDecayMeters;
  // 只有显式 true 才开启；缺失、旧数据或非法类型一律按 false 处理。
  const enablePreciseSearch = source.enablePreciseSearch === true;
  return {
    scoreDecayMeters: typeof decay === 'number' && Number.isInteger(decay) && decay >= 1 && decay <= MAX_SCORE_DECAY_METERS ? decay : DEFAULT_SCORE_DECAY_METERS,
    answerDurationSeconds:
      typeof duration === 'number' &&
      Number.isInteger(duration) &&
      duration >= MIN_ANSWER_DURATION_SECONDS &&
      duration <= MAX_ANSWER_DURATION_SECONDS
        ? duration
        : DEFAULT_ANSWER_DURATION_SECONDS,
    enableCitySearch:
      source.enableCitySearch === true || enablePreciseSearch,
    enablePreciseSearch,
  };
}

function hasSettingsFields(patch: UpdateRoomSettingsRequest): boolean {
  return (
    patch.scoreDecayMeters !== undefined ||
    patch.answerDurationSeconds !== undefined ||
    patch.enableCitySearch !== undefined ||
    patch.enablePreciseSearch !== undefined
  );
}

/** 展示名称按 Unicode 码点计数，首尾空白由服务端统一去除。 */
export function normalizeRoomDisplayName(raw: unknown): string {
  if (typeof raw !== 'string') {
    throw badRequest('房间展示名称必须是字符串。');
  }
  const trimmed = raw.trim();
  if (Array.from(trimmed).length > MAX_ROOM_DISPLAY_NAME_LENGTH) {
    throw badRequest(
      `房间展示名称最多 ${MAX_ROOM_DISPLAY_NAME_LENGTH} 个字符。`,
    );
  }
  return trimmed;
}

export function validateSettings(settings: RoomSettings): void {
  if (!Number.isInteger(settings.scoreDecayMeters) || settings.scoreDecayMeters < 1 || settings.scoreDecayMeters > MAX_SCORE_DECAY_METERS) {
    throw badRequest(`评分参数 D 必须是 1–${MAX_SCORE_DECAY_METERS} 米之间的整数。`);
  }
  if (
    !Number.isInteger(settings.answerDurationSeconds) ||
    settings.answerDurationSeconds < MIN_ANSWER_DURATION_SECONDS ||
    settings.answerDurationSeconds > MAX_ANSWER_DURATION_SECONDS
  ) {
    throw badRequest(
      `作答时长必须是 ${MIN_ANSWER_DURATION_SECONDS}–${MAX_ANSWER_DURATION_SECONDS} 秒之间的整数。`,
    );
  }
  if (typeof settings.enableCitySearch !== 'boolean') {
    throw badRequest('城市搜索开关必须是布尔值。');
  }
  if (typeof settings.enablePreciseSearch !== 'boolean') {
    throw badRequest('精确搜索开关必须是布尔值。');
  }
  if (settings.enablePreciseSearch && !settings.enableCitySearch) {
    throw badRequest('精确搜索开启时必须同时开启城市搜索。');
  }
}
