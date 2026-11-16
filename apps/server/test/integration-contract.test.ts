import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type {
  OwnSubmission,
  QuestionAdmin,
  QuestionResultResponse,
  SessionAdminView,
  SessionPlayerView,
} from '@terralens/contracts';
import {
  createPlayerClient,
  createReadyQuestion,
  createRoom,
  createSession,
  endQuestion,
  errorOf,
  getSession,
  joinGame,
  setupRoom,
  startSession,
  startTestApp,
  submitAnswer,
  TestClient,
  type TestApp,
} from './helpers.js';

describe('ADR integration at HTTP boundary', () => {
  let test: TestApp;
  beforeAll(async () => {
    test = await startTestApp();
  });
  afterAll(async () => {
    await test.cleanup();
  });

  it('reveals location description only in results, hides notes, and restores only my submission', async () => {
    const host = new TestClient(test.app);
    const room = await createRoom(host, {
      answerDurationSeconds: 10,
    });
    const code = room.room.joinCode;
    const created = await createReadyQuestion(host, code, {
      answer: { lat: 31.2304, lng: 121.4737 },
      locationName: '公开地点名称',
      description: '玩家可见的公开说明-v1',
      notes: 'HOST-INTERNAL-NOTES',
    });
    expect(created.question.description).toBe('玩家可见的公开说明-v1');
    expect(created.question.notes).toBe('HOST-INTERNAL-NOTES');

    const listed = await host.request<{ questions: QuestionAdmin[] }>(
      'GET',
      `/api/rooms/${code}/questions`,
    );
    expect(listed.data.questions[0]?.description).toBe('玩家可见的公开说明-v1');
    expect(listed.data.questions[0]?.notes).toBe('HOST-INTERNAL-NOTES');

    const order = await host.request('PUT', `/api/rooms/${code}/questions/order`, {
      json: { questionIds: [created.question.id] },
    });
    expect(order.status).toBe(200);

    const p1 = await createPlayerClient(test.app, '提交者');
    const p2 = await createPlayerClient(test.app, '旁观者');
    const session = await createSession(host, code);
    await joinGame(p1.client, code);
    await joinGame(p2.client, code);
    const started = await startSession(
      host,
      code,
      session.id,
      session.phaseVersion,
    );

    const initialP1 = (await getSession(p1.client, code)) as SessionPlayerView;
    expect(initialP1.currentQuestion?.description).toBe('');
    expect(initialP1.currentQuestion).not.toHaveProperty('notes');
    expect(initialP1.me.submission).toBeNull();
    const initialP1Serialized = JSON.stringify(initialP1);
    expect(initialP1Serialized).not.toContain('玩家可见的公开说明-v1');
    expect(initialP1Serialized).not.toContain('HOST-INTERNAL-NOTES');

    const answerA = { lat: 10.1111, lng: 20.2222 };
    const answerB = { lat: 30.3333, lng: 40.4444 };
    const first = await submitAnswer(
      p1.client,
      code,
      created.question.id,
      answerA,
    );
    expect(first.status).toBe(200);
    const firstSubmission = (first.data as { submission: OwnSubmission })
      .submission;
    expect(firstSubmission).toMatchObject({ ...answerA, revision: 1 });

    const afterA = (await getSession(p1.client, code)) as SessionPlayerView;
    expect(afterA.me.submission).toMatchObject({ ...answerA, revision: 1 });

    const p2View = (await getSession(p2.client, code)) as SessionPlayerView;
    expect(p2View.me.submission).toBeNull();
    const p2Serialized = JSON.stringify(p2View);
    expect(p2Serialized).not.toContain(String(answerA.lat));
    expect(p2Serialized).not.toContain(String(answerA.lng));
    expect(p2Serialized).not.toContain('HOST-INTERNAL-NOTES');

    test.clock.advance(1_000);
    const second = await submitAnswer(
      p1.client,
      code,
      created.question.id,
      answerB,
    );
    expect(second.status).toBe(200);
    const secondView = (await getSession(p1.client, code)) as SessionPlayerView;
    expect(secondView.me.submission).toMatchObject({
      ...answerB,
      revision: 2,
    });
    expect(secondView.currentQuestion?.answer).toBeNull();
    expect(secondView.currentQuestion?.locationName).toBeNull();

    const p2AfterB = (await getSession(p2.client, code)) as SessionPlayerView;
    expect(p2AfterB.me.submission).toBeNull();
    expect(JSON.stringify(p2AfterB)).not.toContain(String(answerB.lat));

    const ended = await endQuestion(
      host,
      code,
      session.id,
      started.phaseVersion,
    );
    expect(ended.status).toBe(200);
    const results = await p1.client.request<QuestionResultResponse>(
      'GET',
      `/api/rooms/${code}/session/results`,
    );
    expect(results.status).toBe(200);
    expect(results.data.question.description).toBe(
      '玩家可见的公开说明-v1',
    );
    expect(results.data.question).not.toHaveProperty('notes');
    expect(results.data.question.locationName).toBe('公开地点名称');
    expect(JSON.stringify(results.data)).not.toContain('HOST-INTERNAL-NOTES');
    expect(results.data.submissions[0]?.answer).toMatchObject(answerB);
    expect((ended.data as SessionAdminView).currentQuestion?.description).toBe(
      '玩家可见的公开说明-v1',
    );
  });

  it('allows an admin of room A to play as a player in room B only', async () => {
    const hostA = new TestClient(test.app);
    await hostA.request('GET', '/api/player');
    const roomA = await createRoom(hostA);
    await createSession(hostA, roomA.room.joinCode);
    const sameRoom = await hostA.request(
      'POST',
      `/api/rooms/${roomA.room.joinCode}/join`,
      { json: {} },
    );
    expect(sameRoom.status).toBe(403);
    expect(errorOf(sameRoom).code).toBe('host_cannot_play');

    const hostB = new TestClient(test.app);
    const roomB = await createRoom(hostB);
    await createSession(hostB, roomB.room.joinCode);
    const otherRoom = await hostA.request<{ role: string; me: unknown }>(
      'POST',
      `/api/rooms/${roomB.room.joinCode}/join`,
      { json: {} },
    );
    expect(otherRoom.status).toBe(200);
    expect(otherRoom.data.role).toBe('player');
    expect(hostA.cookie('tl_player')).toBeTruthy();

    const viewB = (await getSession(hostA, roomB.room.joinCode)) as SessionPlayerView;
    expect(viewB.role).toBe('player');
    expect(viewB.me.nickname.length).toBeGreaterThan(0);

    const fixture = await setupRoom(test.app, { questionCount: 1 });
    const hostC = new TestClient(test.app);
    const roomC = await createRoom(hostC);
    const sessionC = await createSession(hostC, roomC.room.joinCode);
    expect(sessionC.phase).toBe('waiting');
    expect(fixture.joinCode).not.toBe(roomC.room.joinCode);
  });
});
