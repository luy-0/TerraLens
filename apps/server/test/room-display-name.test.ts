import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import type {
  CopyRoomResponse,
  CreateRoomResponse,
  PublicRoomInfo,
  RoomAdminView,
  SessionAdminView,
  SessionPlayerView,
} from '@terralens/contracts';
import {
  createPlayerClient,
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

describe('房间展示名称', () => {
  let test: TestApp;
  beforeAll(async () => {
    test = await startTestApp();
  });
  afterAll(async () => {
    await test.cleanup();
  });

  function readRoomRow(joinCode: string) {
    const row = test.db.db
      .select()
      .from(rooms)
      .where(eq(rooms.joinCode, joinCode))
      .get();
    if (!row) throw new Error(`房间 ${joinCode} 不存在`);
    return row;
  }

  it('新房间默认空串，公开信息与管理视图都返回空串', async () => {
    const host = new TestClient(test.app);
    const created = await createRoom(host);
    const code = created.room.joinCode;
    expect(created.room.displayName).toBe('');
    expect(readRoomRow(code).displayName).toBe('');

    const publicInfo = await host.request<PublicRoomInfo>(
      'GET',
      `/api/rooms/${code}`,
    );
    expect(publicInfo.status).toBe(200);
    expect(publicInfo.data.displayName).toBe('');

    const admin = await host.request<RoomAdminView>(
      'GET',
      `/api/rooms/${code}/admin`,
    );
    expect(admin.data.displayName).toBe('');
  });

  it('PATCH 仅修改展示名称：trim 首尾空白、不写入 settingsJson、其他设置不变', async () => {
    const host = new TestClient(test.app);
    const created = await createRoom(host, { answerDurationSeconds: 90 });
    const code = created.room.joinCode;

    const patched = await host.request<RoomAdminView>(
      'PATCH',
      `/api/rooms/${code}/settings`,
      { json: { displayName: '  山河测试房  ' } },
    );
    expect(patched.status).toBe(200);
    expect(patched.data.displayName).toBe('山河测试房');
    expect(patched.data.settings).toEqual({
      scoreDecayMeters: 10_000_000,
      answerDurationSeconds: 90,
      enableCitySearch: false,
      enablePreciseSearch: false,
    });

    const row = readRoomRow(code);
    expect(row.displayName).toBe('山河测试房');
    expect(row.settingsJson).not.toHaveProperty('displayName');

    const publicInfo = await host.request<PublicRoomInfo>(
      'GET',
      `/api/rooms/${code}`,
    );
    expect(publicInfo.data.displayName).toBe('山河测试房');

    // 只提交空串也应被接受，表示清除展示名称。
    const cleared = await host.request<RoomAdminView>(
      'PATCH',
      `/api/rooms/${code}/settings`,
      { json: { displayName: '   ' } },
    );
    expect(cleared.status).toBe(200);
    expect(cleared.data.displayName).toBe('');
    expect(readRoomRow(code).displayName).toBe('');
  });

  it('展示名称最多 60 个 Unicode 码点，超过或非字符串返回 400', async () => {
    const host = new TestClient(test.app);
    const created = await createRoom(host);
    const code = created.room.joinCode;

    const sixty = '🌏'.repeat(60);
    const accepted = await host.request<RoomAdminView>(
      'PATCH',
      `/api/rooms/${code}/settings`,
      { json: { displayName: sixty } },
    );
    expect(accepted.status).toBe(200);
    expect(accepted.data.displayName).toBe(sixty);

    const tooLong = await host.request(
      'PATCH',
      `/api/rooms/${code}/settings`,
      { json: { displayName: '🌏'.repeat(61) } },
    );
    expect(tooLong.status).toBe(400);
    expect(errorOf(tooLong).code).toBe('validation_error');
    expect(readRoomRow(code).displayName).toBe(sixty);

    for (const displayName of [123, null, true, ['名称']]) {
      const invalid = await host.request(
        'PATCH',
        `/api/rooms/${code}/settings`,
        { json: { displayName } },
      );
      expect(invalid.status, JSON.stringify(displayName)).toBe(400);
    }
  });

  it('等待阶段修改后赛次视图与玩家视图返回最新名称，且不推进 phaseVersion', async () => {
    const fixture = await setupRoom(test.app, { questionCount: 1 });
    const session = await createSession(fixture.host, fixture.joinCode);
    const { client: player } = await createPlayerClient(test.app, '展示名称玩家');
    await joinGame(player, fixture.joinCode);

    const patched = await fixture.host.request<RoomAdminView>(
      'PATCH',
      `/api/rooms/${fixture.joinCode}/settings`,
      { json: { displayName: '  线下活动现场  ' } },
    );
    expect(patched.status).toBe(200);

    const adminSession = await fixture.host.request<SessionAdminView>(
      'GET',
      `/api/rooms/${fixture.joinCode}/session`,
    );
    expect(adminSession.data.roomDisplayName).toBe('线下活动现场');
    expect(adminSession.data.phaseVersion).toBe(session.phaseVersion);

    const playerSession = await player.request<SessionPlayerView>(
      'GET',
      `/api/rooms/${fixture.joinCode}/session`,
    );
    expect(playerSession.data.roomDisplayName).toBe('线下活动现场');

    const publicInfo = await fixture.host.request<PublicRoomInfo>(
      'GET',
      `/api/rooms/${fixture.joinCode}`,
    );
    expect(publicInfo.data.displayName).toBe('线下活动现场');
  });

  it('进行中的赛次锁定展示名称修改，赛次继续使用已下发值', async () => {
    const fixture = await setupRoom(test.app, { questionCount: 1 });
    const renamed = await fixture.host.request<RoomAdminView>(
      'PATCH',
      `/api/rooms/${fixture.joinCode}/settings`,
      { json: { displayName: '开赛前名称' } },
    );
    expect(renamed.status).toBe(200);

    const session = await createSession(fixture.host, fixture.joinCode);
    const started = await startSession(
      fixture.host,
      fixture.joinCode,
      session.id,
      session.phaseVersion,
    );
    expect(started.roomDisplayName).toBe('开赛前名称');

    const locked = await fixture.host.request(
      'PATCH',
      `/api/rooms/${fixture.joinCode}/settings`,
      { json: { displayName: '开赛后名称' } },
    );
    expect(locked.status).toBe(409);
    expect(errorOf(locked).code).toBe('room_locked');

    const roomAfter = await fixture.host.request<RoomAdminView>(
      'GET',
      `/api/rooms/${fixture.joinCode}/admin`,
    );
    expect(roomAfter.data.displayName).toBe('开赛前名称');
    const sessionAfter = await fixture.host.request<SessionAdminView>(
      'GET',
      `/api/rooms/${fixture.joinCode}/session`,
    );
    expect(sessionAfter.data.roomDisplayName).toBe('开赛前名称');
  });

  it('复制房间继承展示名称，但名称仍不进入 settingsJson', async () => {
    const host = new TestClient(test.app);
    const source = await createRoom(host);
    await host.request<RoomAdminView>(
      'PATCH',
      `/api/rooms/${source.room.joinCode}/settings`,
      { json: { displayName: '  复制来源  ' } },
    );

    const copied = await host.request<CopyRoomResponse>(
      'POST',
      `/api/rooms/${source.room.joinCode}/copy`,
    );
    expect(copied.status).toBe(201);
    expect(copied.data.room.displayName).toBe('复制来源');
    expect(copied.data.room.joinCode).not.toBe(source.room.joinCode);
    expect(readRoomRow(copied.data.room.joinCode).displayName).toBe('复制来源');
    expect(readRoomRow(copied.data.room.joinCode).settingsJson).not.toHaveProperty(
      'displayName',
    );
  });

  it('无本房间管理会话的玩家与其他房间房主不能修改展示名称', async () => {
    const host = new TestClient(test.app);
    const created = await createRoom(host);
    const code = created.room.joinCode;
    await host.request<RoomAdminView>('PATCH', `/api/rooms/${code}/settings`, {
      json: { displayName: '原名称' },
    });

    const { client: player } = await createPlayerClient(test.app, '无权玩家');
    const playerPatch = await player.request(
      'PATCH',
      `/api/rooms/${code}/settings`,
      { json: { displayName: '玩家改名' } },
    );
    expect(playerPatch.status).toBe(401);
    expect(errorOf(playerPatch).code).toBe('admin_required');

    const otherHost = new TestClient(test.app);
    const other = await createRoom(otherHost);
    expect(other.room.joinCode).not.toBe(code);
    const crossPatch = await otherHost.request(
      'PATCH',
      `/api/rooms/${code}/settings`,
      { json: { displayName: '跨房间改名' } },
    );
    expect(crossPatch.status).toBe(403);
    expect(errorOf(crossPatch).code).toBe('admin_required');

    expect(readRoomRow(code).displayName).toBe('原名称');
  });

  it('创建房间可直接提供展示名称；旧行经迁移列为空串', async () => {
    const host = new TestClient(test.app);
    const created = await host.request<CreateRoomResponse>('POST', '/api/rooms', {
      json: { settings: { displayName: '  创建即命名  ' } },
    });
    expect(created.status).toBe(201);
    expect(created.data.room.displayName).toBe('创建即命名');

    // 不带 display_name 的旧式插入由 SQLite 列默认值补为空串。
    const oldId = `old-${Date.now()}`;
    test.db.sqlite
      .prepare(
        `INSERT INTO rooms (id, join_code, management_key, management_key_hash, settings_json, question_ids_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        oldId,
        '999999',
        'legacy-management-key-value',
        '',
        JSON.stringify({
          answerDurationSeconds: 60,
          enableCitySearch: false,
          enablePreciseSearch: false,
        }),
        '[]',
        Date.now(),
        Date.now(),
      );
    const oldRow = test.db.db
      .select()
      .from(rooms)
      .where(eq(rooms.id, oldId))
      .get();
    expect(oldRow?.displayName).toBe('');
  });
});
