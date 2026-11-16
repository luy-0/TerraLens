import { and, desc, eq, inArray, ne } from 'drizzle-orm';
import {
  DEFAULT_ANSWER_DURATION_SECONDS,
  DEFAULT_ROOM_SETTINGS,
  MAX_ANSWER_DURATION_SECONDS,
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
import { hashSecret, newEntityId, newJoinCode, newManagementKey } from '../lib/ids.js';
import { toIsoRequired } from '../lib/time.js';

const RUNNING_PHASES = ['answering', 'question_result'] as const;

export class RoomService {
  constructor(
    private readonly db: Db,
    private readonly clock: Clock,
    private readonly _config: AppConfig,
  ) {}

  /**
   * 按管理 Key 明文摘要查找所属房间。Key 只用于计算摘要，不写入数据库、响应或日志。
   */
  findByManagementKey(managementKey: string): RoomRow | null {
    return (
      this.db
        .select()
        .from(rooms)
        .where(eq(rooms.managementKeyHash, hashSecret(managementKey)))
        .get() ?? null
    );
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
    if (patch.answerDurationSeconds === undefined) {
      throw badRequest('至少需要提供作答时长设置字段。');
    }
    const merged: RoomSettings = {
      answerDurationSeconds:
        patch.answerDurationSeconds ?? normalizeRoomSettings(base).answerDurationSeconds,
    };
    validateSettings(merged);
    return merged;
  }

  createRoom(patch: UpdateRoomSettingsRequest = {}): {
    room: RoomRow;
    managementKey: string;
  } {
    const hasPatch = patch.answerDurationSeconds !== undefined;
    const settings = hasPatch
      ? this.mergeSettings(DEFAULT_ROOM_SETTINGS, patch)
      : { ...DEFAULT_ROOM_SETTINGS };
    const managementKey = newManagementKey();
    const managementKeyHash = hashSecret(managementKey);
    const now = this.clock.now();
    const room = this.db.transaction((tx) => {
      const joinCode = this.generateUniqueJoinCode(tx);
      const id = newEntityId();
      tx.insert(rooms)
        .values({
          id,
          joinCode,
          managementKeyHash,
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
    const settings = this.mergeSettings(normalizeRoomSettings(room.settingsJson), patch);
    return this.db.transaction((tx) => {
      tx.update(rooms)
        .set({ settingsJson: settings, updatedAt: this.clock.now() })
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
    const managementKeyHash = hashSecret(managementKey);
    const now = this.clock.now();
    const newRoom = this.db.transaction((tx) => {
      const joinCode = this.generateUniqueJoinCode(tx);
      const roomId = newEntityId();
      tx.insert(rooms)
        .values({
          id: roomId,
          joinCode,
          managementKeyHash,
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
 * 房间设置只保留作答时长。旧数据库的 settings JSON 可能带有 questionCount
 * 等已废弃字段：读取时丢弃它们，保证响应符合当前契约且历史数据可用。
 */
export function normalizeRoomSettings(raw: unknown): RoomSettings {
  const source = (raw ?? {}) as Partial<Record<string, unknown>>;
  const duration = source.answerDurationSeconds;
  return {
    answerDurationSeconds:
      typeof duration === 'number' &&
      Number.isInteger(duration) &&
      duration >= MIN_ANSWER_DURATION_SECONDS &&
      duration <= MAX_ANSWER_DURATION_SECONDS
        ? duration
        : DEFAULT_ANSWER_DURATION_SECONDS,
  };
}

export function validateSettings(settings: RoomSettings): void {
  if (
    !Number.isInteger(settings.answerDurationSeconds) ||
    settings.answerDurationSeconds < MIN_ANSWER_DURATION_SECONDS ||
    settings.answerDurationSeconds > MAX_ANSWER_DURATION_SECONDS
  ) {
    throw badRequest(
      `作答时长必须是 ${MIN_ANSWER_DURATION_SECONDS}–${MAX_ANSWER_DURATION_SECONDS} 秒之间的整数。`,
    );
  }
}
