import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import type {
  CreateRoomResponse,
  RoomAdminView,
  SessionAdminView,
  SessionPlayerView,
} from '@terralens/contracts';
import {
  createPlayerClient,
  createReadyQuestion,
  createRoom,
  createSession,
  errorOf,
  joinGame,
  setupRoom,
  startSession,
  startTestApp,
  TestClient,
  type TestApp,
} from './helpers.js';
import { rooms } from '../src/db/schema.js';

describe('房间城市搜索开关', () => {
  let test: TestApp;
  beforeAll(async () => {
    test = await startTestApp();
  });
  afterAll(async () => {
    await test.cleanup();
  });

  it('新房间默认关闭，创建时可显式开启并保留作答时长', async () => {
    const host = new TestClient(test.app);
    const defaults = await createRoom(host);
    expect(defaults.room.settings).toEqual({
      answerDurationSeconds: 60,
      enableCitySearch: false,
    });

    const created = await host.request<CreateRoomResponse>('POST', '/api/rooms', {
      json: { settings: { answerDurationSeconds: 15, enableCitySearch: true } },
    });
    expect(created.status).toBe(201);
    expect(created.data.room.settings).toEqual({
      answerDurationSeconds: 15,
      enableCitySearch: true,
    });

    // 只提供城市搜索开关也应走 patch 分支，作答时长保持默认。
    const onlyToggle = await host.request<CreateRoomResponse>('POST', '/api/rooms', {
      json: { settings: { enableCitySearch: true } },
    });
    expect(onlyToggle.status).toBe(201);
    expect(onlyToggle.data.room.settings).toEqual({
      answerDurationSeconds: 60,
      enableCitySearch: true,
    });
  });

  it('只提交城市搜索开关时保留作答时长并持久化', async () => {
    const host = new TestClient(test.app);
    const room = await createRoom(host, { answerDurationSeconds: 90 });
    const code = room.room.joinCode;

    const patched = await host.request<RoomAdminView>(
      'PATCH',
      `/api/rooms/${code}/settings`,
      { json: { enableCitySearch: true } },
    );
    expect(patched.status).toBe(200);
    expect(patched.data.settings).toEqual({
      answerDurationSeconds: 90,
      enableCitySearch: true,
    });

    const readBack = await host.request<RoomAdminView>(
      'GET',
      `/api/rooms/${code}/admin`,
    );
    expect(readBack.data.settings.enableCitySearch).toBe(true);
    expect(readBack.data.settings.answerDurationSeconds).toBe(90);

    const row = test.db.db
      .select({ settings: rooms.settingsJson })
      .from(rooms)
      .where(eq(rooms.joinCode, code))
      .get();
    expect(row?.settings).toEqual({
      answerDurationSeconds: 90,
      enableCitySearch: true,
    });

    // 反向修改仍然只影响开关，不会重置时长。
    const disabled = await host.request<RoomAdminView>(
      'PATCH',
      `/api/rooms/${code}/settings`,
      { json: { enableCitySearch: false } },
    );
    expect(disabled.data.settings).toEqual({
      answerDurationSeconds: 90,
      enableCitySearch: false,
    });
  });

  it('拒绝非法类型与空 patch', async () => {
    const host = new TestClient(test.app);
    const room = await createRoom(host);
    const code = room.room.joinCode;

    const invalidString = await host.request(
      'PATCH',
      `/api/rooms/${code}/settings`,
      { json: { enableCitySearch: 'true' } },
    );
    expect(invalidString.status).toBe(400);

    const invalidNumber = await host.request(
      'PATCH',
      `/api/rooms/${code}/settings`,
      { json: { enableCitySearch: 1 } },
    );
    expect(invalidNumber.status).toBe(400);

    const empty = await host.request(
      'PATCH',
      `/api/rooms/${code}/settings`,
      { json: {} },
    );
    expect(empty.status).toBe(400);
    expect(errorOf(empty).code).toBe('validation_error');

    const unchanged = await host.request<RoomAdminView>(
      'GET',
      `/api/rooms/${code}/admin`,
    );
    expect(unchanged.data.settings).toEqual({
      answerDurationSeconds: 60,
      enableCitySearch: false,
    });
  });

  it('只有该房间管理会话可以修改：匿名 401、玩家 401、跨房间 403', async () => {
    const host = new TestClient(test.app);
    const otherHost = new TestClient(test.app);
    const room = await createRoom(host);
    const otherRoom = await createRoom(otherHost);
    const code = room.room.joinCode;

    const anonymous = await new TestClient(test.app).request(
      'PATCH',
      `/api/rooms/${code}/settings`,
      { json: { enableCitySearch: true } },
    );
    expect(anonymous.status).toBe(401);
    expect(errorOf(anonymous).code).toBe('admin_required');

    const { client: player } = await createPlayerClient(test.app, '城市搜索玩家');
    const playerPatch = await player.request(
      'PATCH',
      `/api/rooms/${code}/settings`,
      { json: { enableCitySearch: true } },
    );
    expect(playerPatch.status).toBe(401);
    expect(errorOf(playerPatch).code).toBe('admin_required');

    const crossRoom = await otherHost.request(
      'PATCH',
      `/api/rooms/${code}/settings`,
      { json: { enableCitySearch: true } },
    );
    expect(crossRoom.status).toBe(403);
    expect(errorOf(crossRoom).code).toBe('admin_required');

    const untouched = await host.request<RoomAdminView>(
      'GET',
      `/api/rooms/${code}/admin`,
    );
    expect(untouched.data.settings.enableCitySearch).toBe(false);
    // 另一个房间的管理会话不受影响。
    expect(
      (
        await otherHost.request<RoomAdminView>(
          'GET',
          `/api/rooms/${otherRoom.room.joinCode}/admin`,
        )
      ).data.settings.enableCitySearch,
    ).toBe(false);
  });

  it('等待赛次同步开关并推进版本，玩家使用当前赛次的设置', async () => {
    const host = new TestClient(test.app);
    const room = await createRoom(host);
    const code = room.room.joinCode;
    const question = await createReadyQuestion(host, code, {
      answer: { lat: 31.23, lng: 121.47 },
    });
    await host.request('PUT', `/api/rooms/${code}/questions/order`, {
      json: { questionIds: [question.question.id] },
    });
    const waiting = await createSession(host, code);
    expect(waiting.settings.enableCitySearch).toBe(false);

    const { client: player } = await createPlayerClient(test.app, '等待同步玩家');
    const joinedBefore = await joinGame(player, code);
    expect(joinedBefore.settings.enableCitySearch).toBe(false);

    const patched = await host.request<RoomAdminView>(
      'PATCH',
      `/api/rooms/${code}/settings`,
      { json: { enableCitySearch: true } },
    );
    expect(patched.status).toBe(200);

    const synced = await host.request<SessionAdminView>(
      'GET',
      `/api/rooms/${code}/session`,
    );
    expect(synced.data.settings).toEqual({
      answerDurationSeconds: 60,
      enableCitySearch: true,
    });
    expect(synced.data.phaseVersion).toBeGreaterThan(waiting.phaseVersion);

    const playerView = await player.request<SessionPlayerView>(
      'GET',
      `/api/rooms/${code}/session`,
    );
    expect(playerView.data.settings.enableCitySearch).toBe(true);

    const started = await startSession(
      host,
      code,
      waiting.id,
      synced.data.phaseVersion,
    );
    expect(started.settings.enableCitySearch).toBe(true);
    const playerAfterStart = await player.request<SessionPlayerView>(
      'GET',
      `/api/rooms/${code}/session`,
    );
    expect(playerAfterStart.data.settings.enableCitySearch).toBe(true);
  });

  it('进行中锁定城市搜索开关，状态与赛次设置保持不变', async () => {
    const fixture = await setupRoom(test.app, {
      answerDurationSeconds: 10,
    });
    const enable = await fixture.host.request<RoomAdminView>(
      'PATCH',
      `/api/rooms/${fixture.joinCode}/settings`,
      { json: { enableCitySearch: true } },
    );
    expect(enable.data.settings.enableCitySearch).toBe(true);

    const session = await createSession(fixture.host, fixture.joinCode);
    const started = await startSession(
      fixture.host,
      fixture.joinCode,
      session.id,
      session.phaseVersion,
    );
    expect(started.settings.enableCitySearch).toBe(true);

    const locked = await fixture.host.request(
      'PATCH',
      `/api/rooms/${fixture.joinCode}/settings`,
      { json: { enableCitySearch: false } },
    );
    expect(locked.status).toBe(409);
    expect(errorOf(locked).code).toBe('room_locked');

    const roomAfter = await fixture.host.request<RoomAdminView>(
      'GET',
      `/api/rooms/${fixture.joinCode}/admin`,
    );
    expect(roomAfter.data.settings.enableCitySearch).toBe(true);
    const sessionAfter = await fixture.host.request<SessionAdminView>(
      'GET',
      `/api/rooms/${fixture.joinCode}/session`,
    );
    expect(sessionAfter.data.settings.enableCitySearch).toBe(true);
  });

  it('复制房间保留城市搜索开关', async () => {
    const host = new TestClient(test.app);
    const source = await createRoom(host, {
      answerDurationSeconds: 45,
      enableCitySearch: true,
    });
    const copied = await host.request<CreateRoomResponse>(
      'POST',
      `/api/rooms/${source.room.joinCode}/copy`,
    );
    expect(copied.status).toBe(201);
    expect(copied.data.room.settings).toEqual({
      answerDurationSeconds: 45,
      enableCitySearch: true,
    });
    expect(copied.data.room.joinCode).not.toBe(source.room.joinCode);
  });

  it('旧房间与旧赛次缺少开关时规范化为关闭', async () => {
    const host = new TestClient(test.app);
    const room = await createRoom(host, { answerDurationSeconds: 30 });
    const code = room.room.joinCode;
    const session = await createSession(host, code);

    // 模拟新增字段前写入的旧 JSON：只有作答时长，没有 enableCitySearch。
    test.db.db
      .update(rooms)
      .set({ settingsJson: { answerDurationSeconds: 30 } as never })
      .where(eq(rooms.joinCode, code))
      .run();
    test.db.sqlite
      .prepare('update game_sessions set settings_json = ? where id = ?')
      .run('{"answerDurationSeconds":30}', session.id);

    const admin = await host.request<RoomAdminView>(
      'GET',
      `/api/rooms/${code}/admin`,
    );
    expect(admin.data.settings).toEqual({
      answerDurationSeconds: 30,
      enableCitySearch: false,
    });

    const sessionView = await host.request<SessionAdminView>(
      'GET',
      `/api/rooms/${code}/session`,
    );
    expect(sessionView.data.settings).toEqual({
      answerDurationSeconds: 30,
      enableCitySearch: false,
    });

    const { client: player } = await createPlayerClient(test.app, '旧数据玩家');
    const playerView = await joinGame(player, code);
    expect(playerView.settings.enableCitySearch).toBe(false);
  });
});
