import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import type { HistoryDetailResponse, RoomAdminView, SessionAdminView } from '@terralens/contracts';
import {
  createPlayerClient,
  createReadyQuestion,
  createRoom,
  createSession,
  endQuestion,
  errorOf,
  finishSession,
  joinGame,
  makeImageBuffer,
  nextQuestion,
  setupRoom,
  startSession,
  startTestApp,
  submitAnswer,
  TestClient,
  uploadImage,
  type TestApp,
} from './helpers.js';
import { gameSessions, questions, rooms } from '../src/db/schema.js';
import { newEntityId } from '../src/lib/ids.js';

const MIGRATION_FILE = fileURLToPath(
  new URL('../drizzle/0003_drop_settings_question_count.sql', import.meta.url),
);

async function applyDropQuestionCountMigration(test: TestApp): Promise<void> {
  const sqlText = await readFile(MIGRATION_FILE, 'utf8');
  for (const statement of sqlText.split('--> statement-breakpoint')) {
    const trimmed = statement.trim();
    if (trimmed.length > 0) test.db.sqlite.exec(trimmed);
  }
}

describe('题数由有序选题列表派生', () => {
  let test: TestApp;
  beforeAll(async () => {
    test = await startTestApp();
  });
  afterAll(async () => {
    await test.cleanup();
  });

  it('新房间没有默认题数，设置里也不再包含 questionCount', async () => {
    const host = new TestClient(test.app);
    const created = await createRoom(host);
    expect(created.room.settings).toEqual({
      scoreDecayMeters: 10_000_000,
      answerDurationSeconds: 60,
      enableCitySearch: false,
      enablePreciseSearch: false,
    });
    expect(created.room.questionCount).toBe(0);
    expect(created.room.questionIds).toEqual([]);
    expect(created.room).not.toHaveProperty('settings.questionCount');
  });

  it('1 题可以开始；未选中的就绪题与草稿不会进入赛次', async () => {
    const host = new TestClient(test.app);
    const created = await createRoom(host);
    const code = created.room.joinCode;
    const selected = await createReadyQuestion(host, code, {
      answer: { lat: 31.23, lng: 121.47 },
      locationName: '已选题目',
    });
    const unselectedReady = await createReadyQuestion(host, code, {
      answer: { lat: 30.1, lng: 120.1 },
      locationName: '未选就绪题',
    });
    const draft = await host.request<{ id: string }>(
      'POST',
      `/api/rooms/${code}/questions`,
      { json: { locationName: '未选草稿', status: 'draft' } },
    );
    expect(draft.status).toBe(201);
    const order = await host.request('PUT', `/api/rooms/${code}/questions/order`, {
      json: { questionIds: [selected.question.id] },
    });
    expect(order.status).toBe(200);

    const admin = await host.request<RoomAdminView>(
      'GET',
      `/api/rooms/${code}/admin`,
    );
    expect(admin.data.questionIds).toEqual([selected.question.id]);
    expect(admin.data.questionCount).toBe(1);
    expect(admin.data.readyQuestionCount).toBe(1);
    // 未选题目仍保留在房间题目列表中，没有被静默删除。
    const list = await host.request<{ questions: Array<{ id: string }> }>(
      'GET',
      `/api/rooms/${code}/questions`,
    );
    const listedIds = list.data.questions.map((question) => question.id);
    expect(listedIds).toContain(unselectedReady.question.id);
    expect(listedIds).toContain(draft.data.id);

    const session = await createSession(host, code);
    expect(session.questionCount).toBe(1);
    expect(session.settings).toEqual({
      scoreDecayMeters: 10_000_000,
      answerDurationSeconds: 60,
      enableCitySearch: false,
      enablePreciseSearch: false,
    });
    const started = await startSession(
      host,
      code,
      session.id,
      session.phaseVersion,
    );
    expect(started.phase).toBe('answering');
    expect(started.questionCount).toBe(1);
    expect(started.currentQuestion?.id).toBe(selected.question.id);
    expect(started.isLastQuestion).toBe(true);
  });

  it('0 题不能开始，空选题列表可保存', async () => {
    const host = new TestClient(test.app);
    const created = await createRoom(host);
    const code = created.room.joinCode;
    const order = await host.request('PUT', `/api/rooms/${code}/questions/order`, {
      json: { questionIds: [] },
    });
    expect(order.status).toBe(200);
    const session = await createSession(host, code);
    expect(session.questionCount).toBe(0);
    const started = await host.request(
      'POST',
      `/api/rooms/${code}/sessions/${session.id}/start`,
      { json: { expectedPhaseVersion: session.phaseVersion } },
    );
    expect(started.status).toBe(409);
    expect(errorOf(started).code).toBe('no_questions');
    // 失败不推进阶段。
    const current = await host.request<SessionAdminView>(
      'GET',
      `/api/rooms/${code}/session`,
    );
    expect(current.data.phase).toBe('waiting');
    expect(current.data.phaseVersion).toBe(session.phaseVersion);
  });

  it('超过 100 题不受旧固定配置约束，可保存并开始', async () => {
    const host = new TestClient(test.app);
    const created = await createRoom(host);
    const code = created.room.joinCode;
    const roomRow = test.db.db
      .select()
      .from(rooms)
      .where(eq(rooms.joinCode, code))
      .get();
    if (!roomRow) throw new Error('房间行不存在');
    const uploaded = await uploadImage(host, code, await makeImageBuffer());
    expect(uploaded.status).toBe(201);
    const imageId = uploaded.data.image.id;
    const now = test.clock.now();
    const ids: string[] = [];
    test.db.db.transaction((tx) => {
      for (let index = 0; index < 101; index += 1) {
        const id = newEntityId();
        ids.push(id);
        tx.insert(questions)
          .values({
            id,
            ownerRoomId: roomRow.id,
            imageId,
            status: 'ready',
            locationName: `批量地点 ${index + 1}`,
            description: '',
            answerLat: 30 + index * 0.001,
            answerLng: 120 + index * 0.001,
            notes: '',
            tagsJson: [],
            createdByPlayerId: null,
            createdAt: now,
            updatedAt: now,
          })
          .run();
      }
    });

    const order = await host.request('PUT', `/api/rooms/${code}/questions/order`, {
      json: { questionIds: ids },
    });
    expect(order.status).toBe(200);
    const admin = await host.request<RoomAdminView>(
      'GET',
      `/api/rooms/${code}/admin`,
    );
    expect(admin.data.questionCount).toBe(101);
    expect(admin.data.readyQuestionCount).toBe(101);

    const session = await createSession(host, code);
    const started = await startSession(
      host,
      code,
      session.id,
      session.phaseVersion,
    );
    expect(started.questionCount).toBe(101);
    expect(started.currentQuestion?.id).toBe(ids[0]);
    expect(started.isLastQuestion).toBe(false);
  });

  it('等待阶段列表与时长同步；开始后锁定，且非房主不能修改', async () => {
    const fixture = await setupRoom(test.app, { questionCount: 2 });
    const extra = await createReadyQuestion(fixture.host, fixture.joinCode, {
      answer: { lat: 29.5, lng: 119.5 },
      locationName: '第三题',
    });
    const session = await createSession(fixture.host, fixture.joinCode);
    expect(session.questionCount).toBe(2);

    const reorderWhileWaiting = await fixture.host.request(
      'PUT',
      `/api/rooms/${fixture.joinCode}/questions/order`,
      {
        json: {
          questionIds: [...fixture.questionIds, extra.question.id],
        },
      },
    );
    expect(reorderWhileWaiting.status).toBe(200);
    const patchWhileWaiting = await fixture.host.request(
      'PATCH',
      `/api/rooms/${fixture.joinCode}/settings`,
      { json: { answerDurationSeconds: 30 } },
    );
    expect(patchWhileWaiting.status).toBe(200);

    const synced = await fixture.host.request<SessionAdminView>(
      'GET',
      `/api/rooms/${fixture.joinCode}/session`,
    );
    expect(synced.data.questionCount).toBe(3);
    expect(synced.data.settings).toEqual({
      scoreDecayMeters: 10_000_000,
      answerDurationSeconds: 30,
      enableCitySearch: false,
      enablePreciseSearch: false,
    });

    const started = await startSession(
      fixture.host,
      fixture.joinCode,
      session.id,
      synced.data.phaseVersion,
    );
    expect(started.phase).toBe('answering');

    // 进行中锁定顺序与设置。
    const lockedOrder = await fixture.host.request(
      'PUT',
      `/api/rooms/${fixture.joinCode}/questions/order`,
      { json: { questionIds: [fixture.questionIds[0]] } },
    );
    expect(lockedOrder.status).toBe(409);
    expect(errorOf(lockedOrder).code).toBe('room_locked');
    const lockedSettings = await fixture.host.request(
      'PATCH',
      `/api/rooms/${fixture.joinCode}/settings`,
      { json: { answerDurationSeconds: 45 } },
    );
    expect(lockedSettings.status).toBe(409);
    expect(errorOf(lockedSettings).code).toBe('room_locked');

    // 非房主不能改顺序或设置。
    const player = await createPlayerClient(test.app, '非房主');
    const forbiddenOrder = await player.client.request(
      'PUT',
      `/api/rooms/${fixture.joinCode}/questions/order`,
      { json: { questionIds: [] } },
    );
    expect(forbiddenOrder.status).toBe(401);
    expect(errorOf(forbiddenOrder).code).toBe('admin_required');
    const forbiddenSettings = await player.client.request(
      'PATCH',
      `/api/rooms/${fixture.joinCode}/settings`,
      { json: { answerDurationSeconds: 45 } },
    );
    expect(forbiddenSettings.status).toBe(401);
    expect(errorOf(forbiddenSettings).code).toBe('admin_required');

    // 另一个房间的房主也不能跨房间修改。
    const otherHost = new TestClient(test.app);
    await createRoom(otherHost);
    const crossOrder = await otherHost.request(
      'PUT',
      `/api/rooms/${fixture.joinCode}/questions/order`,
      { json: { questionIds: [] } },
    );
    expect(crossOrder.status).toBe(403);
    expect(errorOf(crossOrder).code).toBe('admin_required');
  });

  it('旧客户端提交 questionCount 被拒绝，不再静默写入设置', async () => {
    const host = new TestClient(test.app);
    const createWithCount = await host.request('POST', '/api/rooms', {
      json: { settings: { questionCount: 5 } },
    });
    expect(createWithCount.status).toBe(400);

    const created = await createRoom(host);
    const patchWithCount = await host.request(
      'PATCH',
      `/api/rooms/${created.room.joinCode}/settings`,
      { json: { questionCount: 3 } },
    );
    expect(patchWithCount.status).toBe(400);
  });

  it('旧存储 settings 含 questionCount 时兼容读取，迁移后历史题列表与成绩不变', async () => {
    const fixture = await setupRoom(test.app, {
      questionCount: 2,
      answerDurationSeconds: 10,
    });
    const code = fixture.joinCode;
    const session = await createSession(fixture.host, code);
    const started = await startSession(
      fixture.host,
      code,
      session.id,
      session.phaseVersion,
    );
    const player = await createPlayerClient(test.app, '历史玩家');
    await joinGame(player.client, code);
    await submitAnswer(
      player.client,
      code,
      started.currentQuestion!.id,
      fixture.answers[0]!,
    );
    const firstResult = await endQuestion(
      fixture.host,
      code,
      started.id,
      started.phaseVersion,
    );
    const second = await nextQuestion(
      fixture.host,
      code,
      started.id,
      firstResult.data.phaseVersion,
    );
    expect(second.status).toBe(200);
    await submitAnswer(
      player.client,
      code,
      second.data.currentQuestion!.id,
      fixture.answers[1]!,
    );
    const secondResult = await endQuestion(
      fixture.host,
      code,
      started.id,
      second.data.phaseVersion,
    );
    const finished = await finishSession(
      fixture.host,
      code,
      started.id,
      secondResult.data.phaseVersion,
    );
    expect(finished.data.phase).toBe('finished');

    const historyBefore = await fixture.host.request<HistoryDetailResponse>(
      'GET',
      `/api/rooms/${code}/history/${started.id}`,
    );
    expect(historyBefore.status).toBe(200);
    const historyQuestionCount = historyBefore.data.session.questionCount;
    const historyRankings = historyBefore.data.rankings;
    const historyQuestions = historyBefore.data.questions;
    expect(historyQuestionCount).toBe(2);

    // 模拟迁移前的旧行：settings JSON 里仍带 questionCount。
    const legacySettings = {
      questionCount: 2,
      answerDurationSeconds: 10,
    };
    test.db.db
      .update(rooms)
      .set({ settingsJson: legacySettings as never })
      .where(eq(rooms.joinCode, code))
      .run();
    test.db.db
      .update(gameSessions)
      .set({ settingsJson: legacySettings as never })
      .where(eq(gameSessions.id, started.id))
      .run();

    // 读取时已兼容清理：响应符合当前契约，不含 questionCount。
    const adminBefore = await fixture.host.request<RoomAdminView>(
      'GET',
      `/api/rooms/${code}/admin`,
    );
    expect(adminBefore.status).toBe(200);
    expect(adminBefore.data.settings).toEqual({
      scoreDecayMeters: 10_000_000,
      answerDurationSeconds: 10,
      enableCitySearch: false,
      enablePreciseSearch: false,
    });
    expect(adminBefore.data.questionCount).toBe(2);
    const sessionBefore = await fixture.host.request<SessionAdminView>(
      'GET',
      `/api/rooms/${code}/session`,
    );
    expect(sessionBefore.data.settings).toEqual({
      scoreDecayMeters: 10_000_000,
      answerDurationSeconds: 10,
      enableCitySearch: false,
      enablePreciseSearch: false,
    });
    expect(sessionBefore.data.questionCount).toBe(2);

    // 历史摘要、逐题内容与已结算成绩保持原样。
    const historyAfterRead = await fixture.host.request<HistoryDetailResponse>(
      'GET',
      `/api/rooms/${code}/history/${started.id}`,
    );
    expect(historyAfterRead.data.session.questionCount).toBe(historyQuestionCount);
    expect(historyAfterRead.data.rankings).toEqual(historyRankings);
    expect(historyAfterRead.data.questions).toEqual(historyQuestions);

    // 执行正式迁移 SQL：数据库 JSON 中的遗留字段被移除。
    await applyDropQuestionCountMigration(test);
    const roomJson = test.db.sqlite
      .prepare('select settings_json as json from rooms where join_code = ?')
      .get(code) as { json: string };
    expect(JSON.parse(roomJson.json)).toEqual({ answerDurationSeconds: 10 });
    const sessionJson = test.db.sqlite
      .prepare('select settings_json as json from game_sessions where id = ?')
      .get(started.id) as { json: string };
    expect(JSON.parse(sessionJson.json)).toEqual({ answerDurationSeconds: 10 });

    // 迁移后历史与成绩仍不变。
    const historyAfterMigration = await fixture.host.request<HistoryDetailResponse>(
      'GET',
      `/api/rooms/${code}/history/${started.id}`,
    );
    expect(historyAfterMigration.data.session.questionCount).toBe(
      historyQuestionCount,
    );
    expect(historyAfterMigration.data.rankings).toEqual(historyRankings);
    expect(historyAfterMigration.data.questions).toEqual(historyQuestions);
  });

  it('旧存储把 questionCount 设为 5 但列表只有 1 题时，按列表 1 题开始', async () => {
    const host = new TestClient(test.app);
    const created = await createRoom(host);
    const code = created.room.joinCode;
    const question = await createReadyQuestion(host, code, {
      answer: { lat: 28.2, lng: 112.9 },
      locationName: '唯一题目',
    });
    await host.request('PUT', `/api/rooms/${code}/questions/order`, {
      json: { questionIds: [question.question.id] },
    });
    // 模拟旧数据库直接写入 5 题计划，新实现必须忽略它，只按列表开赛。
    test.db.db
      .update(rooms)
      .set({
        settingsJson: {
          questionCount: 5,
          answerDurationSeconds: 20,
        } as never,
      })
      .where(eq(rooms.joinCode, code))
      .run();

    const session = await createSession(host, code);
    expect(session.questionCount).toBe(1);
    expect(session.settings).toEqual({
      scoreDecayMeters: 10_000_000,
      answerDurationSeconds: 20,
      enableCitySearch: false,
      enablePreciseSearch: false,
    });
    const started = await startSession(
      host,
      code,
      session.id,
      session.phaseVersion,
    );
    expect(started.questionCount).toBe(1);
    expect(started.currentQuestion?.id).toBe(question.question.id);
    expect(started.isLastQuestion).toBe(true);
  });
});
