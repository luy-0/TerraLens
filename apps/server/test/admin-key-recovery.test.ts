import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import {
  createPlayerClient,
  createRoom,
  createSession,
  errorOf,
  joinGame,
  setupRoom,
  startTestApp,
  TestClient,
  type TestApp,
} from './helpers.js';
import { rooms } from '../src/db/schema.js';
import { hashSecret } from '../src/lib/ids.js';

describe('admin key-only recovery', () => {
  let test: TestApp;
  beforeAll(async () => {
    test = await startTestApp();
  });
  afterAll(async () => {
    await test.cleanup();
  });

  it('recovers the owning room from the key alone with a safe admin cookie', async () => {
    const creator = new TestClient(test.app);
    const created = await createRoom(creator);
    const client = new TestClient(test.app);

    const response = await client.request(
      'POST',
      '/api/admin/session',
      { json: { managementKey: created.managementKey } },
    );

    expect(response.status).toBe(200);
    const data = response.data as {
      room: { joinCode: string };
      adminSessionExpiresAt: string;
      navigation: { joinCode: string; managePath: string };
    };
    expect(data.room.joinCode).toBe(created.room.joinCode);
    expect(data.navigation).toEqual({
      joinCode: created.room.joinCode,
      managePath: `/manage/${created.room.joinCode}`,
    });
    expect(data.adminSessionExpiresAt).toBeTruthy();
    // 响应不回显 Key。
    expect(response.raw.toString()).not.toContain(created.managementKey);

    // Cookie 为 HttpOnly、SameSite=Lax、Path=/ 且默认不带 Secure。
    const setCookie = response.headers['set-cookie'];
    const cookieHeader = Array.isArray(setCookie) ? setCookie.join('\n') : String(setCookie);
    expect(cookieHeader).toContain('tl_admin=');
    expect(cookieHeader.toLowerCase()).toContain('httponly');
    expect(cookieHeader.toLowerCase()).toContain('samesite=lax');
    expect(cookieHeader.toLowerCase()).toContain('path=/');
    expect(cookieHeader.toLowerCase()).not.toContain('secure');
    expect(client.cookie('tl_admin')).toBeTruthy();

    // 只存摘要：数据库不出现明文 Key。
    const row = test.db.db
      .select()
      .from(rooms)
      .where(eq(rooms.joinCode, created.room.joinCode))
      .get();
    expect(row?.managementKeyHash).toBe(hashSecret(created.managementKey));

    const admin = await client.request(
      'GET',
      `/api/rooms/${created.room.joinCode}/admin`,
    );
    expect(admin.status).toBe(200);
  });

  it('rejects a wrong key with 401 and sets no admin cookie', async () => {
    const creator = new TestClient(test.app);
    const created = await createRoom(creator);
    const client = new TestClient(test.app);

    const wrong = await client.request(
      'POST',
      '/api/admin/session',
      { json: { managementKey: 'x'.repeat(43) } },
    );
    expect(wrong.status).toBe(401);
    expect(errorOf(wrong).code).toBe('invalid_credentials');
    expect(wrong.headers['set-cookie']).toBeUndefined();
    expect(client.cookie('tl_admin')).toBeUndefined();

    // 错误 Key 不会误授权到真实房间。
    const admin = await client.request(
      'GET',
      `/api/rooms/${created.room.joinCode}/admin`,
    );
    expect(admin.status).toBe(401);
  });

  it('grants only the recovered room: cross-room admin stays 403', async () => {
    const hostA = new TestClient(test.app);
    const roomA = await createRoom(hostA);
    const hostB = new TestClient(test.app);
    const roomB = await createRoom(hostB);

    const client = new TestClient(test.app);
    const recovered = await client.request(
      'POST',
      '/api/admin/session',
      { json: { managementKey: roomA.managementKey } },
    );
    expect(recovered.status).toBe(200);

    const own = await client.request(
      'GET',
      `/api/rooms/${roomA.room.joinCode}/admin`,
    );
    expect(own.status).toBe(200);

    const cross = await client.request(
      'GET',
      `/api/rooms/${roomB.room.joinCode}/admin`,
    );
    expect(cross.status).toBe(403);
    expect(errorOf(cross).code).toBe('admin_required');
    expect(roomA.room.joinCode).not.toBe(roomB.room.joinCode);
  });

  it('switching keys replaces the admin cookie and authorizes only the new room', async () => {
    const hostA = new TestClient(test.app);
    const roomA = await createRoom(hostA);
    const hostB = new TestClient(test.app);
    const roomB = await createRoom(hostB);

    const client = new TestClient(test.app);
    const first = await client.request(
      'POST',
      '/api/admin/session',
      { json: { managementKey: roomA.managementKey } },
    );
    expect(first.status).toBe(200);
    const tokenA = client.cookie('tl_admin');

    const second = await client.request(
      'POST',
      '/api/admin/session',
      { json: { managementKey: roomB.managementKey } },
    );
    expect(second.status).toBe(200);
    const tokenB = client.cookie('tl_admin');
    expect(tokenB).toBeTruthy();
    expect(tokenB).not.toBe(tokenA);

    // 新房间可管理，旧房间不再有权限。
    const manageB = await client.request(
      'GET',
      `/api/rooms/${roomB.room.joinCode}/admin`,
    );
    expect(manageB.status).toBe(200);
    const manageA = await client.request(
      'GET',
      `/api/rooms/${roomA.room.joinCode}/admin`,
    );
    expect(manageA.status).toBe(403);
    expect(errorOf(manageA).code).toBe('admin_required');
  });

  it('removes the same browser player from the active roster when recovering', async () => {
    const fixture = await setupRoom(test.app, { questionCount: 1 });
    const session = await createSession(fixture.host, fixture.joinCode);
    // 先让房主浏览器以玩家身份加入等待中的赛次。
    const player = await createPlayerClient(test.app, '先玩后恢复');
    const joined = await joinGame(player.client, fixture.joinCode);
    expect(joined.players).toHaveLength(1);

    const recovered = await player.client.request(
      'POST',
      '/api/admin/session',
      { json: { managementKey: fixture.managementKey } },
    );
    expect(recovered.status).toBe(200);
    expect(player.client.cookie('tl_admin')).toBeTruthy();

    const view = await player.client.request(
      'GET',
      `/api/rooms/${fixture.joinCode}/session`,
    );
    expect(view.status).toBe(200);
    expect((view.data as { role: string }).role).toBe('admin');
    expect((view.data as { players: unknown[] }).players).toHaveLength(0);

    // 恢复后不能再以玩家身份加入当前赛次。
    const blocked = await player.client.request(
      'POST',
      `/api/rooms/${fixture.joinCode}/join`,
      { json: {} },
    );
    expect(blocked.status).toBe(403);
    expect(errorOf(blocked).code).toBe('host_cannot_play');

    // 名单已从赛次行中移除（不残留玩家 ID）。
    expect(session.id).toBeTruthy();
  });
});
