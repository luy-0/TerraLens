import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  createPlayerClient,
  createReadyQuestion,
  createRoom,
  createSession,
  endQuestion,
  errorOf,
  finishSession,
  getAdminRoom,
  makeImageBuffer,
  setupRoom,
  startSession,
  startTestApp,
  TestClient,
  uploadImage,
  type TestApp,
} from './helpers.js';
import type {
  QuestionAdmin,
  QuestionListResponse,
  SessionAdminView,
} from '@terralens/contracts';

describe('question lifecycle, readiness, ordering and locking', () => {
  let test: TestApp;
  beforeAll(async () => {
    test = await startTestApp();
  });
  afterAll(async () => {
    await test.cleanup();
  });

  it('enforces readiness and downgrades edited ready questions to draft', async () => {
    const host = new TestClient(test.app);
    const room = await createRoom(host);
    const code = room.room.joinCode;

    const empty = await host.request<QuestionAdmin>(
      'POST',
      `/api/rooms/${code}/questions`,
      { json: {} },
    );
    expect(empty.status).toBe(201);
    expect(empty.data.status).toBe('empty');
    expect(empty.data.readiness).toEqual({
      isReady: false,
      missing: ['image', 'locationName', 'answer'],
    });

    const uploaded = await uploadImage(
      host,
      code,
      await makeImageBuffer({ width: 80, height: 60 }),
    );
    expect(uploaded.status).toBe(201);
    const imageId = (uploaded.data as { image: { id: string } }).image.id;
    const draft = await host.request<QuestionAdmin>(
      'POST',
      `/api/rooms/${code}/questions`,
      { json: { imageId } },
    );
    expect(draft.status).toBe(201);
    expect(draft.data.status).toBe('draft');
    expect(draft.data.description).toBe('');
    expect(draft.data.readiness).toEqual({
      isReady: false,
      missing: ['locationName', 'answer'],
    });

    const incomplete = await host.request(
      'PATCH',
      `/api/rooms/${code}/questions/${draft.data.id}`,
      { json: { status: 'ready' } },
    );
    expect(incomplete.status).toBe(422);
    expect(errorOf(incomplete).code).toBe('incomplete_question');

    const ready = await host.request<QuestionAdmin>(
      'PATCH',
      `/api/rooms/${code}/questions/${draft.data.id}`,
      {
        json: {
          locationName: '上海外滩',
          answer: { lat: 31.2304, lng: 121.4737 },
          status: 'ready',
        },
      },
    );
    expect(ready.status).toBe(200);
    expect(ready.data.status).toBe('ready');
    // 地点简介为空不影响就绪；就绪只要求图片、地点名称与答案坐标。
    expect(ready.data.description).toBe('');
    expect(ready.data.readiness).toEqual({ isReady: true, missing: [] });

    const edited = await host.request<QuestionAdmin>(
      'PATCH',
      `/api/rooms/${code}/questions/${draft.data.id}`,
      { json: { locationName: '上海外滩（改名）' } },
    );
    expect(edited.status).toBe(200);
    expect(edited.data.status).toBe('draft');
    expect(edited.data.readiness.isReady).toBe(true);

    const reconfirmed = await host.request<QuestionAdmin>(
      'PATCH',
      `/api/rooms/${code}/questions/${draft.data.id}`,
      { json: { status: 'ready' } },
    );
    expect(reconfirmed.status).toBe(200);
    expect(reconfirmed.data.status).toBe('ready');

    const missingFields = await host.request(
      'POST',
      `/api/rooms/${code}/questions`,
      { json: { status: 'ready' } },
    );
    expect(missingFields.status).toBe(422);
    expect(errorOf(missingFields).code).toBe('incomplete_question');
  });

  it('validates question ordering and deletes only unused questions', async () => {
    const host = new TestClient(test.app);
    const room = await createRoom(host);
    const code = room.room.joinCode;
    const q1 = await createReadyQuestion(host, code, {
      answer: { lat: 31.2, lng: 121.4 },
    });
    const q2 = await createReadyQuestion(host, code, {
      answer: { lat: 30.2, lng: 120.4 },
    });
    const q3 = await createReadyQuestion(host, code, {
      answer: { lat: 29.2, lng: 119.4 },
    });

    const duplicate = await host.request(
      'PUT',
      `/api/rooms/${code}/questions/order`,
      { json: { questionIds: [q1.question.id, q1.question.id] } },
    );
    expect(duplicate.status).toBe(400);

    const otherHost = new TestClient(test.app);
    const otherRoom = await createRoom(otherHost);
    const foreignQuestion = await createReadyQuestion(
      otherHost,
      otherRoom.room.joinCode,
      { answer: { lat: 1, lng: 1 } },
    );
    const foreign = await host.request(
      'PUT',
      `/api/rooms/${code}/questions/order`,
      { json: { questionIds: [q1.question.id, foreignQuestion.question.id] } },
    );
    expect(foreign.status).toBe(400);
    expect(errorOf(foreign).code).toBe('validation_error');

    const valid = await host.request(
      'PUT',
      `/api/rooms/${code}/questions/order`,
      { json: { questionIds: [q2.question.id, q1.question.id] } },
    );
    expect(valid.status).toBe(200);
    expect((valid.data as { questionIds: string[] }).questionIds).toEqual([
      q2.question.id,
      q1.question.id,
    ]);

    const deleted = await host.request(
      'DELETE',
      `/api/rooms/${code}/questions/${q3.question.id}`,
    );
    expect(deleted.status).toBe(204);
    const list = await host.request<QuestionListResponse>(
      'GET',
      `/api/rooms/${code}/questions`,
    );
    expect(list.data.questions.map((question) => question.id)).not.toContain(
      q3.question.id,
    );
    expect(list.data.orderedQuestionIds).toEqual([
      q2.question.id,
      q1.question.id,
    ]);

    const player = await createPlayerClient(test.app);
    const forbidden = await player.client.request(
      'GET',
      `/api/rooms/${code}/questions`,
    );
    expect(forbidden.status).toBe(401);
    expect(errorOf(forbidden).code).toBe('admin_required');
  });

  it('syncs waiting sessions and locks settings, order and used questions while running', async () => {
    const host = new TestClient(test.app);
    const room = await createRoom(host, {
      answerDurationSeconds: 10,
    });
    const code = room.room.joinCode;
    const q1 = await createReadyQuestion(host, code, {
      answer: { lat: 31.2, lng: 121.4 },
    });
    await host.request('PUT', `/api/rooms/${code}/questions/order`, {
      json: { questionIds: [q1.question.id] },
    });
    const waiting = await createSession(host, code);
    expect(waiting.phaseVersion).toBe(0);
    expect(waiting.questionCount).toBe(1);

    const q2 = await createReadyQuestion(host, code, {
      answer: { lat: 30.2, lng: 120.4 },
    });
    const q4 = await createReadyQuestion(host, code, {
      answer: { lat: 28.2, lng: 118.4 },
    });
    const order = await host.request('PUT', `/api/rooms/${code}/questions/order`, {
      json: { questionIds: [q1.question.id, q2.question.id] },
    });
    expect(order.status).toBe(200);
    const settings = await host.request(
      'PATCH',
      `/api/rooms/${code}/settings`,
      { json: { answerDurationSeconds: 15 } },
    );
    expect(settings.status).toBe(200);
    const synced = await host.request<SessionAdminView>(
      'GET',
      `/api/rooms/${code}/session`,
    );
    expect(synced.data.questionCount).toBe(2);
    expect(synced.data.settings.answerDurationSeconds).toBe(15);
    expect(synced.data.phaseVersion).toBeGreaterThan(0);

    const started = await startSession(
      host,
      code,
      waiting.id,
      synced.data.phaseVersion,
    );
    expect(started.phase).toBe('answering');

    const locked = await host.request(
      'PATCH',
      `/api/rooms/${code}/questions/${q1.question.id}`,
      { json: { locationName: '不应生效' } },
    );
    expect(locked.status).toBe(409);
    expect(errorOf(locked).code).toBe('question_locked');

    const unusedUpdate = await host.request<QuestionAdmin>(
      'PATCH',
      `/api/rooms/${code}/questions/${q4.question.id}`,
      { json: { locationName: '未使用题目可改' } },
    );
    expect(unusedUpdate.status).toBe(200);
    expect(unusedUpdate.data.locationName).toBe('未使用题目可改');

    const settingsLocked = await host.request(
      'PATCH',
      `/api/rooms/${code}/settings`,
      { json: { answerDurationSeconds: 20 } },
    );
    expect(settingsLocked.status).toBe(409);
    expect(errorOf(settingsLocked).code).toBe('room_locked');

    const orderLocked = await host.request(
      'PUT',
      `/api/rooms/${code}/questions/order`,
      { json: { questionIds: [q2.question.id, q1.question.id] } },
    );
    expect(orderLocked.status).toBe(409);
    expect(errorOf(orderLocked).code).toBe('room_locked');

    const usedDelete = await host.request(
      'DELETE',
      `/api/rooms/${code}/questions/${q1.question.id}`,
    );
    expect(usedDelete.status).toBe(409);
    expect(errorOf(usedDelete).code).toBe('question_in_use');

    const unusedDelete = await host.request(
      'DELETE',
      `/api/rooms/${code}/questions/${q4.question.id}`,
    );
    expect(unusedDelete.status).toBe(204);
  });

  it('keeps questions used by finished sessions for history', async () => {
    const fixture = await setupRoom(test.app, { questionCount: 1 });
    const session = await createSession(fixture.host, fixture.joinCode);
    const started = await startSession(
      fixture.host,
      fixture.joinCode,
      session.id,
      session.phaseVersion,
    );
    const ended = await endQuestion(
      fixture.host,
      fixture.joinCode,
      session.id,
      started.phaseVersion,
    );
    expect(ended.status).toBe(200);
    const finished = await finishSession(
      fixture.host,
      fixture.joinCode,
      session.id,
      (ended.data as SessionAdminView).phaseVersion,
    );
    expect(finished.status).toBe(200);
    const deleted = await fixture.host.request(
      'DELETE',
      `/api/rooms/${fixture.joinCode}/questions/${fixture.questionIds[0]}`,
    );
    expect(deleted.status).toBe(409);
    expect(errorOf(deleted).code).toBe('question_in_use');
  });

  it('copies settings, order and current question content without history', async () => {
    const host = new TestClient(test.app);
    const source = await createRoom(host, {
      answerDurationSeconds: 30,
    });
    const code = source.room.joinCode;
    const q1 = await createReadyQuestion(host, code, {
      answer: { lat: 31.2, lng: 121.4 },
      locationName: '源地点一',
    });
    const q2 = await createReadyQuestion(host, code, {
      answer: { lat: 30.2, lng: 120.4 },
      locationName: '源地点二',
    });
    await host.request('PUT', `/api/rooms/${code}/questions/order`, {
      json: { questionIds: [q1.question.id, q2.question.id] },
    });
    await createSession(host, code);

    const copied = await host.request<{
      room: { joinCode: string; settings: unknown; questionIds: string[] };
      managementKey: string;
    }>('POST', `/api/rooms/${code}/copy`, { json: {} });
    expect(copied.status).toBe(201);
    const newCode = copied.data.room.joinCode;
    expect(newCode).not.toBe(code);
    expect(copied.data.managementKey).not.toBe(source.managementKey);
    expect(copied.data.room.settings).toEqual(source.room.settings);
    expect(copied.data.room.questionIds).toHaveLength(2);
    expect(copied.data.room.questionIds).not.toEqual([
      q1.question.id,
      q2.question.id,
    ]);

    const newQuestions = await host.request<QuestionListResponse>(
      'GET',
      `/api/rooms/${newCode}/questions`,
    );
    expect(newQuestions.status).toBe(200);
    expect(newQuestions.data.questions).toHaveLength(2);
    const newQ1 = newQuestions.data.questions.find(
      (question) => question.locationName === '源地点一',
    );
    expect(newQ1).toBeDefined();
    expect(newQ1?.imageId).toBe(q1.imageId);
    expect(newQ1?.id).not.toBe(q1.question.id);

    const newAdmin = await getAdminRoom(host, newCode);
    expect(newAdmin.activeSessionId).toBeNull();

    const editCopy = await host.request(
      'PATCH',
      `/api/rooms/${newCode}/questions/${newQ1?.id}`,
      { json: { locationName: '副本地点改名' } },
    );
    expect(editCopy.status).toBe(200);

    const sourceClient = new TestClient(test.app);
    const login = await sourceClient.request(
      'POST',
      `/api/rooms/${code}/admin/session`,
      { json: { managementKey: source.managementKey } },
    );
    expect(login.status).toBe(200);
    const sourceQuestions = await sourceClient.request<QuestionListResponse>(
      'GET',
      `/api/rooms/${code}/questions`,
    );
    const sourceQ1 = sourceQuestions.data.questions.find(
      (question) => question.id === q1.question.id,
    );
    expect(sourceQ1?.locationName).toBe('源地点一');
    const sourceAdmin = await getAdminRoom(sourceClient, code);
    expect(sourceAdmin.activeSessionId).not.toBeNull();
  });

  it('rejects referencing an image owned by another room', async () => {
    const hostA = new TestClient(test.app);
    const roomA = await createRoom(hostA);
    const uploaded = await uploadImage(
      hostA,
      roomA.room.joinCode,
      await makeImageBuffer({ width: 40, height: 40 }),
    );
    const imageId = (uploaded.data as { image: { id: string } }).image.id;
    const hostB = new TestClient(test.app);
    const roomB = await createRoom(hostB);
    const response = await hostB.request(
      'POST',
      `/api/rooms/${roomB.room.joinCode}/questions`,
      { json: { imageId } },
    );
    expect(response.status).toBe(400);
    expect(errorOf(response).code).toBe('validation_error');
  });
});
