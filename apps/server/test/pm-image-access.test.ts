import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type {
  CopyRoomResponse,
  QuestionListResponse,
} from '@terralens/contracts';
import {
  createPlayerClient,
  createReadyQuestion,
  createRoom,
  createSession,
  endQuestion,
  finishSession,
  joinGame,
  loginAdmin,
  makeImageBuffer,
  nextQuestion,
  startSession,
  startTestApp,
  TestClient,
  type TestApp,
  type TestResponse,
} from './helpers.js';

/**
 * 图片访问授权审计（黑盒 HTTP）。
 *
 * 依据 PM 本轮决定：资源 ID 不可猜只是辅助，服务端必须按
 * 「房间授权 + 赛次公开进度」判断；失败用 403/404 均可，不锁定具体错误码。
 * 这里全部通过真实 Fastify app（helpers.startTestApp -> buildApp）、真实临时
 * SQLite 和真实图片上传构造，不使用缓存或前端状态。
 */

function expectImageOk(response: TestResponse, label: string): void {
  expect(response.status, `${label}: 应可读取图片`).toBe(200);
  expect(
    String(response.headers['content-type'] ?? ''),
    `${label}: 应返回图片内容`,
  ).toContain('image/webp');
  expect(Buffer.isBuffer(response.data), `${label}: 应为二进制图片`).toBe(true);
}

function expectDenied(response: TestResponse, label: string): void {
  // PM 明确允许 403 或 404，不锁定实现选择的错误码。
  expect(
    [403, 404],
    `${label}: 应拒绝读取，实际 ${response.status}`,
  ).toContain(response.status);
  expect(
    String(response.headers['content-type'] ?? ''),
    `${label}: 拒绝响应不应是图片`,
  ).not.toContain('image/');
}

async function addReadyQuestion(
  host: TestClient,
  joinCode: string,
  index: number,
  color: { r: number; g: number; b: number },
) {
  return createReadyQuestion(host, joinCode, {
    answer: { lat: 31.2 + index * 0.1, lng: 121.4 + index * 0.1 },
    locationName: `图片授权地点 ${index + 1}`,
    imageBuffer: await makeImageBuffer({ color }),
  });
}

async function setQuestionOrder(
  host: TestClient,
  joinCode: string,
  questionIds: string[],
): Promise<void> {
  const response = await host.request(
    'PUT',
    `/api/rooms/${joinCode}/questions/order`,
    { json: { questionIds } },
  );
  if (response.status !== 200) {
    throw new Error(
      `设置题目顺序失败: ${response.status} ${JSON.stringify(response.data)}`,
    );
  }
}

describe('图片访问授权（HTTP + 真实图片）', () => {
  let test: TestApp;

  beforeAll(async () => {
    test = await startTestApp();
  });

  afterAll(async () => {
    await test.cleanup();
  });

  it('房主可读本房间准备图；无关房主、未加入玩家、等待阶段玩家不可读', async () => {
    const hostA = new TestClient(test.app);
    const roomA = await createRoom(hostA, {
      questionCount: 1,
      answerDurationSeconds: 10,
    });
    const codeA = roomA.room.joinCode;
    const prepared = await addReadyQuestion(hostA, codeA, 0, {
      r: 10,
      g: 120,
      b: 80,
    });
    await setQuestionOrder(hostA, codeA, [prepared.question.id]);
    const preparedUrl = prepared.question.imageUrl!;

    // 正例：本房间房主可以读自己房间的准备图。
    expectImageOk(await hostA.request('GET', preparedUrl), '本房间房主准备图');

    // 反例：另一个有效房间的管理员不能跨房间读。
    const hostB = new TestClient(test.app);
    const roomB = await createRoom(hostB, {
      questionCount: 1,
      answerDurationSeconds: 10,
    });
    const roomBQuestion = await addReadyQuestion(hostB, roomB.room.joinCode, 0, {
      r: 200,
      g: 40,
      b: 40,
    });
    // 先证明 B 的 admin cookie 本身有效。
    expectImageOk(
      await hostB.request('GET', roomBQuestion.question.imageUrl!),
      'B 房主自己的准备图',
    );
    expectDenied(
      await hostB.request('GET', preparedUrl),
      '无关房间管理员读 A 图',
    );

    // 反例：已经建立玩家身份的浏览器，但尚未加入该房间赛次。
    const notJoined = await createPlayerClient(test.app, '未加入玩家');
    expect(notJoined.client.cookie('tl_player')).toBeTruthy();
    expectDenied(
      await notJoined.client.request('GET', preparedUrl),
      '已建立玩家身份但未加入',
    );

    // 反例：已加入当前房间，但赛次仍在 waiting，题目尚未出题。
    const waitingPlayer = await createPlayerClient(test.app, '等待阶段玩家');
    await createSession(hostA, codeA);
    // 赛次已存在但仍在 waiting，未加入者同样不能读。
    expectDenied(
      await notJoined.client.request('GET', preparedUrl),
      'waiting 阶段未加入玩家读图',
    );
    await joinGame(waitingPlayer.client, codeA);
    expectDenied(
      await waitingPlayer.client.request('GET', preparedUrl),
      '等待阶段未出题图片',
    );
  });

  it('答题阶段只读当前与已公开图，不能读下一题/未来题图片', async () => {
    const host = new TestClient(test.app);
    const room = await createRoom(host, {
      questionCount: 3,
      answerDurationSeconds: 10,
    });
    const code = room.room.joinCode;
    const q1 = await addReadyQuestion(host, code, 0, { r: 10, g: 10, b: 180 });
    const q2 = await addReadyQuestion(host, code, 1, { r: 10, g: 180, b: 10 });
    const q3 = await addReadyQuestion(host, code, 2, { r: 180, g: 10, b: 10 });
    await setQuestionOrder(host, code, [
      q1.question.id,
      q2.question.id,
      q3.question.id,
    ]);
    const u1 = q1.question.imageUrl!;
    const u2 = q2.question.imageUrl!;
    const u3 = q3.question.imageUrl!;

    const player = await createPlayerClient(test.app, '答题玩家');
    const session = await createSession(host, code);
    await joinGame(player.client, code);
    const started = await startSession(
      host,
      code,
      session.id,
      session.phaseVersion,
    );
    expect(started.phase).toBe('answering');
    expect(started.currentQuestion?.id).toBe(q1.question.id);

    // 已建立玩家身份但未加入当前赛次：即使赛次已在答题，也不能读当前题图。
    const outsider = await createPlayerClient(test.app, '答题期未加入玩家');
    expectDenied(
      await outsider.client.request('GET', u1),
      '答题期未加入玩家读当前 Q1',
    );

    // 第 1 题答题中：只有当前 Q1 可读，Q2/Q3 都是未来题。
    expectImageOk(await player.client.request('GET', u1), 'Q1 当前图');
    expectDenied(await player.client.request('GET', u2), 'Q1 答题时下一题 Q2');
    expectDenied(await player.client.request('GET', u3), 'Q1 答题时未来题 Q3');

    // 第 1 题结果：当前 Q1 可读；Q2 尚未公开，仍不可读。
    const q1Result = await endQuestion(
      host,
      code,
      session.id,
      started.phaseVersion,
    );
    expect(q1Result.status).toBe(200);
    expect(q1Result.data.phase).toBe('question_result');
    expectImageOk(await player.client.request('GET', u1), 'Q1 结果当前图');
    expectDenied(await player.client.request('GET', u2), 'Q1 结果未公开 Q2');

    // 第 2 题答题：Q1 已公开可读，Q2 当前可读，Q3 仍不可读。
    const q2Started = await nextQuestion(
      host,
      code,
      session.id,
      q1Result.data.phaseVersion,
    );
    expect(q2Started.status).toBe(200);
    expect(q2Started.data.phase).toBe('answering');
    expect(q2Started.data.currentQuestion?.id).toBe(q2.question.id);
    expectImageOk(await player.client.request('GET', u1), 'Q2 答题时已公开 Q1');
    expectImageOk(await player.client.request('GET', u2), 'Q2 当前图');
    expectDenied(await player.client.request('GET', u3), 'Q2 答题时下一题 Q3');

    // 第 2 题结果：Q2 当前可读；Q3 尚未公开。
    const q2Result = await endQuestion(
      host,
      code,
      session.id,
      q2Started.data.phaseVersion,
    );
    expect(q2Result.status).toBe(200);
    expect(q2Result.data.phase).toBe('question_result');
    expectImageOk(await player.client.request('GET', u1), 'Q2 结果已公开 Q1');
    expectImageOk(await player.client.request('GET', u2), 'Q2 结果当前图');
    expectDenied(await player.client.request('GET', u3), 'Q2 结果未公开 Q3');

    // 第 3 题答题：前三张中 Q1/Q2 已公开，Q3 当前，均可读。
    const q3Started = await nextQuestion(
      host,
      code,
      session.id,
      q2Result.data.phaseVersion,
    );
    expect(q3Started.status).toBe(200);
    expect(q3Started.data.phase).toBe('answering');
    expect(q3Started.data.currentQuestion?.id).toBe(q3.question.id);
    expectImageOk(await player.client.request('GET', u1), 'Q3 答题已公开 Q1');
    expectImageOk(await player.client.request('GET', u2), 'Q3 答题已公开 Q2');
    expectImageOk(await player.client.request('GET', u3), 'Q3 当前图');

    // 最后一题结果：当前 Q3 仍可读。
    const q3Result = await endQuestion(
      host,
      code,
      session.id,
      q3Started.data.phaseVersion,
    );
    expect(q3Result.status).toBe(200);
    expect(q3Result.data.phase).toBe('question_result');
    expectImageOk(await player.client.request('GET', u1), 'Q3 结果 Q1');
    expectImageOk(await player.client.request('GET', u2), 'Q3 结果 Q2');
    expectImageOk(await player.client.request('GET', u3), 'Q3 结果当前图');
  });

  it('已结束历史赛次图片对已加入玩家可读；后续赛次未加入玩家不可读', async () => {
    const host = new TestClient(test.app);
    const room = await createRoom(host, {
      questionCount: 2,
      answerDurationSeconds: 10,
    });
    const code = room.room.joinCode;
    const q1 = await addReadyQuestion(host, code, 0, { r: 20, g: 20, b: 150 });
    const q2 = await addReadyQuestion(host, code, 1, { r: 150, g: 20, b: 20 });
    await setQuestionOrder(host, code, [q1.question.id, q2.question.id]);
    const u1 = q1.question.imageUrl!;
    const u2 = q2.question.imageUrl!;

    const player = await createPlayerClient(test.app, '历史赛次玩家');
    const session = await createSession(host, code);
    await joinGame(player.client, code);
    const started = await startSession(
      host,
      code,
      session.id,
      session.phaseVersion,
    );
    const q1Result = await endQuestion(
      host,
      code,
      session.id,
      started.phaseVersion,
    );
    const q2Started = await nextQuestion(
      host,
      code,
      session.id,
      q1Result.data.phaseVersion,
    );
    const q2Result = await endQuestion(
      host,
      code,
      session.id,
      q2Started.data.phaseVersion,
    );
    const finished = await finishSession(
      host,
      code,
      session.id,
      q2Result.data.phaseVersion,
    );
    expect(finished.status).toBe(200);
    expect(finished.data.phase).toBe('finished');

    // 历史赛次结束后，已加入该赛次的玩家可读该赛次图片。
    expectImageOk(await player.client.request('GET', u1), '历史 S1 Q1');
    expectImageOk(await player.client.request('GET', u2), '历史 S1 Q2');

    // 新建后续赛次 S2，使用完全不同的 Q3；S1 玩家不加入 S2。
    const q3 = await addReadyQuestion(host, code, 2, { r: 20, g: 150, b: 20 });
    await setQuestionOrder(host, code, [q3.question.id]);
    const settings = await host.request(
      'PATCH',
      `/api/rooms/${code}/settings`,
      { json: { questionCount: 1 } },
    );
    expect(settings.status).toBe(200);
    const session2 = await createSession(host, code);
    const started2 = await startSession(
      host,
      code,
      session2.id,
      session2.phaseVersion,
    );
    expect(started2.phase).toBe('answering');
    expect(started2.currentQuestion?.id).toBe(q3.question.id);

    // S1 历史图仍可读；S2 当前图对未加入 S2 的 S1 玩家不可读。
    expectImageOk(
      await player.client.request('GET', u1),
      '后续 S2 期间历史 S1 Q1',
    );
    expectImageOk(
      await player.client.request('GET', u2),
      '后续 S2 期间历史 S1 Q2',
    );
    expectDenied(
      await player.client.request('GET', q3.question.imageUrl!),
      'S1 玩家未加入 S2 时读 S2 当前图',
    );
  });

  it('复制房间共享 asset 仍可由对应房主读取；无关房主不可读', async () => {
    const sourceHost = new TestClient(test.app);
    const source = await createRoom(sourceHost, {
      questionCount: 1,
      answerDurationSeconds: 10,
    });
    const sourceCode = source.room.joinCode;
    const sourceQuestion = await addReadyQuestion(sourceHost, sourceCode, 0, {
      r: 90,
      g: 90,
      b: 90,
    });
    await setQuestionOrder(sourceHost, sourceCode, [sourceQuestion.question.id]);
    const sharedUrl = sourceQuestion.question.imageUrl!;
    expectImageOk(
      await sourceHost.request('GET', sharedUrl),
      '源房间房主读共享 asset',
    );

    const copied = await sourceHost.request<CopyRoomResponse>(
      'POST',
      `/api/rooms/${sourceCode}/copy`,
    );
    expect(copied.status).toBe(201);
    const copiedCode = copied.data.room.joinCode;

    // 复制后的题目必须引用同一个 asset（共享文件，而非重新上传）。
    const copiedQuestions = await sourceHost.request<QuestionListResponse>(
      'GET',
      `/api/rooms/${copiedCode}/questions`,
    );
    expect(copiedQuestions.status).toBe(200);
    expect(
      copiedQuestions.data.questions.some(
        (question) => question.imageId === sourceQuestion.imageId,
      ),
    ).toBe(true);

    // copy 路由把当前客户端的 admin cookie 切换到了复制房间。
    expectImageOk(
      await sourceHost.request('GET', sharedUrl),
      '复制房间房主读共享 asset',
    );

    // 源房间房主重新登录后仍可读同一共享 asset。
    const sourceAgain = new TestClient(test.app);
    await loginAdmin(sourceAgain, sourceCode, source.managementKey);
    expectImageOk(
      await sourceAgain.request('GET', sharedUrl),
      '源房间房主重新登录读共享 asset',
    );

    // 无关房间的有效管理员不能读该共享 asset。
    const unrelated = new TestClient(test.app);
    const unrelatedRoom = await createRoom(unrelated, {
      questionCount: 1,
      answerDurationSeconds: 10,
    });
    const unrelatedQuestion = await addReadyQuestion(
      unrelated,
      unrelatedRoom.room.joinCode,
      0,
      { r: 250, g: 250, b: 10 },
    );
    expectImageOk(
      await unrelated.request('GET', unrelatedQuestion.question.imageUrl!),
      '无关房主自己的图',
    );
    expectDenied(
      await unrelated.request('GET', sharedUrl),
      '无关房主读共享 asset',
    );
  });
});
