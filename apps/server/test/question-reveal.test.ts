import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  QUESTION_REVEAL_DELAY_MS,
  type Coordinates,
  type RoomStateEvent,
  type SessionAdminView,
  type SessionPlayerView,
} from '@terralens/contracts';
import {
  createPlayerClient,
  createReadyQuestion,
  createRoom,
  createSession,
  errorOf,
  getSession,
  joinGame,
  startTestApp,
  submitAnswer,
  TestClient,
  type TestApp,
} from './helpers.js';
import { createTestClock } from '../src/lib/clock.js';
import { eq } from 'drizzle-orm';
import { gameSessions } from '../src/db/schema.js';

const REVEAL = QUESTION_REVEAL_DELAY_MS;
const DURATION = 10_000;

interface RevealFixture {
  host: TestClient;
  code: string;
  session: SessionAdminView;
  questionIds: string[];
  answers: Coordinates[];
  description: string;
}

async function createRevealFixture(
  app: TestApp,
  questionCount = 1,
): Promise<RevealFixture> {
  const host = new TestClient(app.app);
  const room = await createRoom(host, { answerDurationSeconds: DURATION / 1000 });
  const code = room.room.joinCode;
  const description = '提前下发但揭题前不得展示的地点简介';
  const questionIds: string[] = [];
  const answers: Coordinates[] = [];
  for (let index = 0; index < questionCount; index += 1) {
    const answer = { lat: 31.2 + index * 0.01, lng: 121.4 + index * 0.01 };
    const created = await createReadyQuestion(host, code, {
      answer,
      locationName: `揭题地点 ${index + 1}`,
      description,
      notes: 'REVEAL-INTERNAL-NOTES',
    });
    questionIds.push(created.question.id);
    answers.push(answer);
  }
  const order = await host.request('PUT', `/api/rooms/${code}/questions/order`, {
    json: { questionIds },
  });
  if (order.status !== 200) throw new Error('设置题序失败');
  const session = await createSession(host, code);
  return { host, code, session, questionIds, answers, description };
}

/** 直接发原始请求，不让测试 helper 把时钟推进到揭题时刻。 */
async function rawStart(
  fixture: RevealFixture,
  idempotencyKey?: string,
): Promise<{ status: number; data: SessionAdminView }> {
  const response = await fixture.host.request<SessionAdminView>(
    'POST',
    `/api/rooms/${fixture.code}/sessions/${fixture.session.id}/start`,
    {
      json: { expectedPhaseVersion: fixture.session.phaseVersion },
      ...(idempotencyKey
        ? { headers: { 'idempotency-key': idempotencyKey } }
        : {}),
    },
  );
  return { status: response.status, data: response.data };
}

async function rawNext(
  fixture: RevealFixture,
  expectedPhaseVersion: number,
): Promise<{ status: number; data: SessionAdminView }> {
  const response = await fixture.host.request<SessionAdminView>(
    'POST',
    `/api/rooms/${fixture.code}/sessions/${fixture.session.id}/next-question`,
    { json: { expectedPhaseVersion } },
  );
  return { status: response.status, data: response.data };
}

describe('统一揭题（复用 questionStartedAt 作为绝对揭题时刻）', () => {
  let test: TestApp;
  beforeAll(async () => {
    test = await startTestApp();
  });
  afterAll(async () => {
    await test.cleanup();
  });

  it('start 设置 now+5s 揭题、deadline=揭题+完整时长，准备期拒绝提交与手动结束', async () => {
    const fixture = await createRevealFixture(test);
    const player = await createPlayerClient(test.app, '准备期玩家');
    await joinGame(player.client, fixture.code);

    const actionAt = test.clock.now();
    const revealAt = actionAt + REVEAL;
    const started = await rawStart(fixture);
    expect(started.status).toBe(200);
    expect(started.data.phase).toBe('answering');
    expect(started.data.questionStartedAt).toBe(
      new Date(revealAt).toISOString(),
    );
    expect(started.data.deadlineAt).toBe(
      new Date(revealAt + DURATION).toISOString(),
    );
    // 准备期不计入作答时长。
    expect(
      Date.parse(started.data.deadlineAt!) -
        Date.parse(started.data.questionStartedAt!),
    ).toBe(DURATION);
    expect(started.data.canEndQuestion).toBe(false);

    // 完整视图提前下发图片（供预加载），但答案 / 地点名 / 地点简介仍为空。
    const duringPrep = (await getSession(
      player.client,
      fixture.code,
    )) as SessionPlayerView;
    expect(duringPrep.currentQuestion?.imageUrl).not.toBeNull();
    expect(duringPrep.currentQuestion?.description).toBe('');
    expect(JSON.stringify(duringPrep)).not.toContain(fixture.description);
    expect(duringPrep.currentQuestion?.revealed).toBe(false);
    expect(duringPrep.currentQuestion?.answer).toBeNull();
    expect(duringPrep.currentQuestion?.locationName).toBeNull();
    expect(JSON.stringify(duringPrep)).not.toContain('REVEAL-INTERNAL-NOTES');
    expect(duringPrep.questionStartedAt).toBe(
      new Date(revealAt).toISOString(),
    );

    // 准备期：提交与手动结束都由服务端拒绝。
    test.clock.set(revealAt - 1);
    const earlySubmit = await submitAnswer(
      player.client,
      fixture.code,
      fixture.questionIds[0]!,
      fixture.answers[0]!,
    );
    expect(earlySubmit.status).toBe(409);
    expect(errorOf(earlySubmit).code).toBe('question_not_started');

    const earlyEnd = await fixture.host.request(
      'POST',
      `/api/rooms/${fixture.code}/sessions/${fixture.session.id}/end-question`,
      { json: { expectedPhaseVersion: started.data.phaseVersion } },
    );
    expect(earlyEnd.status).toBe(409);
    expect(errorOf(earlyEnd).code).toBe('question_not_started');

    const stillAnswering = await getSession(fixture.host, fixture.code);
    expect(stillAnswering.phase).toBe('answering');
    expect(stillAnswering.phaseVersion).toBe(started.data.phaseVersion);
    expect(stillAnswering.deadlineAt).toBe(
      new Date(revealAt + DURATION).toISOString(),
    );

    // 晚到 / 刷新不会重新等 5 秒：同一绝对时刻即揭题。
    test.clock.set(revealAt);
    const atReveal = (await getSession(
      fixture.host,
      fixture.code,
    )) as SessionAdminView;
    expect(atReveal.questionStartedAt).toBe(new Date(revealAt).toISOString());
    expect(atReveal.canEndQuestion).toBe(true);
    const accepted = await submitAnswer(
      player.client,
      fixture.code,
      fixture.questionIds[0]!,
      fixture.answers[0]!,
    );
    expect(accepted.status).toBe(200);
    const duringAnswering = (await getSession(
      player.client,
      fixture.code,
    )) as SessionPlayerView;
    expect(duringAnswering.phase).toBe('answering');
    expect(duringAnswering.currentQuestion?.description).toBe('');
    expect(JSON.stringify(duringAnswering)).not.toContain(fixture.description);

    // 截止时间仍按完整作答时长从揭题时刻起算。
    test.clock.set(revealAt + DURATION - 1);
    const lastChance = await submitAnswer(
      player.client,
      fixture.code,
      fixture.questionIds[0]!,
      fixture.answers[0]!,
    );
    expect(lastChance.status).toBe(200);

    test.clock.set(revealAt + DURATION);
    const closed = await submitAnswer(
      player.client,
      fixture.code,
      fixture.questionIds[0]!,
      fixture.answers[0]!,
    );
    expect(closed.status).toBe(409);
    expect(errorOf(closed).code).toBe('submission_closed');
    const settled = await getSession(fixture.host, fixture.code);
    expect(settled.phase).toBe('question_result');
    expect(settled.currentIndex).toBe(0);

    // 结果阶段才公开地点简介；内部备注始终不泄露。
    const results = await fixture.host.request<{
      question: { description: string; locationName: string | null };
    }>('GET', `/api/rooms/${fixture.code}/session/results`);
    expect(results.status).toBe(200);
    expect(results.data.question.description).toBe(fixture.description);
    expect(JSON.stringify(results.data)).not.toContain('REVEAL-INTERNAL-NOTES');
  });

  it('零提交：揭题后 canEndQuestion 由 false 恢复，手动结束与到点自动结算都进入结果', async () => {
    // 场景一：没有任何玩家提交（甚至没有玩家），揭题后大屏仍必须能结束本题。
    const ended = await createRevealFixture(test);
    const started = await rawStart(ended);
    expect(started.data.submissionCount).toBe(0);
    expect(started.data.canEndQuestion).toBe(false);

    const revealAt = Date.parse(started.data.questionStartedAt!);
    test.clock.set(revealAt);
    const atReveal = (await getSession(
      ended.host,
      ended.code,
    )) as SessionAdminView;
    // 与提交数无关：揭题即可结束（客户端据此在到点后重新解禁按钮）。
    expect(atReveal.submissionCount).toBe(0);
    expect(atReveal.canEndQuestion).toBe(true);
    const manual = await ended.host.request<SessionAdminView>(
      'POST',
      `/api/rooms/${ended.code}/sessions/${ended.session.id}/end-question`,
      { json: { expectedPhaseVersion: atReveal.phaseVersion } },
    );
    expect(manual.status).toBe(200);
    expect(manual.data.phase).toBe('question_result');
    expect(manual.data.canNextQuestion || manual.data.canFinish).toBe(true);

    // 场景二：同样零提交，但主持人不再点击；到点后服务端自行结算。
    const expired = await createRevealFixture(test);
    const expiredStart = await rawStart(expired);
    const expiredRevealAt = Date.parse(expiredStart.data.questionStartedAt!);
    test.clock.set(expiredRevealAt + DURATION);
    const settled = (await getSession(
      expired.host,
      expired.code,
    )) as SessionAdminView;
    expect(settled.phase).toBe('question_result');
    expect(settled.submissionCount).toBe(0);
    expect(settled.canEndQuestion).toBe(false);
    expect(settled.canNextQuestion || settled.canFinish).toBe(true);
  });

  it('下一题同样使用 now+5s，刷新 / 晚加入保持同一绝对揭题时刻', async () => {
    const fixture = await createRevealFixture(test, 2);
    const p1 = await createPlayerClient(test.app, '下一题玩家');
    await joinGame(p1.client, fixture.code);

    const first = await rawStart(fixture);
    test.clock.set(Date.parse(first.data.questionStartedAt!) + DURATION);
    const settledFirst = await getSession(fixture.host, fixture.code);
    expect(settledFirst.phase).toBe('question_result');

    const nextActionAt = test.clock.now();
    const nextRevealAt = nextActionAt + REVEAL;
    const next = await rawNext(fixture, settledFirst.phaseVersion);
    expect(next.status).toBe(200);
    expect(next.data.currentIndex).toBe(1);
    expect(next.data.questionStartedAt).toBe(
      new Date(nextRevealAt).toISOString(),
    );
    expect(next.data.deadlineAt).toBe(
      new Date(nextRevealAt + DURATION).toISOString(),
    );
    expect(next.data.canEndQuestion).toBe(false);

    // 刷新（再次读取完整视图）不重置揭题时刻。
    test.clock.set(nextRevealAt - 3_000);
    const refreshed = (await getSession(
      p1.client,
      fixture.code,
    )) as SessionPlayerView;
    expect(refreshed.questionStartedAt).toBe(
      new Date(nextRevealAt).toISOString(),
    );
    const secondRead = await getSession(p1.client, fixture.code);
    expect(secondRead.questionStartedAt).toBe(
      new Date(nextRevealAt).toISOString(),
    );

    // 准备期晚加入的玩家拿到同一绝对时刻，且不额外等待。
    const late = await createPlayerClient(test.app, '准备期晚加入');
    const joined = await joinGame(late.client, fixture.code);
    expect(joined.questionStartedAt).toBe(new Date(nextRevealAt).toISOString());
    expect(joined.deadlineAt).toBe(
      new Date(nextRevealAt + DURATION).toISOString(),
    );
    const lateEarly = await submitAnswer(
      late.client,
      fixture.code,
      fixture.questionIds[1]!,
      fixture.answers[1]!,
    );
    expect(lateEarly.status).toBe(409);
    expect(errorOf(lateEarly).code).toBe('question_not_started');

    test.clock.set(nextRevealAt);
    const lateNow = await submitAnswer(
      late.client,
      fixture.code,
      fixture.questionIds[1]!,
      fixture.answers[1]!,
    );
    expect(lateNow.status).toBe(200);
  });

  it('start 幂等重放不重置揭题时间，SSE 摘要不泄露题目内容', async () => {
    const fixture = await createRevealFixture(test);
    const roomRow = test.context.services.rooms.getByJoinCode(fixture.code);
    const events: unknown[] = [];
    const unsubscribe = test.context.services.hub.subscribe(
      roomRow.id,
      (name, payload) => {
        if (name === 'room-state') events.push(payload);
      },
    );

    const actionAt = test.clock.now();
    const revealAt = actionAt + REVEAL;
    const first = await rawStart(fixture, 'reveal-start-key-0001');
    expect(first.status).toBe(200);
    unsubscribe();
    expect(events).toHaveLength(1);
    const summary = events[0] as RoomStateEvent;
    expect(summary.session?.phase).toBe('answering');
    const serialized = JSON.stringify(summary);
    expect(serialized).not.toMatch(
      /"answer"|"lat"|"lng"|"description"|"imageUrl"|"locationName"|"questionStartedAt"|"deadlineAt"/,
    );

    test.clock.advance(1_000);
    const replay = await rawStart(fixture, 'reveal-start-key-0001');
    expect(replay.status).toBe(200);
    expect(replay.data.phaseVersion).toBe(first.data.phaseVersion);
    expect(replay.data.questionStartedAt).toBe(
      new Date(revealAt).toISOString(),
    );
    expect(replay.data.deadlineAt).toBe(
      new Date(revealAt + DURATION).toISOString(),
    );

    // 揭题前定时结算不会提前结束本题。
    expect(test.context.services.sessions.settleExpiredSessions()).toBe(0);
    const beforeReveal = await getSession(fixture.host, fixture.code);
    expect(beforeReveal.phase).toBe('answering');
  });

  it('进程重启后从数据库恢复同一揭题时刻，不重新等 5 秒', async () => {
    const first = await startTestApp();
    try {
      const fixture = await createRevealFixture(first);
      const actionAt = first.clock.now();
      const revealAt = actionAt + REVEAL;
      const started = await rawStart(fixture);
      expect(started.status).toBe(200);
      const sessionId = started.data.id;
      const dir = first.dir;
      await first.close();

      // 模拟重启：同一 DATABASE_PATH / STORAGE_DIR，新进程时钟稍晚。
      const second = await startTestApp({
        dir,
        clock: createTestClock(actionAt + 1_000),
      });
      try {
        const row = second.db.db
          .select()
          .from(gameSessions)
          .where(eq(gameSessions.id, sessionId))
          .get();
        expect(row?.questionStartedAt).toBe(revealAt);
        expect(row?.deadlineAt).toBe(revealAt + DURATION);

        // 重启后恢复检查点不会提前结算准备期的题。
        expect(second.context.services.sessions.settleExpiredSessions()).toBe(
          0,
        );

        // 重启后过了揭题时刻即可提交，无需再等一轮 5 秒。
        second.clock.set(revealAt);
        const player = await createPlayerClient(second.app, '重启后玩家');
        const joined = await joinGame(player.client, fixture.code);
        expect(joined.questionStartedAt).toBe(new Date(revealAt).toISOString());
        const submitted = await submitAnswer(
          player.client,
          fixture.code,
          fixture.questionIds[0]!,
          fixture.answers[0]!,
        );
        expect(submitted.status).toBe(200);
      } finally {
        await second.cleanup();
      }
    } catch (error) {
      await first.cleanup();
      throw error;
    }
  });
});
