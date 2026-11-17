import { and, desc, eq, inArray, lte, max } from 'drizzle-orm';
import {
  HISTORY_CONTENT_NOTICE,
  QUESTION_REVEAL_DELAY_MS,
  SCORING_VERSION,
  type AnswerResult,
  type HistoryDetailResponse,
  type HistoryQuestionEntry,
  type HistorySessionSummary,
  type OwnSubmission,
  type PlayerSummary,
  type QuestionResultResponse,
  type RankingEntry,
  type RankingsResponse,
  type RoomHistoryResponse,
  type RoomStateEvent,
  type SessionAdminView,
  type SessionPlayerView,
  type SessionQuestionPublic,
  type SubmitAnswerRequest,
  type SubmitAnswerResponse,
} from '@terralens/contracts';
import type { AppConfig } from '../config.js';
import type { Clock } from '../lib/clock.js';
import type { Db, Transaction } from '../db/client.js';
import {
  gameSessions,
  idempotencyKeys,
  players,
  questions,
  rooms,
  submissions,
  type GameSessionRow,
  type PlayerRow,
  type QuestionRow,
  type RoomRow,
  type SubmissionRow,
} from '../db/schema.js';
import { ApiError, badRequest, conflict, forbidden, notFound } from '../lib/errors.js';
import { evaluateAnswer } from '../lib/geo.js';
import { newEntityId } from '../lib/ids.js';
import { toIso, toIsoRequired } from '../lib/time.js';
import type { RealtimeHub } from './realtime.js';
import { imageUrl } from './image.service.js';
import { normalizeRoomSettings, type RoomService } from './room.service.js';

export type SessionViewer =
  | { kind: 'admin' }
  | { kind: 'player'; player: PlayerRow };

type PhaseAction = 'start' | 'end-question' | 'next-question' | 'finish';

const REVEALED = new Set(['question_result', 'finished']);

export class SessionService {
  constructor(
    private readonly db: Db,
    private readonly clock: Clock,
    private readonly config: AppConfig,
    private readonly roomService: RoomService,
    private readonly hub: RealtimeHub,
  ) {}

  // ---------------------------------------------------------------- creation

  createSession(room: RoomRow): SessionAdminView {
    this.settleExpiredForRoom(room);
    const active = this.roomService.getActiveSession(room.id);
    if (active) {
      throw conflict('session_already_running', '该房间已有未结束的赛次。', {
        sessionId: active.id,
        phase: active.phase,
      });
    }
    const now = this.clock.now();
    const latestSeq = this.db
      .select({ value: max(gameSessions.sequence) })
      .from(gameSessions)
      .where(eq(gameSessions.roomId, room.id))
      .get();
    const sequence = (latestSeq?.value ?? 0) + 1;
    const id = newEntityId();
    this.db
      .insert(gameSessions)
      .values({
        id,
        roomId: room.id,
        sequence,
        phase: 'waiting',
        questionIdsJson: [...room.questionIdsJson],
        settingsJson: normalizeRoomSettings(room.settingsJson),
        scoringVersion: SCORING_VERSION,
        playerIdsJson: [],
        currentIndex: -1,
        lastSettledIndex: -1,
        phaseVersion: 0,
        questionStartedAt: null,
        deadlineAt: null,
        startedAt: null,
        endedAt: null,
        createdAt: now,
        updatedAt: now,
      })
      .run();
    this.publishRoomState(room);
    return this.toAdminView(room, this.getSessionOrThrow(room.id, id));
  }

  /**
   * 等待阶段的房间设置 / 选题调整同步到当前等待赛次。进行中的赛次不会调用。
   */
  syncWaitingSession(room: RoomRow): boolean {
    const active = this.roomService.getActiveSession(room.id);
    if (!active || active.phase !== 'waiting') return false;
    const roomSettings = normalizeRoomSettings(room.settingsJson);
    const sameSettings =
      JSON.stringify(normalizeRoomSettings(active.settingsJson)) ===
      JSON.stringify(roomSettings);
    const sameOrder =
      active.questionIdsJson.join('\u0000') === room.questionIdsJson.join('\u0000');
    if (sameSettings && sameOrder) return false;
    this.db
      .update(gameSessions)
      .set({
        settingsJson: roomSettings,
        questionIdsJson: [...room.questionIdsJson],
        phaseVersion: active.phaseVersion + 1,
        updatedAt: this.clock.now(),
      })
      .where(eq(gameSessions.id, active.id))
      .run();
    this.publishRoomState(room);
    return true;
  }

  // -------------------------------------------------------------------- join

  join(room: RoomRow, player: PlayerRow): SessionPlayerView {
    this.settleExpiredForRoom(room);
    const active = this.roomService.getActiveSession(room.id);
    if (!active) {
      const latest = this.roomService.getLatestSession(room.id);
      if (latest?.phase === 'finished') {
        throw conflict('join_closed', '本赛次已结束，请等待房主创建新的赛次。');
      }
      throw conflict('no_active_session', '房间当前没有可加入的赛次。');
    }
    if (!active.playerIdsJson.includes(player.id)) {
      this.db
        .update(gameSessions)
        .set({
          playerIdsJson: [...active.playerIdsJson, player.id],
          updatedAt: this.clock.now(),
        })
        .where(eq(gameSessions.id, active.id))
        .run();
      this.publishRoomState(room);
    }
    const fresh = this.getSessionOrThrow(room.id, active.id);
    return this.toPlayerView(room, fresh, player);
  }

  // -------------------------------------------------------------- submission

  submit(
    room: RoomRow,
    player: PlayerRow,
    body: SubmitAnswerRequest,
  ): SubmitAnswerResponse {
    this.settleExpiredForRoom(room);
    const active = this.roomService.getActiveSession(room.id);
    if (!active) {
      throw conflict('no_active_session', '房间当前没有进行中的赛次。');
    }
    if (!active.playerIdsJson.includes(player.id)) {
      throw forbidden('not_joined', '请先加入当前赛次。');
    }
    if (active.phase !== 'answering') {
      throw conflict('submission_closed', '本题已结束，不能继续提交或修改答案。');
    }
    const now = this.clock.now();
    this.assertRevealed(active, now);
    if (active.deadlineAt !== null && now >= active.deadlineAt) {
      this.settleIfExpired(active.id, room);
      throw conflict('submission_closed', '本题已到截止时间，不能继续提交或修改答案。');
    }
    const questionId = active.questionIdsJson[active.currentIndex];
    if (!questionId || questionId !== body.questionId) {
      throw conflict('question_mismatch', '提交的题目不是当前题目。', {
        currentQuestionId: questionId ?? null,
      });
    }
    const question = this.db
      .select()
      .from(questions)
      .where(eq(questions.id, questionId))
      .get();
    if (!question || question.answerLat === null || question.answerLng === null) {
      throw conflict('phase_conflict', '当前题目缺少标准答案，无法评分。');
    }
    const evaluation = evaluateAnswer(
      { lat: question.answerLat, lng: question.answerLng },
      { lat: body.lat, lng: body.lng },
      normalizeRoomSettings(active.settingsJson).scoreDecayMeters,
    );

    let existing: SubmissionRow | undefined;
    try {
      existing = this.db.transaction((tx) => {
        const session = tx
          .select()
          .from(gameSessions)
          .where(eq(gameSessions.id, active.id))
          .get();
        if (!session || session.phase !== 'answering') {
          throw conflict('submission_closed', '本题已结束，不能继续提交或修改答案。');
        }
        this.assertRevealed(session, this.clock.now());
        if (session.deadlineAt !== null && this.clock.now() >= session.deadlineAt) {
          throw conflict('submission_closed', '本题已到截止时间，不能继续提交或修改答案。');
        }
        const currentId = session.questionIdsJson[session.currentIndex];
        if (currentId !== body.questionId) {
          throw conflict('question_mismatch', '提交的题目不是当前题目。');
        }
        const previous = tx
          .select()
          .from(submissions)
          .where(
            and(
              eq(submissions.gameSessionId, session.id),
              eq(submissions.questionId, body.questionId),
              eq(submissions.playerId, player.id),
            ),
          )
          .get();
        const updatedAt = this.clock.now();
        if (previous) {
          tx.update(submissions)
            .set({
              lat: body.lat,
              lng: body.lng,
              distanceKm: evaluation.distanceKm,
              score: evaluation.score,
              revision: previous.revision + 1,
              updatedAt,
            })
            .where(
              and(
                eq(submissions.gameSessionId, session.id),
                eq(submissions.questionId, body.questionId),
                eq(submissions.playerId, player.id),
              ),
            )
            .run();
        } else {
          tx.insert(submissions)
            .values({
              gameSessionId: session.id,
              questionId: body.questionId,
              playerId: player.id,
              lat: body.lat,
              lng: body.lng,
              distanceKm: evaluation.distanceKm,
              score: evaluation.score,
              revision: 1,
              submittedAt: updatedAt,
              updatedAt,
            })
            .run();
        }
        tx.update(gameSessions)
          .set({ updatedAt })
          .where(eq(gameSessions.id, session.id))
          .run();
        return tx
          .select()
          .from(submissions)
          .where(
            and(
              eq(submissions.gameSessionId, session.id),
              eq(submissions.questionId, body.questionId),
              eq(submissions.playerId, player.id),
            ),
          )
          .get();
      });
    } catch (error) {
      // 若提交与截止时间竞争失败，确保本题进入结果阶段。
      if (error instanceof ApiError && error.code === 'submission_closed') {
        this.settleIfExpired(active.id, room);
      }
      throw error;
    }
    if (!existing) throw new Error('作答保存失败');
    this.publishRoomState(room);
    const fresh = this.getSessionOrThrow(room.id, active.id);
    return {
      session: this.toPlayerView(room, fresh, player),
      submission: this.toOwnSubmission(existing) as OwnSubmission,
    };
  }

  // ---------------------------------------------------------- phase actions

  start(
    room: RoomRow,
    sessionId: string,
    expectedPhaseVersion: number,
    idempotencyKey: string | null,
  ): SessionAdminView {
    this.settleExpiredForRoom(room);
    if (this.replayed(idempotencyKey, room, sessionId, 'start')) {
      return this.toAdminView(room, this.getSessionOrThrow(room.id, sessionId));
    }
    const now = this.clock.now();
    this.db.transaction((tx) => {
      const session = this.getSessionForUpdate(tx, room.id, sessionId);
      this.assertPhaseAndVersion(session, 'waiting', expectedPhaseVersion);
      const freshRoom = tx.select().from(rooms).where(eq(rooms.id, room.id)).get();
      if (!freshRoom) throw notFound('room_not_found', '房间不存在。');
      const questionIds = [...freshRoom.questionIdsJson];
      const settings = normalizeRoomSettings(freshRoom.settingsJson);
      if (questionIds.length === 0) {
        throw conflict('no_questions', '房间没有选题，无法开始赛次。');
      }
      if (new Set(questionIds).size !== questionIds.length) {
        throw conflict('question_count_mismatch', '选题列表包含重复题目，无法开始。');
      }
      const rows = tx
        .select()
        .from(questions)
        .where(
          and(
            eq(questions.ownerRoomId, room.id),
            inArray(questions.id, questionIds),
          ),
        )
        .all();
      const rowById = new Map(rows.map((row) => [row.id, row]));
      const notReady: Array<{
        questionId: string;
        status: string | null;
        missing: string[];
      }> = [];
      for (const id of questionIds) {
        const row = rowById.get(id);
        if (!row) {
          notReady.push({ questionId: id, status: null, missing: ['record'] });
          continue;
        }
        const missing: string[] = [];
        if (row.status !== 'ready') missing.push('status');
        if (!row.imageId) missing.push('image');
        if (!row.locationName || row.locationName.trim().length === 0) {
          missing.push('locationName');
        }
        if (row.answerLat === null || row.answerLng === null) missing.push('answer');
        if (missing.length > 0) {
          notReady.push({ questionId: id, status: row.status, missing });
        }
      }
      if (notReady.length > 0) {
        throw conflict('questions_not_ready', '存在未就绪的题目，无法开始赛次。', {
          questions: notReady,
        });
      }
      tx.update(gameSessions)
        .set({
          phase: 'answering',
          questionIdsJson: questionIds,
          settingsJson: settings,
          currentIndex: 0,
          lastSettledIndex: -1,
          phaseVersion: session.phaseVersion + 1,
          questionStartedAt: now + QUESTION_REVEAL_DELAY_MS,
          deadlineAt:
            now +
            QUESTION_REVEAL_DELAY_MS +
            settings.answerDurationSeconds * 1000,
          startedAt: now,
          endedAt: null,
          updatedAt: now,
        })
        .where(eq(gameSessions.id, session.id))
        .run();
      this.recordIdempotency(tx, idempotencyKey, session.id, 'start', now);
    });
    this.publishRoomState(room);
    return this.toAdminView(room, this.getSessionOrThrow(room.id, sessionId));
  }

  endQuestion(
    room: RoomRow,
    sessionId: string,
    expectedPhaseVersion: number,
    idempotencyKey: string | null,
  ): SessionAdminView {
    this.settleExpiredForRoom(room);
    if (this.replayed(idempotencyKey, room, sessionId, 'end-question')) {
      return this.toAdminView(room, this.getSessionOrThrow(room.id, sessionId));
    }
    const now = this.clock.now();
    this.db.transaction((tx) => {
      const session = this.getSessionForUpdate(tx, room.id, sessionId);
      this.assertPhaseAndVersion(session, 'answering', expectedPhaseVersion);
      // 准备期（揭题前）不允许手动结束：否则玩家会在同一题上看到
      // “准备中 → 直接结果”的跳变，且与统一揭题时刻冲突。
      this.assertRevealed(session, now, '本题尚未揭题，不能提前结束。');
      tx.update(gameSessions)
        .set({
          phase: 'question_result',
          lastSettledIndex: session.currentIndex,
          deadlineAt: null,
          phaseVersion: session.phaseVersion + 1,
          updatedAt: now,
        })
        .where(eq(gameSessions.id, session.id))
        .run();
      this.recordIdempotency(tx, idempotencyKey, session.id, 'end-question', now);
    });
    this.publishRoomState(room);
    return this.toAdminView(room, this.getSessionOrThrow(room.id, sessionId));
  }

  nextQuestion(
    room: RoomRow,
    sessionId: string,
    expectedPhaseVersion: number,
    idempotencyKey: string | null,
  ): SessionAdminView {
    this.settleExpiredForRoom(room);
    if (this.replayed(idempotencyKey, room, sessionId, 'next-question')) {
      return this.toAdminView(room, this.getSessionOrThrow(room.id, sessionId));
    }
    const now = this.clock.now();
    this.db.transaction((tx) => {
      const session = this.getSessionForUpdate(tx, room.id, sessionId);
      this.assertPhaseAndVersion(session, 'question_result', expectedPhaseVersion);
      if (session.currentIndex + 1 >= session.questionIdsJson.length) {
        throw conflict('last_question_use_finish', '已是最后一题，请查看总成绩结束赛次。');
      }
      const nextIndex = session.currentIndex + 1;
      tx.update(gameSessions)
        .set({
          phase: 'answering',
          currentIndex: nextIndex,
          phaseVersion: session.phaseVersion + 1,
          questionStartedAt: now + QUESTION_REVEAL_DELAY_MS,
          deadlineAt:
            now +
            QUESTION_REVEAL_DELAY_MS +
            normalizeRoomSettings(session.settingsJson).answerDurationSeconds * 1000,
          updatedAt: now,
        })
        .where(eq(gameSessions.id, session.id))
        .run();
      this.recordIdempotency(tx, idempotencyKey, session.id, 'next-question', now);
    });
    this.publishRoomState(room);
    return this.toAdminView(room, this.getSessionOrThrow(room.id, sessionId));
  }

  finish(
    room: RoomRow,
    sessionId: string,
    expectedPhaseVersion: number,
    idempotencyKey: string | null,
  ): SessionAdminView {
    this.settleExpiredForRoom(room);
    if (this.replayed(idempotencyKey, room, sessionId, 'finish')) {
      return this.toAdminView(room, this.getSessionOrThrow(room.id, sessionId));
    }
    const now = this.clock.now();
    this.db.transaction((tx) => {
      const session = this.getSessionForUpdate(tx, room.id, sessionId);
      this.assertPhaseAndVersion(session, 'question_result', expectedPhaseVersion);
      if (session.currentIndex !== session.questionIdsJson.length - 1) {
        throw conflict('phase_conflict', '只有最后一题的结果阶段才能结束赛次。');
      }
      tx.update(gameSessions)
        .set({
          phase: 'finished',
          phaseVersion: session.phaseVersion + 1,
          deadlineAt: null,
          endedAt: now,
          updatedAt: now,
        })
        .where(eq(gameSessions.id, session.id))
        .run();
      this.recordIdempotency(tx, idempotencyKey, session.id, 'finish', now);
    });
    this.publishRoomState(room);
    return this.toAdminView(room, this.getSessionOrThrow(room.id, sessionId));
  }

  // ------------------------------------------------------------- read views

  getLatestAdminView(room: RoomRow): SessionAdminView {
    this.settleExpiredForRoom(room);
    const session = this.roomService.getLatestSession(room.id);
    if (!session) throw notFound('session_not_found', '房间还没有创建赛次。');
    return this.toAdminView(room, session);
  }

  getLatestPlayerView(room: RoomRow, player: PlayerRow): SessionPlayerView {
    this.settleExpiredForRoom(room);
    const session = this.roomService.getLatestSession(room.id);
    if (!session) throw notFound('session_not_found', '房间还没有创建赛次。');
    if (!session.playerIdsJson.includes(player.id)) {
      throw forbidden('not_joined', '请先加入当前赛次。');
    }
    return this.toPlayerView(room, session, player);
  }

  getResults(room: RoomRow, viewer: SessionViewer): QuestionResultResponse {
    this.settleExpiredForRoom(room);
    const session = this.roomService.getLatestSession(room.id);
    if (!session) throw notFound('session_not_found', '房间还没有创建赛次。');
    this.assertViewerCanRead(viewer, session);
    if (!REVEALED.has(session.phase)) {
      throw conflict(
        'results_not_available',
        '本题尚未结束，结果只在本题结果或赛次结束阶段可读。',
      );
    }
    const questionId = session.questionIdsJson[session.currentIndex];
    if (!questionId) throw conflict('results_not_available', '没有可展示的题目结果。');
    const question = this.db
      .select()
      .from(questions)
      .where(eq(questions.id, questionId))
      .get();
    if (!question) throw notFound('question_not_found', '题目不存在。');
    const roster = this.rosterMap(session);
    const rows = this.db
      .select()
      .from(submissions)
      .where(
        and(
          eq(submissions.gameSessionId, session.id),
          eq(submissions.questionId, questionId),
        ),
      )
      .all();
    const result = this.buildQuestionResult(
      session,
      question,
      session.currentIndex,
      roster,
      rows,
    );
    return {
      sessionId: session.id,
      roomCode: room.joinCode,
      questionId,
      questionIndex: session.currentIndex,
      phase: session.phase,
      ...result,
      serverNow: toIsoRequired(this.clock.now()),
    };
  }

  getRankings(
    room: RoomRow,
    sessionId: string,
    viewer: SessionViewer,
  ): RankingsResponse {
    this.settleIfExpired(sessionId, room);
    const session = this.getSessionOrThrow(room.id, sessionId);
    this.assertViewerCanRead(viewer, session);
    if (session.phase !== 'finished') {
      throw conflict('session_not_finished', '赛次结束后才能查看总成绩与排名。', {
        phase: session.phase,
      });
    }
    const { entries } = this.computeRankings(session);
    return {
      sessionId: session.id,
      roomCode: room.joinCode,
      sequence: session.sequence,
      phase: session.phase,
      questionCount: session.questionIdsJson.length,
      totalPossibleScore: session.questionIdsJson.length * 100,
      scoringVersion: session.scoringVersion,
      finishedAt: toIso(session.endedAt),
      rankings: entries,
      serverNow: toIsoRequired(this.clock.now()),
    };
  }

  getHistory(room: RoomRow): RoomHistoryResponse {
    const sessions = this.db
      .select()
      .from(gameSessions)
      .where(
        and(eq(gameSessions.roomId, room.id), eq(gameSessions.phase, 'finished')),
      )
      .orderBy(desc(gameSessions.sequence))
      .all();
    return {
      joinCode: room.joinCode,
      contentNotice: HISTORY_CONTENT_NOTICE,
      sessions: sessions.map((session) => this.buildHistorySummary(session)),
    };
  }

  getHistoryDetail(room: RoomRow, sessionId: string): HistoryDetailResponse {
    const session = this.getSessionOrThrow(room.id, sessionId);
    if (session.phase !== 'finished') {
      throw conflict('session_not_finished', '只有已结束的赛次有历史详情。', {
        phase: session.phase,
      });
    }
    const { entries, roster, allSubmissions } = this.computeRankings(session);
    const submissionsByQuestion = new Map<string, SubmissionRow[]>();
    for (const row of allSubmissions) {
      const list = submissionsByQuestion.get(row.questionId) ?? [];
      list.push(row);
      submissionsByQuestion.set(row.questionId, list);
    }
    const questionRows = this.loadQuestionMap(session.questionIdsJson);
    const questionEntries: HistoryQuestionEntry[] = session.questionIdsJson.map(
      (questionId, index) => {
        const question = questionRows.get(questionId);
        if (!question) throw new Error(`历史题目 ${questionId} 不存在`);
        const rowSubmissions = submissionsByQuestion.get(questionId) ?? [];
        return {
          questionId,
          index,
          currentQuestion: this.questionResultQuestion(question, index),
          ...this.buildSubmissionLists(rowSubmissions, roster),
        };
      },
    );
    return {
      joinCode: room.joinCode,
      contentNotice: HISTORY_CONTENT_NOTICE,
      scoresFrozen: true,
      session: this.buildHistorySummary(session),
      rankings: entries,
      questions: questionEntries,
      serverNow: toIsoRequired(this.clock.now()),
    };
  }

  getRoomState(room: RoomRow): RoomStateEvent {
    this.settleExpiredForRoom(room);
    const session = this.roomService.getLatestSession(room.id);
    return {
      type: 'room-state',
      roomCode: room.joinCode,
      roomDisplayName: room.displayName,
      session: session ? this.buildRoomSessionSummary(session) : null,
    };
  }

  /** 房间级属性（如展示名称）变更时主动推送最新安全摘要。 */
  publishRoomStateFor(room: RoomRow): void {
    this.publishRoomState(room);
  }

  // ------------------------------------------------------------- host removal

  removePlayerFromActiveSession(room: RoomRow, playerId: string): boolean {
    const active = this.roomService.getActiveSession(room.id);
    if (!active || !active.playerIdsJson.includes(playerId)) return false;
    this.db.transaction((tx) => {
      tx.delete(submissions)
        .where(
          and(
            eq(submissions.gameSessionId, active.id),
            eq(submissions.playerId, playerId),
          ),
        )
        .run();
      tx.update(gameSessions)
        .set({
          playerIdsJson: active.playerIdsJson.filter((id) => id !== playerId),
          updatedAt: this.clock.now(),
        })
        .where(eq(gameSessions.id, active.id))
        .run();
    });
    this.publishRoomState(room);
    return true;
  }

  // -------------------------------------------------------------- deadline

  /** 启动 / 定时器调用：所有答题阶段超时的赛次只结算当前题，不连续跳题。 */
  settleExpiredSessions(): number {
    const now = this.clock.now();
    const candidates = this.db
      .select()
      .from(gameSessions)
      .where(
        and(
          eq(gameSessions.phase, 'answering'),
          lte(gameSessions.deadlineAt, now),
        ),
      )
      .all();
    let settled = 0;
    for (const session of candidates) {
      const room = this.db
        .select()
        .from(rooms)
        .where(eq(rooms.id, session.roomId))
        .get();
      if (!room) continue;
      if (this.settleIfExpired(session.id, room)) settled += 1;
    }
    return settled;
  }

  settleExpiredForRoom(room: RoomRow): number {
    const now = this.clock.now();
    const candidates = this.db
      .select()
      .from(gameSessions)
      .where(
        and(
          eq(gameSessions.roomId, room.id),
          eq(gameSessions.phase, 'answering'),
          lte(gameSessions.deadlineAt, now),
        ),
      )
      .all();
    let settled = 0;
    for (const session of candidates) {
      if (this.settleIfExpired(session.id, room)) settled += 1;
    }
    return settled;
  }

  private settleIfExpired(sessionId: string, knownRoom?: RoomRow): boolean {
    const now = this.clock.now();
    const changed = this.db.transaction((tx) => {
      const session = tx
        .select()
        .from(gameSessions)
        .where(eq(gameSessions.id, sessionId))
        .get();
      if (
        !session ||
        session.phase !== 'answering' ||
        session.deadlineAt === null ||
        now < session.deadlineAt
      ) {
        return null;
      }
      const result = tx
        .update(gameSessions)
        .set({
          phase: 'question_result',
          lastSettledIndex: session.currentIndex,
          deadlineAt: null,
          phaseVersion: session.phaseVersion + 1,
          updatedAt: now,
        })
        .where(
          and(
            eq(gameSessions.id, session.id),
            eq(gameSessions.phase, 'answering'),
            eq(gameSessions.phaseVersion, session.phaseVersion),
          ),
        )
        .run();
      return result.changes > 0 ? session : null;
    });
    if (!changed) return false;
    const room =
      knownRoom ??
      this.db.select().from(rooms).where(eq(rooms.id, changed.roomId)).get();
    if (room) this.publishRoomState(room);
    return true;
  }

  // ------------------------------------------------------------------ views

  private toAdminView(room: RoomRow, session: GameSessionRow): SessionAdminView {
    const roster = this.rosterSummaries(session);
    const currentQuestion = this.currentQuestionPublic(session);
    const isLast = this.isLastQuestion(session);
    return {
      ...this.baseView(room, session, roster, currentQuestion),
      role: 'admin',
      canStart: session.phase === 'waiting',
      canEndQuestion: session.phase === 'answering' && !this.isRevealPending(session),
      canNextQuestion: session.phase === 'question_result' && !isLast,
      canFinish: session.phase === 'question_result' && isLast,
    };
  }

  private toPlayerView(
    room: RoomRow,
    session: GameSessionRow,
    player: PlayerRow,
  ): SessionPlayerView {
    const roster = this.rosterSummaries(session);
    const currentQuestion = this.currentQuestionPublic(session);
    const currentId = this.currentQuestionId(session);
    const own = currentId
      ? this.db
          .select()
          .from(submissions)
          .where(
            and(
              eq(submissions.gameSessionId, session.id),
              eq(submissions.questionId, currentId),
              eq(submissions.playerId, player.id),
            ),
          )
          .get()
      : undefined;
    return {
      ...this.baseView(room, session, roster, currentQuestion),
      role: 'player',
      me: {
        playerId: player.id,
        nickname: player.nickname,
        hasSubmitted: Boolean(own),
        submittedAt: own ? toIsoRequired(own.updatedAt) : null,
        submission: this.toOwnSubmission(own),
      },
    };
  }

  private baseView(
    room: RoomRow,
    session: GameSessionRow,
    roster: PlayerSummary[],
    currentQuestion: SessionQuestionPublic | null,
  ) {
    const currentId = this.currentQuestionId(session);
    const submissionCount = currentId
      ? (this.db
          .select({ id: submissions.playerId })
          .from(submissions)
          .where(
            and(
              eq(submissions.gameSessionId, session.id),
              eq(submissions.questionId, currentId),
            ),
          )
          .all().length)
      : 0;
    return {
      id: session.id,
      roomCode: room.joinCode,
      roomDisplayName: room.displayName,
      sequence: session.sequence,
      phase: session.phase,
      phaseVersion: session.phaseVersion,
      questionCount: session.questionIdsJson.length,
      currentIndex: session.currentIndex,
      lastSettledIndex: session.lastSettledIndex,
      isLastQuestion: this.isLastQuestion(session),
      settings: normalizeRoomSettings(session.settingsJson),
      scoringVersion: session.scoringVersion,
      players: roster,
      playerCount: session.playerIdsJson.length,
      submissionCount,
      currentQuestion,
      questionStartedAt: toIso(session.questionStartedAt),
      deadlineAt: toIso(session.deadlineAt),
      startedAt: toIso(session.startedAt),
      endedAt: toIso(session.endedAt),
      serverNow: toIsoRequired(this.clock.now()),
    };
  }

  private currentQuestionPublic(
    session: GameSessionRow,
  ): SessionQuestionPublic | null {
    if (session.phase !== 'answering' && session.phase !== 'question_result') {
      return null;
    }
    const questionId = this.currentQuestionId(session);
    if (!questionId) return null;
    const question = this.db
      .select()
      .from(questions)
      .where(eq(questions.id, questionId))
      .get();
    if (!question) return null;
    const revealed = session.phase === 'question_result';
    return this.toPublicQuestion(question, session.currentIndex, revealed);
  }

  private toPublicQuestion(
    question: QuestionRow,
    index: number,
    revealed: boolean,
  ): SessionQuestionPublic {
    return {
      id: question.id,
      index,
      imageUrl: question.imageId ? imageUrl(question.imageId) : null,
      // 地点简介与地点名称同属答案内容：揭晓前一律输出空字符串，不能提前泄露。
      description: revealed ? question.description : '',
      locationName: revealed ? question.locationName : null,
      answer:
        revealed && question.answerLat !== null && question.answerLng !== null
          ? { lat: question.answerLat, lng: question.answerLng }
          : null,
      revealed,
    };
  }

  private isLastQuestion(session: GameSessionRow): boolean {
    return (
      session.currentIndex >= 0 &&
      session.currentIndex === session.questionIdsJson.length - 1
    );
  }

  private currentQuestionId(session: GameSessionRow): string | null {
    if (session.currentIndex < 0) return null;
    return session.questionIdsJson[session.currentIndex] ?? null;
  }

  // --------------------------------------------------------------- helpers

  private assertViewerCanRead(
    viewer: SessionViewer,
    session: GameSessionRow,
  ): void {
    if (viewer.kind === 'admin') return;
    if (!session.playerIdsJson.includes(viewer.player.id)) {
      throw forbidden('not_joined', '请先加入该赛次。');
    }
  }

  private assertPhaseAndVersion(
    session: GameSessionRow,
    phase: GameSessionRow['phase'],
    expectedPhaseVersion: number,
  ): void {
    if (session.phaseVersion !== expectedPhaseVersion) {
      throw conflict('stale_phase_version', '赛次状态已更新，请刷新后重试。', {
        currentPhaseVersion: session.phaseVersion,
        phase: session.phase,
      });
    }
    if (session.phase !== phase) {
      throw conflict('phase_conflict', '当前阶段不允许该操作。', {
        phase: session.phase,
        expectedPhase: phase,
      });
    }
  }

  /** 统一揭题时刻未到（准备期）？questionStartedAt 为空（非答题阶段）视为已揭题。 */
  private isRevealPending(session: GameSessionRow, now = this.clock.now()): boolean {
    return session.questionStartedAt !== null && now < session.questionStartedAt;
  }

  /**
   * 揭题前（准备期）服务端侧拒绝提交与手动结束。
   * 客户端倒计时只是呈现；是否揭题以服务端绝对时间为准。
   */
  private assertRevealed(
    session: GameSessionRow,
    now: number,
    message = '本题尚未揭题，请等待准备倒计时结束。',
  ): void {
    if (!this.isRevealPending(session, now)) return;
    throw conflict('question_not_started', message, {
      questionStartedAt: toIso(session.questionStartedAt),
      serverNow: toIsoRequired(now),
    });
  }

  private getSessionOrThrow(roomId: string, sessionId: string): GameSessionRow {
    const session = this.db
      .select()
      .from(gameSessions)
      .where(and(eq(gameSessions.id, sessionId), eq(gameSessions.roomId, roomId)))
      .get();
    if (!session) throw notFound('session_not_found', '赛次不存在。');
    return session;
  }

  private getSessionForUpdate(
    tx: Transaction,
    roomId: string,
    sessionId: string,
  ): GameSessionRow {
    const session = tx
      .select()
      .from(gameSessions)
      .where(and(eq(gameSessions.id, sessionId), eq(gameSessions.roomId, roomId)))
      .get();
    if (!session) throw notFound('session_not_found', '赛次不存在。');
    return session;
  }

  private replayed(
    key: string | null,
    room: RoomRow,
    sessionId: string,
    action: PhaseAction,
  ): boolean {
    if (!key) return false;
    const existing = this.db
      .select()
      .from(idempotencyKeys)
      .where(eq(idempotencyKeys.key, key))
      .get();
    if (!existing) return false;
    this.getSessionOrThrow(room.id, sessionId);
    if (existing.sessionId !== sessionId || existing.action !== action) {
      throw conflict('idempotency_key_reused', '该 Idempotency-Key 已用于其他操作。', {
        sessionId: existing.sessionId,
        action: existing.action,
      });
    }
    return true;
  }

  private recordIdempotency(
    tx: Transaction,
    key: string | null,
    sessionId: string,
    action: PhaseAction,
    now: number,
  ): void {
    if (!key) return;
    tx.insert(idempotencyKeys)
      .values({ key, sessionId, action, createdAt: now })
      .run();
  }

  private rosterIds(session: GameSessionRow): string[] {
    return session.playerIdsJson;
  }

  private rosterMap(session: GameSessionRow): Map<string, PlayerRow> {
    const ids = [...new Set(this.rosterIds(session))];
    if (ids.length === 0) return new Map();
    const rows = this.db
      .select()
      .from(players)
      .where(inArray(players.id, ids))
      .all();
    return new Map(rows.map((row) => [row.id, row]));
  }

  private rosterSummaries(session: GameSessionRow): PlayerSummary[] {
    const map = this.rosterMap(session);
    return session.playerIdsJson
      .map((id) => map.get(id))
      .filter((row): row is PlayerRow => row !== undefined)
      .map((row) => ({ id: row.id, nickname: row.nickname }));
  }

  private loadQuestionMap(ids: string[]): Map<string, QuestionRow> {
    if (ids.length === 0) return new Map();
    const rows = this.db
      .select()
      .from(questions)
      .where(inArray(questions.id, ids))
      .all();
    return new Map(rows.map((row) => [row.id, row]));
  }

  private buildQuestionResult(
    session: GameSessionRow,
    question: QuestionRow,
    index: number,
    roster: Map<string, PlayerRow>,
    rows: SubmissionRow[],
  ) {
    const result = this.buildSubmissionLists(rows, roster);
    return {
      question: this.questionResultQuestion(question, index),
      submissions: result.submissions,
      unansweredPlayers: result.unansweredPlayers,
      answeredCount: result.answeredCount,
      playerCount: session.playerIdsJson.length,
    };
  }

  private buildSubmissionLists(
    rows: SubmissionRow[],
    roster: Map<string, PlayerRow>,
  ): {
    submissions: AnswerResult[];
    unansweredPlayers: PlayerSummary[];
    answeredCount: number;
  } {
    const submissionPlayerIds = [...new Set(rows.map((row) => row.playerId))];
    const allPlayerIds = [...new Set([...roster.keys(), ...submissionPlayerIds])];
    const extraPlayers =
      allPlayerIds.filter((id) => !roster.has(id)).length > 0
        ? this.db
            .select()
            .from(players)
            .where(inArray(players.id, allPlayerIds))
            .all()
        : [];
    const playerMap = new Map<string, PlayerRow>([
      ...roster,
      ...extraPlayers.map((row) => [row.id, row] as const),
    ]);
    const submissions: AnswerResult[] = rows
      .map((row) => {
        const player = playerMap.get(row.playerId);
        return {
          playerId: row.playerId,
          nickname: player?.nickname ?? '未知玩家',
          answer: { lat: row.lat, lng: row.lng },
          distanceKm: row.distanceKm,
          score: row.score,
          submittedAt: toIsoRequired(row.submittedAt),
          updatedAt: toIsoRequired(row.updatedAt),
        };
      })
      .sort((a, b) => b.score - a.score || a.updatedAt.localeCompare(b.updatedAt));
    const submittedIds = new Set(submissions.map((row) => row.playerId));
    const unansweredPlayers = [...roster.values()]
      .filter((player) => !submittedIds.has(player.id))
      .map((player) => ({ id: player.id, nickname: player.nickname }));
    return {
      submissions,
      unansweredPlayers,
      answeredCount: submissions.length,
    };
  }

  private toOwnSubmission(row: SubmissionRow | undefined): OwnSubmission | null {
    if (!row) return null;
    return {
      questionId: row.questionId,
      lat: row.lat,
      lng: row.lng,
      revision: row.revision,
      submittedAt: toIsoRequired(row.submittedAt),
      updatedAt: toIsoRequired(row.updatedAt),
    };
  }

  private questionResultQuestion(question: QuestionRow, index: number) {
    return {
      id: question.id,
      index,
      imageUrl: question.imageId ? imageUrl(question.imageId) : null,
      description: question.description,
      locationName: question.locationName,
      answer:
        question.answerLat !== null && question.answerLng !== null
          ? { lat: question.answerLat, lng: question.answerLng }
          : null,
    };
  }

  private computeRankings(session: GameSessionRow): {
    entries: RankingEntry[];
    roster: Map<string, PlayerRow>;
    allSubmissions: SubmissionRow[];
  } {
    const roster = this.rosterMap(session);
    const allSubmissions = this.db
      .select()
      .from(submissions)
      .where(eq(submissions.gameSessionId, session.id))
      .all();
    const submissionPlayerIds = [...new Set(allSubmissions.map((row) => row.playerId))];
    const missing = submissionPlayerIds.filter((id) => !roster.has(id));
    if (missing.length > 0) {
      const rows = this.db
        .select()
        .from(players)
        .where(inArray(players.id, missing))
        .all();
      for (const row of rows) roster.set(row.id, row);
    }
    const totals = new Map<string, { score: number; answered: number }>();
    for (const playerId of session.playerIdsJson) {
      totals.set(playerId, { score: 0, answered: 0 });
    }
    for (const row of allSubmissions) {
      const current = totals.get(row.playerId) ?? { score: 0, answered: 0 };
      current.score += row.score;
      current.answered += 1;
      totals.set(row.playerId, current);
    }
    const order = new Map<string, number>();
    session.playerIdsJson.forEach((id, index) => order.set(id, index));
    const entries: Array<RankingEntry & { joinOrder: number }> = [...totals.entries()]
      .map(([playerId, total]) => {
        const player = roster.get(playerId);
        return {
          rank: 0,
          playerId,
          nickname: player?.nickname ?? '未知玩家',
          totalScore: total.score,
          answeredQuestionCount: total.answered,
          joinOrder: order.get(playerId) ?? Number.MAX_SAFE_INTEGER,
        };
      })
      .sort(
        (a, b) =>
          b.totalScore - a.totalScore ||
          a.joinOrder - b.joinOrder ||
          a.nickname.localeCompare(b.nickname),
      );
    let previousScore: number | null = null;
    let previousRank = 0;
    entries.forEach((entry, index) => {
      if (previousScore !== null && entry.totalScore === previousScore) {
        entry.rank = previousRank;
      } else {
        entry.rank = index + 1;
        previousRank = entry.rank;
        previousScore = entry.totalScore;
      }
    });
    return {
      entries: entries.map(({ joinOrder: _joinOrder, ...entry }) => entry),
      roster,
      allSubmissions,
    };
  }

  private buildHistorySummary(session: GameSessionRow): HistorySessionSummary {
    const { entries } = this.computeRankings(session);
    const answered = this.db
      .select({ playerId: submissions.playerId })
      .from(submissions)
      .where(eq(submissions.gameSessionId, session.id))
      .all();
    const topScore = entries.length > 0 ? entries[0]?.totalScore ?? 0 : null;
    const winners =
      topScore === null
        ? []
        : entries
            .filter((entry) => entry.totalScore === topScore)
            .map((entry) => ({ id: entry.playerId, nickname: entry.nickname }));
    return {
      sessionId: session.id,
      sequence: session.sequence,
      phase: session.phase,
      questionCount: session.questionIdsJson.length,
      playerCount: session.playerIdsJson.length,
      answeredPlayerCount: new Set(answered.map((row) => row.playerId)).size,
      topScore,
      winners,
      createdAt: toIsoRequired(session.createdAt),
      startedAt: toIso(session.startedAt),
      finishedAt: toIso(session.endedAt),
    };
  }

  private buildRoomSessionSummary(
    session: GameSessionRow,
  ): NonNullable<RoomStateEvent['session']> {
    const currentId = this.currentQuestionId(session);
    const submissionCount = currentId
      ? this.db
          .select({ playerId: submissions.playerId })
          .from(submissions)
          .where(
            and(
              eq(submissions.gameSessionId, session.id),
              eq(submissions.questionId, currentId),
            ),
          )
          .all().length
      : 0;
    return {
      sessionId: session.id,
      phase: session.phase,
      phaseVersion: session.phaseVersion,
      currentIndex: session.currentIndex,
      questionCount: session.questionIdsJson.length,
      playerCount: session.playerIdsJson.length,
      submissionCount,
      serverNow: toIsoRequired(this.clock.now()),
    };
  }

  private publishRoomState(room: RoomRow): void {
    const session = this.roomService.getLatestSession(room.id);
    this.hub.publishRoomState(room.id, {
      type: 'room-state',
      roomCode: room.joinCode,
      roomDisplayName: room.displayName,
      session: session ? this.buildRoomSessionSummary(session) : null,
    });
  }
}

export function normalizeIdempotencyKey(
  raw: string | string[] | undefined,
): string | null {
  if (raw === undefined) return null;
  const value = Array.isArray(raw) ? raw[0] : raw;
  if (!value) return null;
  const trimmed = value.trim();
  if (trimmed.length < 8 || trimmed.length > 200) {
    throw badRequest('Idempotency-Key 必须是 8–200 个字符的字符串。');
  }
  return trimmed;
}

