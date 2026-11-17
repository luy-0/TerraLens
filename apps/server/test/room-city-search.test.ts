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

describe('房间城市搜索 / 精确搜索开关', () => {
  let test: TestApp;
  beforeAll(async () => {
    test = await startTestApp();
  });
  afterAll(async () => {
    await test.cleanup();
  });

  it('新房间两个开关默认关闭，精确搜索开启时强制包含城市搜索', async () => {
    const host = new TestClient(test.app);
    const defaults = await createRoom(host);
    expect(defaults.room.settings).toEqual({
      scoreDecayMeters: 10_000_000,
      answerDurationSeconds: 60,
      enableCitySearch: false,
      enablePreciseSearch: false,
    });

    const both = await host.request<CreateRoomResponse>('POST', '/api/rooms', {
      json: {
        settings: {
          answerDurationSeconds: 15,
          enableCitySearch: true,
          enablePreciseSearch: true,
        },
      },
    });
    expect(both.status).toBe(201);
    expect(both.data.room.settings).toEqual({
      scoreDecayMeters: 10_000_000,
      answerDurationSeconds: 15,
      enableCitySearch: true,
      enablePreciseSearch: true,
    });

    // 只提交 precise=true：城市搜索自动开启，作答时长保持默认。
    const preciseOnly = await host.request<CreateRoomResponse>(
      'POST',
      '/api/rooms',
      { json: { settings: { enablePreciseSearch: true } } },
    );
    expect(preciseOnly.status).toBe(201);
    expect(preciseOnly.data.room.settings).toEqual({
      scoreDecayMeters: 10_000_000,
      answerDurationSeconds: 60,
      enableCitySearch: true,
      enablePreciseSearch: true,
    });
  });

  it('PATCH 联动：开精确带城市、关精确保留城市、关城市一并关精确', async () => {
    const host = new TestClient(test.app);
    const room = await createRoom(host, { answerDurationSeconds: 90 });
    const code = room.room.joinCode;
    const patch = (json: Record<string, boolean>) =>
      host.request<RoomAdminView>('PATCH', `/api/rooms/${code}/settings`, {
        json,
      });

    const precise = await patch({ enablePreciseSearch: true });
    expect(precise.data.settings).toEqual({
      scoreDecayMeters: 10_000_000,
      answerDurationSeconds: 90,
      enableCitySearch: true,
      enablePreciseSearch: true,
    });

    // 只关闭 precise：city 保持不变。
    const cityOnly = await patch({ enablePreciseSearch: false });
    expect(cityOnly.data.settings).toEqual({
      scoreDecayMeters: 10_000_000,
      answerDurationSeconds: 90,
      enableCitySearch: true,
      enablePreciseSearch: false,
    });

    // 关闭 city 且没有显式 precise=true：精确搜索一并关闭。
    const bothOff = await patch({ enableCitySearch: false });
    expect(bothOff.data.settings).toEqual({
      scoreDecayMeters: 10_000_000,
      answerDurationSeconds: 90,
      enableCitySearch: false,
      enablePreciseSearch: false,
    });

    // 矛盾 patch city=false + precise=true：以 precise 为准，两者均 true。
    const conflict = await patch({
      enableCitySearch: false,
      enablePreciseSearch: true,
    });
    expect(conflict.data.settings).toEqual({
      scoreDecayMeters: 10_000_000,
      answerDurationSeconds: 90,
      enableCitySearch: true,
      enablePreciseSearch: true,
    });

    // 再次只关闭 precise，city 保留；只开 city 不会重新打开 precise。
    await patch({ enablePreciseSearch: false });
    const cityOnlyAgain = await patch({ enableCitySearch: true });
    expect(cityOnlyAgain.data.settings).toEqual({
      scoreDecayMeters: 10_000_000,
      answerDurationSeconds: 90,
      enableCitySearch: true,
      enablePreciseSearch: false,
    });

    const readBack = await host.request<RoomAdminView>(
      'GET',
      `/api/rooms/${code}/admin`,
    );
    expect(readBack.data.settings.enablePreciseSearch).toBe(false);
    expect(readBack.data.settings.enableCitySearch).toBe(true);
  });

  it('原始 JSON 严格校验两个布尔字段，非法值不落库', async () => {
    const host = new TestClient(test.app);
    const room = await createRoom(host);
    const code = room.room.joinCode;

    for (const json of [
      { enablePreciseSearch: 'true' },
      { enablePreciseSearch: 1 },
      { enableCitySearch: 'true' },
      { enablePreciseSearch: null },
    ]) {
      const response = await host.request(
        'PATCH',
        `/api/rooms/${code}/settings`,
        { json },
      );
      expect(response.status, JSON.stringify(json)).toBe(400);
    }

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
      scoreDecayMeters: 10_000_000,
      answerDurationSeconds: 60,
      enableCitySearch: false,
      enablePreciseSearch: false,
    });
  });

  it('只有该房间管理会话可以修改：匿名 401、玩家 401、跨房间 403', async () => {
    const host = new TestClient(test.app);
    const otherHost = new TestClient(test.app);
    const room = await createRoom(host);
    const otherRoom = await createRoom(otherHost);
    const code = room.room.joinCode;
    const body = { json: { enablePreciseSearch: true } };

    const anonymous = await new TestClient(test.app).request(
      'PATCH',
      `/api/rooms/${code}/settings`,
      body,
    );
    expect(anonymous.status).toBe(401);
    expect(errorOf(anonymous).code).toBe('admin_required');

    const { client: player } = await createPlayerClient(test.app, '精确搜索玩家');
    const playerPatch = await player.request(
      'PATCH',
      `/api/rooms/${code}/settings`,
      body,
    );
    expect(playerPatch.status).toBe(401);
    expect(errorOf(playerPatch).code).toBe('admin_required');

    const crossRoom = await otherHost.request(
      'PATCH',
      `/api/rooms/${code}/settings`,
      body,
    );
    expect(crossRoom.status).toBe(403);
    expect(errorOf(crossRoom).code).toBe('admin_required');

    const untouched = await host.request<RoomAdminView>(
      'GET',
      `/api/rooms/${code}/admin`,
    );
    expect(untouched.data.settings.enablePreciseSearch).toBe(false);
    expect(
      (
        await otherHost.request<RoomAdminView>(
          'GET',
          `/api/rooms/${otherRoom.room.joinCode}/admin`,
        )
      ).data.settings.enablePreciseSearch,
    ).toBe(false);
  });

  it('等待赛次同步两个开关，玩家使用当前赛次的设置', async () => {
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
    expect(waiting.settings).toEqual({
      scoreDecayMeters: 10_000_000,
      answerDurationSeconds: 60,
      enableCitySearch: false,
      enablePreciseSearch: false,
    });

    const { client: player } = await createPlayerClient(test.app, '等待同步玩家');
    const joinedBefore = await joinGame(player, code);
    expect(joinedBefore.settings.enablePreciseSearch).toBe(false);

    const patched = await host.request<RoomAdminView>(
      'PATCH',
      `/api/rooms/${code}/settings`,
      { json: { enablePreciseSearch: true } },
    );
    expect(patched.status).toBe(200);

    const synced = await host.request<SessionAdminView>(
      'GET',
      `/api/rooms/${code}/session`,
    );
    expect(synced.data.settings).toEqual({
      scoreDecayMeters: 10_000_000,
      answerDurationSeconds: 60,
      enableCitySearch: true,
      enablePreciseSearch: true,
    });
    expect(synced.data.phaseVersion).toBeGreaterThan(waiting.phaseVersion);

    const playerView = await player.request<SessionPlayerView>(
      'GET',
      `/api/rooms/${code}/session`,
    );
    expect(playerView.data.settings.enablePreciseSearch).toBe(true);

    const started = await startSession(
      host,
      code,
      waiting.id,
      synced.data.phaseVersion,
    );
    expect(started.settings.enablePreciseSearch).toBe(true);
    const playerAfterStart = await player.request<SessionPlayerView>(
      'GET',
      `/api/rooms/${code}/session`,
    );
    expect(playerAfterStart.data.settings.enablePreciseSearch).toBe(true);
  });

  it('进行中锁定设置，精确搜索开关与赛次保持原值', async () => {
    const fixture = await setupRoom(test.app, { answerDurationSeconds: 10 });
    const enable = await fixture.host.request<RoomAdminView>(
      'PATCH',
      `/api/rooms/${fixture.joinCode}/settings`,
      { json: { enablePreciseSearch: true } },
    );
    expect(enable.data.settings.enablePreciseSearch).toBe(true);

    const session = await createSession(fixture.host, fixture.joinCode);
    const started = await startSession(
      fixture.host,
      fixture.joinCode,
      session.id,
      session.phaseVersion,
    );
    expect(started.settings.enablePreciseSearch).toBe(true);

    const locked = await fixture.host.request(
      'PATCH',
      `/api/rooms/${fixture.joinCode}/settings`,
      { json: { enablePreciseSearch: false } },
    );
    expect(locked.status).toBe(409);
    expect(errorOf(locked).code).toBe('room_locked');

    const roomAfter = await fixture.host.request<RoomAdminView>(
      'GET',
      `/api/rooms/${fixture.joinCode}/admin`,
    );
    expect(roomAfter.data.settings.enablePreciseSearch).toBe(true);
    const sessionAfter = await fixture.host.request<SessionAdminView>(
      'GET',
      `/api/rooms/${fixture.joinCode}/session`,
    );
    expect(sessionAfter.data.settings.enablePreciseSearch).toBe(true);
  });

  it('复制房间保留两个开关', async () => {
    const host = new TestClient(test.app);
    const source = await createRoom(host, {
      answerDurationSeconds: 45,
      enableCitySearch: true,
      enablePreciseSearch: true,
    });
    const copied = await host.request<CreateRoomResponse>(
      'POST',
      `/api/rooms/${source.room.joinCode}/copy`,
    );
    expect(copied.status).toBe(201);
    expect(copied.data.room.settings).toEqual({
      scoreDecayMeters: 10_000_000,
      answerDurationSeconds: 45,
      enableCitySearch: true,
      enablePreciseSearch: true,
    });
    expect(copied.data.room.joinCode).not.toBe(source.room.joinCode);
  });

  it('旧数据规范化：缺失 precise 为 false，保留已有 city；precise=true 强制 city=true', async () => {
    const host = new TestClient(test.app);
    const room = await createRoom(host, { answerDurationSeconds: 30 });
    const code = room.room.joinCode;
    const session = await createSession(host, code);

    // 旧房间 / 旧赛次：只有作答时长与已有 city 开关，没有 precise。
    test.db.db
      .update(rooms)
      .set({
        settingsJson: {
          answerDurationSeconds: 30,
          enableCitySearch: true,
        } as never,
      })
      .where(eq(rooms.joinCode, code))
      .run();
    test.db.sqlite
      .prepare('update game_sessions set settings_json = ? where id = ?')
      .run('{"answerDurationSeconds":30,"enableCitySearch":true}', session.id);

    const admin = await host.request<RoomAdminView>(
      'GET',
      `/api/rooms/${code}/admin`,
    );
    expect(admin.data.settings).toEqual({
      scoreDecayMeters: 10_000_000,
      answerDurationSeconds: 30,
      enableCitySearch: true,
      enablePreciseSearch: false,
    });

    const sessionView = await host.request<SessionAdminView>(
      'GET',
      `/api/rooms/${code}/session`,
    );
    expect(sessionView.data.settings).toEqual({
      scoreDecayMeters: 10_000_000,
      answerDurationSeconds: 30,
      enableCitySearch: true,
      enablePreciseSearch: false,
    });

    // 手工写入 precise=true 但 city=false 的矛盾旧数据：读取时强制 city=true。
    test.db.db
      .update(rooms)
      .set({
        settingsJson: {
          answerDurationSeconds: 30,
          enableCitySearch: false,
          enablePreciseSearch: true,
        } as never,
      })
      .where(eq(rooms.joinCode, code))
      .run();
    const normalized = await host.request<RoomAdminView>(
      'GET',
      `/api/rooms/${code}/admin`,
    );
    expect(normalized.data.settings.enableCitySearch).toBe(true);
    expect(normalized.data.settings.enablePreciseSearch).toBe(true);
  });
});
