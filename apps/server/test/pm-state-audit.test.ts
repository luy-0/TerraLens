import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { and, eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type {
  ApiErrorCode,
  CreateQuestionRequest,
  OwnSubmission,
  QuestionAdmin,
  UpdateQuestionRequest,
} from '@terralens/contracts';
import { testConfig, type AppConfig } from '../src/config.js';
import { openDatabase, type DatabaseHandle } from '../src/db/client.js';
import { runMigrations } from '../src/db/migrate.js';
import {
  gameSessions,
  imageAssets,
  players,
  questions,
  submissions,
  type PlayerRow,
  type QuestionRow,
  type RoomRow,
  type SubmissionRow,
} from '../src/db/schema.js';
import { ApiError } from '../src/lib/errors.js';
import { createTestClock } from '../src/lib/clock.js';
import { newEntityId } from '../src/lib/ids.js';
import { QuestionService } from '../src/services/question.service.js';
import { RealtimeHub } from '../src/services/realtime.js';
import { RoomService } from '../src/services/room.service.js';
import { SessionService } from '../src/services/session.service.js';

const START = Date.UTC(2026, 10, 14, 8, 0, 0);

interface QuestionSpec {
  locationName: string;
  lat: number;
  lng: number;
  notes?: string;
  description?: string;
}

class Harness {
  readonly dir: string;
  readonly config: AppConfig;
  readonly clock: ReturnType<typeof createTestClock>;
  readonly hub = new RealtimeHub();
  readonly events: Array<{ name: string; payload: unknown }> = [];
  handle: DatabaseHandle;
  roomService!: RoomService;
  questionService!: QuestionService;
  sessionService!: SessionService;
  private unsubscribers: Array<() => void> = [];

  constructor(dir: string) {
    this.dir = dir;
    this.config = testConfig({
      databasePath: path.join(dir, 'terralens.sqlite'),
      storageDir: path.join(dir, 'uploads'),
      deadlineTimerEnabled: false,
    });
    this.clock = createTestClock(START);
    this.handle = openDatabase(this.config.databasePath);
    runMigrations(this.handle.db);
    this.wire();
  }

  private wire(): void {
    this.roomService = new RoomService(this.handle.db, this.clock, this.config);
    this.questionService = new QuestionService(this.handle.db, this.clock);
    this.sessionService = new SessionService(
      this.handle.db,
      this.clock,
      this.config,
      this.roomService,
      this.hub,
    );
  }

  /** 模拟进程重启：关闭连接后用同一文件重新打开并重建服务。 */
  reopen(): void {
    this.handle.close();
    this.handle = openDatabase(this.config.databasePath);
    runMigrations(this.handle.db);
    this.wire();
  }

  subscribe(room: RoomRow): void {
    this.unsubscribers.push(
      this.hub.subscribe(room.id, (name, payload) => {
        this.events.push({ name, payload });
      }),
    );
  }

  close(): void {
    for (const unsubscribe of this.unsubscribers) unsubscribe();
    this.unsubscribers = [];
    this.hub.close();
    this.handle.close();
  }

  createPlayer(nickname: string): PlayerRow {
    const id = newEntityId();
    this.handle.db
      .insert(players)
      .values({ id, nickname, createdAt: this.clock.now() })
      .run();
    const row = this.handle.db
      .select()
      .from(players)
      .where(eq(players.id, id))
      .get();
    if (!row) throw new Error('玩家测试数据写入失败');
    return row;
  }

  createQuestion(
    room: RoomRow,
    spec: QuestionSpec,
  ): { dto: QuestionAdmin; row: QuestionRow } {
    const imageId = newEntityId();
    this.handle.db
      .insert(imageAssets)
      .values({
        id: imageId,
        ownerRoomId: room.id,
        filePath: path.join(this.dir, 'uploads', `${imageId}.webp`),
        mediaType: 'image/webp',
        byteSize: 128,
        width: 800,
        height: 600,
        createdAt: this.clock.now(),
      })
      .run();
    // description 是 ADR 新增字段，当前契约类型可能尚未包含它；
    // 用结构化对象把它实际传给服务，检验运行时行为而不是只测类型。
    const body: Record<string, unknown> = {
      imageId,
      locationName: spec.locationName,
      answer: { lat: spec.lat, lng: spec.lng },
      notes: spec.notes ?? '',
      status: 'ready',
    };
    if (spec.description !== undefined) {
      body.description = spec.description;
    }
    const dto = this.questionService.create(
      room,
      body as unknown as CreateQuestionRequest,
      null,
    );
    const row = this.handle.db
      .select()
      .from(questions)
      .where(eq(questions.id, dto.id))
      .get();
    if (!row) throw new Error('题目测试数据写入失败');
    return { dto, row };
  }

  createReadyQuestion(room: RoomRow, spec: QuestionSpec): QuestionRow {
    return this.createQuestion(room, spec).row;
  }

  createRoom(
    specs: QuestionSpec[],
    settings: { answerDurationSeconds: number },
  ): { room: RoomRow; questionRows: QuestionRow[] } {
    const { room: created } = this.roomService.createRoom(settings);
    const questionRows = specs.map((spec) => this.createReadyQuestion(created, spec));
    const room = this.roomService.setQuestionOrder(
      created,
      questionRows.map((row) => row.id),
    );
    return { room, questionRows };
  }

  startSession(room: RoomRow, roster: PlayerRow[]) {
    const created = this.sessionService.createSession(room);
    for (const player of roster) this.sessionService.join(room, player);
    const waiting = this.sessionService.getLatestAdminView(room);
    const started = this.sessionService.start(
      room,
      created.id,
      waiting.phaseVersion,
      null,
    );
    this.alignClockToReveal(started);
    return started;
  }

  /** 下一题同样带 5 秒准备期；测试 helper 推进到揭题时刻，便于继续断言。 */
  nextQuestion(
    room: RoomRow,
    sessionId: string,
    expectedPhaseVersion: number,
    idempotencyKey: string | null = null,
  ) {
    const next = this.sessionService.nextQuestion(
      room,
      sessionId,
      expectedPhaseVersion,
      idempotencyKey,
    );
    this.alignClockToReveal(next);
    return next;
  }

  /** 统一揭题：helper 只前进时钟到绝对揭题时刻，不回拨。 */
  private alignClockToReveal(view: { questionStartedAt: string | null }): void {
    if (!view.questionStartedAt) return;
    const revealAt = Date.parse(view.questionStartedAt);
    if (!Number.isFinite(revealAt)) return;
    if (this.clock.now() < revealAt) this.clock.set(revealAt);
  }

  sessionRow(sessionId: string) {
    const row = this.handle.db
      .select()
      .from(gameSessions)
      .where(eq(gameSessions.id, sessionId))
      .get();
    if (!row) throw new Error(`赛次 ${sessionId} 不存在`);
    return row;
  }

  submissionRow(
    sessionId: string,
    questionId: string,
    playerId: string,
  ): SubmissionRow | undefined {
    return this.handle.db
      .select()
      .from(submissions)
      .where(
        and(
          eq(submissions.gameSessionId, sessionId),
          eq(submissions.questionId, questionId),
          eq(submissions.playerId, playerId),
        ),
      )
      .get();
  }

  allSubmissions(sessionId: string): SubmissionRow[] {
    return this.handle.db
      .select()
      .from(submissions)
      .where(eq(submissions.gameSessionId, sessionId))
      .all();
  }
}

function readField<T = unknown>(value: unknown, key: string): T | undefined {
  if (value === null || typeof value !== 'object') return undefined;
  return (value as Record<string, unknown>)[key] as T | undefined;
}

/** 排名 / 历史响应带读取时刻 serverNow；冻结断言只比较内容本身。 */
function withoutServerNow<T extends { serverNow: string }>(
  value: T,
): Omit<T, 'serverNow'> {
  const { serverNow: _ignored, ...rest } = value;
  return rest;
}

function expectApiError(fn: () => unknown, code: ApiErrorCode): ApiError {
  try {
    fn();
  } catch (error) {
    if (error instanceof ApiError) {
      expect(error.code).toBe(code);
      return error;
    }
    throw error;
  }
  throw new Error(`预期抛出 ApiError(${code})，但操作成功返回。`);
}

const tmpDirs: string[] = [];
let harness: Harness;

beforeEach(() => {
  const dir = mkdtempSync(path.join(tmpdir(), 'terralens-state-audit-'));
  tmpDirs.push(dir);
  harness = new Harness(dir);
});

afterEach(() => {
  harness.close();
  while (tmpDirs.length > 0) {
    const dir = tmpDirs.pop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

const q1: QuestionSpec = {
  locationName: '北京',
  lat: 39.9042,
  lng: 116.4074,
  notes: '内部备注-1',
};
const q2: QuestionSpec = {
  locationName: '上海',
  lat: 31.2304,
  lng: 121.4737,
  notes: '内部备注-2',
};
const q3: QuestionSpec = {
  locationName: '广州',
  lat: 23.1291,
  lng: 113.2644,
  notes: '内部备注-3',
};

describe('结果页与截止边界', () => {
  it('结果页永不自动推进：超时只结算当前题，长时间等待与反复轮询都不动 currentIndex/phase', () => {
    const { room, questionRows } = harness.createRoom([q1, q2], {
      answerDurationSeconds: 10,
    });
    const p1 = harness.createPlayer('玩家-不自动推进');
    const started = harness.startSession(room, [p1]);
    expect(started.phase).toBe('answering');
    expect(started.currentIndex).toBe(0);
    // 使用房间配置的 10 秒，而不是写死的默认 60 秒。
    expect(
      Date.parse(started.deadlineAt!) - Date.parse(started.questionStartedAt!),
    ).toBe(10_000);

    harness.sessionService.submit(room, p1, {
      questionId: questionRows[0]!.id,
      lat: 39.9,
      lng: 116.4,
    });

    harness.clock.advance(10_000 + 1);
    expect(harness.sessionService.settleExpiredSessions()).toBe(1);

    let view = harness.sessionService.getLatestAdminView(room);
    expect(view.phase).toBe('question_result');
    expect(view.currentIndex).toBe(0);
    expect(view.lastSettledIndex).toBe(0);
    expect(view.deadlineAt).toBeNull(); // 结果阶段不重建 deadline
    const settledVersion = view.phaseVersion;

    // 等待远超 2×时长 + 30 秒，并反复触发恢复/轮询逻辑。
    harness.clock.advance(2 * 10_000 + 30_000);
    expect(harness.sessionService.settleExpiredSessions()).toBe(0);
    expect(harness.sessionService.settleExpiredForRoom(room)).toBe(0);
    expect(harness.sessionService.getRoomState(room).session?.phase).toBe(
      'question_result',
    );
    view = harness.sessionService.getLatestAdminView(room);
    expect(view.phase).toBe('question_result');
    expect(view.currentIndex).toBe(0);
    expect(view.lastSettledIndex).toBe(0);
    expect(view.phaseVersion).toBe(settledVersion);
    expect(view.endedAt).toBeNull();

    // 玩家视图也不会被自动推进。
    const playerView = harness.sessionService.getLatestPlayerView(room, p1);
    expect(playerView.phase).toBe('question_result');
    expect(playerView.currentIndex).toBe(0);

    // 主持人手动下一题后才前进一题。
    const next = harness.nextQuestion(
      room,
      view.id,
      view.phaseVersion,
      null,
    );
    expect(next.phase).toBe('answering');
    expect(next.currentIndex).toBe(1);

    harness.clock.advance(10_000 + 1);
    expect(harness.sessionService.settleExpiredSessions()).toBe(1);
    view = harness.sessionService.getLatestAdminView(room);
    expect(view.phase).toBe('question_result');
    expect(view.currentIndex).toBe(1);
    expect(view.canFinish).toBe(true);
    expect(view.canNextQuestion).toBe(false);

    // 最后一题结果也不会自动结束赛次。
    harness.clock.advance(2 * 10_000 + 30_000);
    expect(harness.sessionService.settleExpiredSessions()).toBe(0);
    view = harness.sessionService.getLatestAdminView(room);
    expect(view.phase).toBe('question_result');
    expect(view.endedAt).toBeNull();

    // 未点“查看总成绩”前，最后一题结果仍算未结束，不能开新赛次。
    expectApiError(
      () => harness.sessionService.createSession(room),
      'session_already_running',
    );
    const finished = harness.sessionService.finish(
      room,
      view.id,
      view.phaseVersion,
      null,
    );
    expect(finished.phase).toBe('finished');
    expect(harness.sessionService.createSession(room).phase).toBe('waiting');
  });

  it('超时提交被拒，即使超时回调从未触发；拒绝后结算当前题且不覆盖旧答案', () => {
    const { room, questionRows } = harness.createRoom([q1], {
      answerDurationSeconds: 10,
    });
    const p1 = harness.createPlayer('玩家-超时提交');
    harness.startSession(room, [p1]);

    const original = harness.sessionService.submit(room, p1, {
      questionId: questionRows[0]!.id,
      lat: 35.6586,
      lng: 139.7454,
    });
    const before = harness.submissionRow(
      original.session.id,
      questionRows[0]!.id,
      p1.id,
    );
    expect(before).toBeDefined();
    expect(before!.revision).toBe(1);

    const startedRow = harness.sessionRow(original.session.id);
    expect(startedRow.deadlineAt).not.toBeNull();

    // 直接把时钟拨到截止点，但不调用 settleExpiredSessions / 定时器。
    harness.clock.set(startedRow.deadlineAt!);

    const error = expectApiError(
      () =>
        harness.sessionService.submit(room, p1, {
          questionId: questionRows[0]!.id,
          lat: 0,
          lng: 0,
        }),
      'submission_closed',
    );
    expect(error.statusCode).toBe(409);

    // 提交路径自身兜底结算，且只结算一次。
    const afterRow = harness.sessionRow(original.session.id);
    expect(afterRow.phase).toBe('question_result');
    expect(afterRow.lastSettledIndex).toBe(0);
    expect(afterRow.deadlineAt).toBeNull();
    expect(afterRow.phaseVersion).toBe(startedRow.phaseVersion + 1);

    const after = harness.submissionRow(
      original.session.id,
      questionRows[0]!.id,
      p1.id,
    );
    expect(after).toBeDefined();
    expect(after!.lat).toBe(35.6586);
    expect(after!.lng).toBe(139.7454);
    expect(after!.revision).toBe(1);
    expect(after!.updatedAt).toBe(before!.updatedAt);

    const rows = harness.allSubmissions(original.session.id);
    expect(rows).toHaveLength(1);

    // 结果阶段提交仍被拒，且任何后续轮询都不重复结算。
    expectApiError(
      () =>
        harness.sessionService.submit(room, p1, {
          questionId: questionRows[0]!.id,
          lat: 10,
          lng: 10,
        }),
      'submission_closed',
    );
    harness.clock.advance(60_000);
    expect(harness.sessionService.settleExpiredSessions()).toBe(0);
    expect(harness.sessionRow(original.session.id).phaseVersion).toBe(
      startedRow.phaseVersion + 1,
    );
  });
});

describe('手动结束与计时结算竞态', () => {
  it('手动先结算后，计时结算与重复手动结束都不再改变状态', () => {
    const { room } = harness.createRoom([q1], {
      answerDurationSeconds: 10,
    });
    const p1 = harness.createPlayer('玩家-手动先到');
    const started = harness.startSession(room, [p1]);

    const manual = harness.sessionService.endQuestion(
      room,
      started.id,
      started.phaseVersion,
      null,
    );
    expect(manual.phase).toBe('question_result');
    const settledVersion = manual.phaseVersion;
    expect(settledVersion).toBe(started.phaseVersion + 1);

    harness.clock.advance(60_000);
    expect(harness.sessionService.settleExpiredForRoom(room)).toBe(0);
    expect(harness.sessionService.settleExpiredSessions()).toBe(0);

    let row = harness.sessionRow(started.id);
    expect(row.phase).toBe('question_result');
    expect(row.phaseVersion).toBe(settledVersion);
    expect(row.lastSettledIndex).toBe(0);

    expectApiError(
      () =>
        harness.sessionService.endQuestion(
          room,
          started.id,
          started.phaseVersion,
          null,
        ),
      'stale_phase_version',
    );
    expectApiError(
      () =>
        harness.sessionService.endQuestion(
          room,
          started.id,
          settledVersion,
          null,
        ),
      'phase_conflict',
    );

    row = harness.sessionRow(started.id);
    expect(row.phaseVersion).toBe(settledVersion);
    expect(row.phase).toBe('question_result');
  });

  it('计时先结算后，手动结束按旧版本/当前版本分别拒绝且不重复结算', () => {
    const { room } = harness.createRoom([q1], {
      answerDurationSeconds: 10,
    });
    const p1 = harness.createPlayer('玩家-计时先到');
    const started = harness.startSession(room, [p1]);

    harness.clock.advance(10_000 + 1);
    expect(harness.sessionService.settleExpiredForRoom(room)).toBe(1);
    expect(harness.sessionService.settleExpiredSessions()).toBe(0);

    const row = harness.sessionRow(started.id);
    expect(row.phase).toBe('question_result');
    expect(row.phaseVersion).toBe(started.phaseVersion + 1);
    expect(row.lastSettledIndex).toBe(0);

    expectApiError(
      () =>
        harness.sessionService.endQuestion(
          room,
          started.id,
          started.phaseVersion,
          null,
        ),
      'stale_phase_version',
    );
    expectApiError(
      () =>
        harness.sessionService.endQuestion(room, started.id, row.phaseVersion, null),
      'phase_conflict',
    );

    const finalRow = harness.sessionRow(started.id);
    expect(finalRow.phaseVersion).toBe(row.phaseVersion);
    expect(finalRow.lastSettledIndex).toBe(0);
  });
});

describe('下一题与 phaseVersion 并发边界', () => {
  it('旧 phaseVersion 不能跳题；重复下一题幂等；最后一题必须用 finish', () => {
    const { room } = harness.createRoom([q1, q2, q3], {
      answerDurationSeconds: 10,
    });
    const p1 = harness.createPlayer('玩家-下一题');
    const started = harness.startSession(room, [p1]);

    const result = harness.sessionService.endQuestion(
      room,
      started.id,
      started.phaseVersion,
      null,
    );
    expect(result.phase).toBe('question_result');

    const key = 'audit-next-question-key-0001';
    const firstNext = harness.nextQuestion(
      room,
      started.id,
      result.phaseVersion,
      key,
    );
    expect(firstNext.phase).toBe('answering');
    expect(firstNext.currentIndex).toBe(1);
    const versionAfterFirstNext = firstNext.phaseVersion;

    // 同一 Idempotency-Key 的重复点击返回当前状态，不推进。
    const replay = harness.nextQuestion(
      room,
      started.id,
      result.phaseVersion,
      key,
    );
    expect(replay.phase).toBe('answering');
    expect(replay.currentIndex).toBe(1);
    expect(replay.phaseVersion).toBe(versionAfterFirstNext);
    expect(harness.sessionRow(started.id).currentIndex).toBe(1);

    // 使用旧 phaseVersion 的重复“下一题”不能把 index 从 1 跳到 2。
    expectApiError(
      () =>
        harness.nextQuestion(
          room,
          started.id,
          result.phaseVersion,
          null,
        ),
      'stale_phase_version',
    );
    expect(harness.sessionRow(started.id).currentIndex).toBe(1);

    // 当前版本但在答题阶段，不能再次下一题。
    expectApiError(
      () =>
        harness.nextQuestion(
          room,
          started.id,
          versionAfterFirstNext,
          null,
        ),
      'phase_conflict',
    );
    expect(harness.sessionRow(started.id).currentIndex).toBe(1);

    // 正常流程：结算第 2 题后再前进一题，索引只 +1。
    const result2 = harness.sessionService.endQuestion(
      room,
      started.id,
      versionAfterFirstNext,
      null,
    );
    const secondNext = harness.nextQuestion(
      room,
      started.id,
      result2.phaseVersion,
      null,
    );
    expect(secondNext.currentIndex).toBe(2);

    const result3 = harness.sessionService.endQuestion(
      room,
      started.id,
      secondNext.phaseVersion,
      null,
    );
    expect(result3.phase).toBe('question_result');

    // 最后一题的结果页没有“下一题”，重复点击也不能越过 finish。
    expectApiError(
      () =>
        harness.nextQuestion(
          room,
          started.id,
          result3.phaseVersion,
          null,
        ),
      'last_question_use_finish',
    );
    expect(harness.sessionRow(started.id).currentIndex).toBe(2);

    const finished = harness.sessionService.finish(
      room,
      started.id,
      result3.phaseVersion,
      null,
    );
    expect(finished.phase).toBe('finished');
  });
});

describe('多赛次与零作答排名', () => {
  it('同一房间多赛次的答案与得分互相隔离，旧赛次历史固化', () => {
    const { room, questionRows } = harness.createRoom([q1, q2], {
      answerDurationSeconds: 10,
    });
    const p1 = harness.createPlayer('P1-隔离');
    const p2 = harness.createPlayer('P2-隔离');

    // 赛次 S1：P1 提交北京原答案，P2 提交上海原答案。
    const s1 = harness.startSession(room, [p1, p2]);
    harness.sessionService.submit(room, p1, {
      questionId: questionRows[0]!.id,
      lat: q1.lat,
      lng: q1.lng,
    });
    const s1q1 = harness.sessionService.endQuestion(
      room,
      s1.id,
      s1.phaseVersion,
      null,
    );
    harness.nextQuestion(
      room,
      s1.id,
      s1q1.phaseVersion,
      null,
    );
    harness.sessionService.submit(room, p2, {
      questionId: questionRows[1]!.id,
      lat: q2.lat,
      lng: q2.lng,
    });
    const s1q2 = harness.sessionService.getLatestAdminView(room);
    const s1Result = harness.sessionService.endQuestion(
      room,
      s1.id,
      s1q2.phaseVersion,
      null,
    );
    harness.sessionService.finish(room, s1.id, s1Result.phaseVersion, null);

    const s1RowsBefore = harness.allSubmissions(s1.id);
    expect(s1RowsBefore).toHaveLength(2);
    const s1RankingsBefore = harness.sessionService.getRankings(room, s1.id, {
      kind: 'admin',
    });
    const s1HistoryBefore = harness.sessionService.getHistoryDetail(room, s1.id);
    const s1P1Score = s1RankingsBefore.rankings.find(
      (entry) => entry.playerId === p1.id,
    )!.totalScore;
    expect(s1P1Score).toBe(100);

    // 赛次 S2：同一房间、同一批题，P1 提交不同坐标。
    const s2 = harness.startSession(room, [p1, p2]);
    harness.sessionService.submit(room, p1, {
      questionId: questionRows[0]!.id,
      lat: 0,
      lng: 0,
    });
    const s2q1 = harness.sessionService.endQuestion(
      room,
      s2.id,
      s2.phaseVersion,
      null,
    );
    harness.nextQuestion(room, s2.id, s2q1.phaseVersion, null);
    const s2q2 = harness.sessionService.getLatestAdminView(room);
    const s2Result = harness.sessionService.endQuestion(
      room,
      s2.id,
      s2q2.phaseVersion,
      null,
    );
    harness.sessionService.finish(room, s2.id, s2Result.phaseVersion, null);

    // S1 的提交行未被 S2 覆盖。
    const s1RowsAfter = harness.allSubmissions(s1.id);
    expect(s1RowsAfter).toEqual(s1RowsBefore);
    const q1P1Rows = harness.handle.db
      .select()
      .from(submissions)
      .where(
        and(
          eq(submissions.questionId, questionRows[0]!.id),
          eq(submissions.playerId, p1.id),
        ),
      )
      .all();
    expect(q1P1Rows).toHaveLength(2);
    expect(new Set(q1P1Rows.map((row) => row.gameSessionId))).toEqual(
      new Set([s1.id, s2.id]),
    );
    expect(
      q1P1Rows.find((row) => row.gameSessionId === s1.id)!.lat,
    ).toBe(q1.lat);
    expect(q1P1Rows.find((row) => row.gameSessionId === s2.id)!.lat).toBe(0);

    // S2 分数从 0 起算，不继承 S1。
    const s2Rankings = harness.sessionService.getRankings(room, s2.id, {
      kind: 'admin',
    });
    const s2P1 = s2Rankings.rankings.find((entry) => entry.playerId === p1.id)!;
    const s2P1Row = harness.submissionRow(
      s2.id,
      questionRows[0]!.id,
      p1.id,
    )!;
    expect(s2P1.totalScore).toBe(s2P1Row.score);
    expect(s2P1.totalScore).toBe(0);
    expect(s2P1.answeredQuestionCount).toBe(1);
    expect(s2P1.totalScore).not.toBe(s1P1Score);

    // S1 历史与排名在 S2 完成后仍保持原值。
    const s1RankingsAfter = harness.sessionService.getRankings(room, s1.id, {
      kind: 'admin',
    });
    expect(withoutServerNow(s1RankingsAfter)).toEqual(
      withoutServerNow(s1RankingsBefore),
    );
    const s1HistoryAfter = harness.sessionService.getHistoryDetail(room, s1.id);
    expect(withoutServerNow(s1HistoryAfter)).toEqual(
      withoutServerNow(s1HistoryBefore),
    );

    const s1Q1 = s1HistoryAfter.questions.find(
      (entry) => entry.questionId === questionRows[0]!.id,
    )!;
    expect(s1Q1.submissions).toHaveLength(1);
    expect(s1Q1.submissions[0]!.answer).toEqual({ lat: q1.lat, lng: q1.lng });

    const s2History = harness.sessionService.getHistoryDetail(room, s2.id);
    const s2Q1 = s2History.questions.find(
      (entry) => entry.questionId === questionRows[0]!.id,
    )!;
    expect(s2Q1.submissions).toHaveLength(1);
    expect(s2Q1.submissions[0]!.answer).toEqual({ lat: 0, lng: 0 });
  });

  it('已加入但零作答的玩家以 0 分进入排名与历史未作答列表', () => {
    const { room, questionRows } = harness.createRoom([q1], {
      answerDurationSeconds: 10,
    });
    const p1 = harness.createPlayer('P1-满分');
    const p2 = harness.createPlayer('P2-满分');
    const p3 = harness.createPlayer('P3-零作答');

    const started = harness.startSession(room, [p1, p2, p3]);
    for (const player of [p1, p2]) {
      harness.sessionService.submit(room, player, {
        questionId: questionRows[0]!.id,
        lat: q1.lat,
        lng: q1.lng,
      });
    }
    const result = harness.sessionService.endQuestion(
      room,
      started.id,
      started.phaseVersion,
      null,
    );
    harness.sessionService.finish(room, started.id, result.phaseVersion, null);

    const rankings = harness.sessionService.getRankings(room, started.id, {
      kind: 'admin',
    });
    expect(rankings.rankings).toHaveLength(3);
    const p3Entry = rankings.rankings.find((entry) => entry.playerId === p3.id);
    expect(p3Entry).toBeDefined();
    expect(p3Entry!.totalScore).toBe(0);
    expect(p3Entry!.answeredQuestionCount).toBe(0);
    expect(p3Entry!.rank).toBe(3);

    const p1Entry = rankings.rankings.find((entry) => entry.playerId === p1.id)!;
    const p2Entry = rankings.rankings.find((entry) => entry.playerId === p2.id)!;
    expect(p1Entry.totalScore).toBe(100);
    expect(p2Entry.totalScore).toBe(100);
    expect(p1Entry.rank).toBe(1);
    expect(p2Entry.rank).toBe(1);

    const history = harness.sessionService.getHistoryDetail(room, started.id);
    expect(history.scoresFrozen).toBe(true);
    expect(history.session.playerCount).toBe(3);
    expect(history.session.answeredPlayerCount).toBe(2);
    const questionEntry = history.questions[0]!;
    expect(questionEntry.answeredCount).toBe(2);
    expect(questionEntry.unansweredPlayers.map((player) => player.id)).toEqual([
      p3.id,
    ]);
    expect(
      history.rankings.find((entry) => entry.playerId === p3.id)!.totalScore,
    ).toBe(0);
  });
});

describe('重启恢复', () => {
  it('重启后过期答题只结算当前题并停在结果，重复恢复不重复结算也不连续跳题', () => {
    const { room, questionRows } = harness.createRoom([q1, q2], {
      answerDurationSeconds: 10,
    });
    const p1 = harness.createPlayer('P1-重启');
    const p2 = harness.createPlayer('P2-重启');
    const started = harness.startSession(room, [p1, p2]);

    harness.sessionService.submit(room, p1, {
      questionId: questionRows[0]!.id,
      lat: 39.9,
      lng: 116.4,
    });
    const sessionId = started.id;

    // 模拟进程停止后重启：关闭并重新打开同一 SQLite 文件。
    harness.reopen();
    expect(harness.handle.db.select().from(gameSessions).all()).toHaveLength(1);
    const freshRoom = harness.roomService.getByJoinCode(room.joinCode);

    harness.clock.advance(10_000 + 1);
    expect(harness.sessionService.settleExpiredSessions()).toBe(1);

    const settled = harness.sessionService.getLatestAdminView(freshRoom);
    expect(settled.id).toBe(sessionId);
    expect(settled.phase).toBe('question_result');
    expect(settled.currentIndex).toBe(0);
    expect(settled.lastSettledIndex).toBe(0);
    expect(settled.deadlineAt).toBeNull();
    expect(settled.endedAt).toBeNull();
    expect(settled.canFinish).toBe(false);
    expect(settled.canNextQuestion).toBe(true);
    const settledVersion = settled.phaseVersion;

    // 结算后再次重启，仍停在结果，不重复结算。
    harness.reopen();
    const afterRestart = harness.sessionService.getLatestAdminView(freshRoom);
    expect(afterRestart.phase).toBe('question_result');
    expect(afterRestart.currentIndex).toBe(0);
    expect(afterRestart.phaseVersion).toBe(settledVersion);
    expect(harness.sessionService.settleExpiredSessions()).toBe(0);

    // 提交在重启后仍存在。
    const restored = harness.submissionRow(
      sessionId,
      questionRows[0]!.id,
      p1.id,
    );
    expect(restored).toBeDefined();
    expect(restored!.lat).toBe(39.9);

    // 重复恢复（模拟多次重启/多次 tick）不会继续跳题。
    expect(harness.sessionService.settleExpiredSessions()).toBe(0);
    harness.clock.advance(2 * 10_000 + 30_000);
    expect(harness.sessionService.settleExpiredSessions()).toBe(0);
    const after = harness.sessionService.getLatestAdminView(freshRoom);
    expect(after.phase).toBe('question_result');
    expect(after.currentIndex).toBe(0);
    expect(after.phaseVersion).toBe(settledVersion);

    // 结果仍可读，未作答者仍被列出。
    const results = harness.sessionService.getResults(freshRoom, {
      kind: 'admin',
    });
    expect(results.phase).toBe('question_result');
    expect(results.question.answer).toEqual({ lat: q1.lat, lng: q1.lng });
    expect(results.submissions).toHaveLength(1);
    expect(results.unansweredPlayers.map((player) => player.id)).toEqual([
      p2.id,
    ]);
  });
});

describe('ADR 决策回归', () => {
  it('ADR 决策一：description 创建/更新/读取贯通，仅结果阶段公开且 notes 不泄露', () => {
    const { room: base } = harness.roomService.createRoom({
      answerDurationSeconds: 10,
    });
    const { dto: created, row } = harness.createQuestion(base, {
      locationName: '公开说明题',
      lat: 39.9042,
      lng: 116.4074,
      notes: '内部备注-v1',
      description: '公开说明-v1',
    });
    const room = harness.roomService.setQuestionOrder(base, [row.id]);

    // 创建响应：description 与 notes 是两个独立字段。
    expect(readField(created, 'description')).toBe('公开说明-v1');
    expect(readField(created, 'notes')).toBe('内部备注-v1');

    // 读取列表。
    const listedAfterCreate = harness.questionService
      .list(room)
      .questions.find((question) => question.id === row.id)!;
    expect(readField(listedAfterCreate, 'description')).toBe('公开说明-v1');
    expect(readField(listedAfterCreate, 'notes')).toBe('内部备注-v1');

    // 只更新 description，notes 保持。
    const descriptionPatch: Record<string, unknown> = {
      description: '公开说明-v2',
      status: 'ready',
    };
    const descriptionUpdated = harness.questionService.update(
      room,
      row.id,
      descriptionPatch as unknown as UpdateQuestionRequest,
    );
    expect(readField(descriptionUpdated, 'description')).toBe('公开说明-v2');
    expect(readField(descriptionUpdated, 'notes')).toBe('内部备注-v1');

    // 只更新 notes，description 保持。
    const notesPatch: Record<string, unknown> = {
      notes: '内部备注-v2',
      status: 'ready',
    };
    const notesUpdated = harness.questionService.update(
      room,
      row.id,
      notesPatch as unknown as UpdateQuestionRequest,
    );
    expect(readField(notesUpdated, 'description')).toBe('公开说明-v2');
    expect(readField(notesUpdated, 'notes')).toBe('内部备注-v2');

    // 重新读取确认持久化。
    const listedAfterUpdate = harness.questionService
      .list(room)
      .questions.find((question) => question.id === row.id)!;
    expect(readField(listedAfterUpdate, 'description')).toBe('公开说明-v2');
    expect(readField(listedAfterUpdate, 'notes')).toBe('内部备注-v2');

    // 未提供 description 时默认空字符串；简介为空不影响就绪。
    const { dto: defaulted } = harness.createQuestion(room, {
      locationName: '无公开说明',
      lat: 31.2304,
      lng: 121.4737,
      notes: '只有内部备注',
    });
    expect(readField(defaulted, 'description')).toBe('');
    expect(readField(defaulted, 'readiness')).toEqual({
      isReady: true,
      missing: [],
    });

    // 玩家当前题：准备 / 答题阶段 description 为空，notes 不可见，标准答案仍隐藏。
    const p1 = harness.createPlayer('P1-说明');
    const started = harness.startSession(room, [p1]);
    const playerView = harness.sessionService.getLatestPlayerView(room, p1);
    expect(playerView.currentQuestion).not.toBeNull();
    const currentQuestion = playerView.currentQuestion as unknown as Record<
      string,
      unknown
    >;
    expect(readField(currentQuestion, 'description')).toBe('');
    expect(currentQuestion).not.toHaveProperty('notes');
    expect(currentQuestion.answer).toBeNull();
    const serialized = JSON.stringify(playerView);
    expect(serialized).not.toContain('公开说明-v2');
    expect(serialized).not.toContain('内部备注-v1');
    expect(serialized).not.toContain('内部备注-v2');

    // 结果阶段才公开 description；notes 始终不泄露。
    const ended = harness.sessionService.endQuestion(
      room,
      started.id,
      started.phaseVersion,
      null,
    );
    expect(ended.phase).toBe('question_result');
    const results = harness.sessionService.getResults(room, { kind: 'admin' });
    expect(results.question.description).toBe('公开说明-v2');
    const serializedResults = JSON.stringify(results);
    expect(serializedResults).not.toContain('内部备注-v1');
    expect(serializedResults).not.toContain('内部备注-v2');
  });

  it('ADR 决策二：提交 A 后改 B，重新读取玩家视图得到 B；P2 读不到 P1', () => {
    const { room, questionRows } = harness.createRoom([q1], {
      answerDurationSeconds: 10,
    });
    const p1 = harness.createPlayer('P1-本人提交');
    const p2 = harness.createPlayer('P2-他人提交');
    const started = harness.startSession(room, [p1, p2]);
    const questionId = questionRows[0]!.id;
    const answerA = { lat: 10.1111, lng: 20.2222 };
    const answerB = { lat: 30.3333, lng: 40.4444 };

    const first = harness.sessionService.submit(room, p1, {
      questionId,
      lat: answerA.lat,
      lng: answerA.lng,
    });
    expect(first.submission).toMatchObject({
      questionId,
      lat: answerA.lat,
      lng: answerA.lng,
      revision: 1,
    });

    const viewAfterA = harness.sessionService.getLatestPlayerView(room, p1);
    expect(viewAfterA.me).toHaveProperty('submission');
    const ownAfterA = readField<OwnSubmission>(viewAfterA.me, 'submission');
    expect(ownAfterA).toMatchObject({
      questionId,
      lat: answerA.lat,
      lng: answerA.lng,
      revision: 1,
    });

    harness.clock.advance(1_000);
    const second = harness.sessionService.submit(room, p1, {
      questionId,
      lat: answerB.lat,
      lng: answerB.lng,
    });
    expect(second.submission).toMatchObject({
      questionId,
      lat: answerB.lat,
      lng: answerB.lng,
      revision: 2,
    });

    // 重新读取（模拟刷新），不是使用 submit 响应。
    const refreshed = harness.sessionService.getLatestPlayerView(room, p1);
    expect(refreshed.me).toHaveProperty('submission');
    const ownAfterB = readField<OwnSubmission>(refreshed.me, 'submission');
    expect(ownAfterB).toMatchObject({
      questionId,
      lat: answerB.lat,
      lng: answerB.lng,
      revision: 2,
    });
    expect(ownAfterB!.lat).toBe(answerB.lat);
    expect(ownAfterB!.lng).toBe(answerB.lng);
    expect(ownAfterB!.lat).not.toBe(answerA.lat);
    expect(ownAfterB!.lng).not.toBe(answerA.lng);
    expect(typeof ownAfterB!.submittedAt).toBe('string');
    expect(typeof ownAfterB!.updatedAt).toBe('string');

    // P2 的视图没有本人提交，也不能读取 P1 的坐标。
    const p2View = harness.sessionService.getLatestPlayerView(room, p2);
    expect(p2View.me).toHaveProperty('submission');
    expect(readField(p2View.me, 'submission')).toBeNull();
    expect(p2View).not.toHaveProperty('submissions');
    const p2Serialized = JSON.stringify(p2View);
    expect(p2Serialized).not.toContain(String(answerA.lat));
    expect(p2Serialized).not.toContain(String(answerA.lng));
    expect(p2Serialized).not.toContain(String(answerB.lat));
    expect(p2Serialized).not.toContain(String(answerB.lng));

    // 存储侧仍只有一条本题记录，且为最后一次提交。
    const stored = harness.submissionRow(started.id, questionId, p1.id)!;
    expect(stored.lat).toBe(answerB.lat);
    expect(stored.lng).toBe(answerB.lng);
    expect(stored.revision).toBe(2);
  });
});

describe('玩家视图泄露边界', () => {
  it('答题期玩家视图不含答案/notes/他人坐标，结果阶段才公开', () => {
    const { room, questionRows } = harness.createRoom(
      [
        {
          locationName: 'SECRET-PLACE-NAME',
          lat: 48.8584,
          lng: 2.2945,
          notes: 'HOST-ONLY-NOTES-DO-NOT-LEAK',
        },
      ],
      { answerDurationSeconds: 10 },
    );
    harness.subscribe(room);

    const p1 = harness.createPlayer('P1-提交者');
    const p2 = harness.createPlayer('P2-观战者');
    const started = harness.startSession(room, [p1, p2]);

    const submitted = harness.sessionService.submit(room, p1, {
      questionId: questionRows[0]!.id,
      lat: 35.6586,
      lng: 139.7454,
    });
    // 本人提交响应只含自己的坐标，不含距离/得分（避免反推答案）。
    expect(submitted.submission).toMatchObject({
      questionId: questionRows[0]!.id,
      lat: 35.6586,
      lng: 139.7454,
    });
    expect(submitted.submission).not.toHaveProperty('distanceKm');
    expect(submitted.submission).not.toHaveProperty('score');

    const p1View = harness.sessionService.getLatestPlayerView(room, p1);
    const p2View = harness.sessionService.getLatestPlayerView(room, p2);

    for (const view of [p1View, p2View]) {
      expect(view.phase).toBe('answering');
      expect(view.currentQuestion).not.toBeNull();
      expect(view.currentQuestion!.answer).toBeNull();
      expect(view.currentQuestion!.locationName).toBeNull();
      expect(view.currentQuestion!.revealed).toBe(false);
      expect(view.currentQuestion).not.toHaveProperty('notes');
      const serialized = JSON.stringify(view);
      expect(serialized).not.toContain('HOST-ONLY-NOTES-DO-NOT-LEAK');
      expect(serialized).not.toContain('SECRET-PLACE-NAME');
      expect(serialized).not.toContain('"notes"');
    }

    expect(p1View.me.hasSubmitted).toBe(true);
    expect(p1View.me.submittedAt).not.toBeNull();
    expect(p2View.me.hasSubmitted).toBe(false);
    expect(p2View.me.submittedAt).toBeNull();

    // ADR 决策二允许本人通过 me.submission 恢复自己的坐标；
    // 这里只要求标准答案与他人坐标不可见。
    const p1Serialized = JSON.stringify(p1View);
    expect(p1Serialized).not.toContain('48.8584');
    expect(p1Serialized).not.toContain('2.2945');
    expect(p1View).not.toHaveProperty('submissions');

    // P2 拿不到 P1 的坐标，也没有任何提交列表。
    const p2Serialized = JSON.stringify(p2View);
    expect(p2Serialized).not.toContain('35.6586');
    expect(p2Serialized).not.toContain('139.7454');
    expect(p2Serialized).not.toContain('48.8584');
    expect(p2Serialized).not.toContain('2.2945');
    expect(p2View).not.toHaveProperty('submissions');

    // 结果阶段之前读取结果被拒。
    expectApiError(
      () => harness.sessionService.getResults(room, { kind: 'admin' }),
      'results_not_available',
    );
    expectApiError(
      () => harness.sessionService.getResults(room, { kind: 'player', player: p1 }),
      'results_not_available',
    );

    // SSE 摘要始终不含备注、答案与坐标。
    expect(harness.events.length).toBeGreaterThan(0);
    for (const event of harness.events) {
      const serialized = JSON.stringify(event);
      expect(serialized).not.toContain('HOST-ONLY-NOTES-DO-NOT-LEAK');
      expect(serialized).not.toContain('SECRET-PLACE-NAME');
      expect(serialized).not.toContain('35.6586');
      expect(serialized).not.toContain('139.7454');
      expect(serialized).not.toContain('48.8584');
      expect(serialized).not.toContain('2.2945');
    }

    // 本题结果阶段才公开答案与所有玩家坐标。
    const resultView = harness.sessionService.endQuestion(
      room,
      started.id,
      started.phaseVersion,
      null,
    );
    expect(resultView.phase).toBe('question_result');

    const results = harness.sessionService.getResults(room, {
      kind: 'player',
      player: p2,
    });
    expect(results.question.locationName).toBe('SECRET-PLACE-NAME');
    expect(results.question.answer).toEqual({ lat: 48.8584, lng: 2.2945 });
    expect(results.submissions).toHaveLength(1);
    expect(results.submissions[0]!.playerId).toBe(p1.id);
    expect(results.submissions[0]!.answer).toEqual({
      lat: 35.6586,
      lng: 139.7454,
    });
    expect(results.unansweredPlayers.map((player) => player.id)).toEqual([
      p2.id,
    ]);

    const p2ResultView = harness.sessionService.getLatestPlayerView(room, p2);
    expect(p2ResultView.currentQuestion!.revealed).toBe(true);
    expect(p2ResultView.currentQuestion!.answer).toEqual({
      lat: 48.8584,
      lng: 2.2945,
    });
    expect(JSON.stringify(p2ResultView)).not.toContain(
      'HOST-ONLY-NOTES-DO-NOT-LEAK',
    );
  });
});
