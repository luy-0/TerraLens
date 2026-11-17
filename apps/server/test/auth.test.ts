import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import {
  createPlayerClient,
  createRoom,
  createSession,
  ensurePlayer,
  errorOf,
  joinGame,
  loginAdmin,
  setupRoom,
  startSession,
  startTestApp,
  TestClient,
  type TestApp,
} from './helpers.js';
import { adminSessions, playerSessions, rooms } from '../src/db/schema.js';
import { hashSecret } from '../src/lib/ids.js';

describe('identity, admin sessions and permissions', () => {
  let test: TestApp;
  beforeAll(async () => {
    test = await startTestApp();
  });
  afterAll(async () => {
    await test.cleanup();
  });

  it('creates rooms with defaults, six-digit codes and an admin cookie', async () => {
    const host = new TestClient(test.app);
    const response = await host.request('POST', '/api/rooms', { json: {} });
    expect(response.status).toBe(201);
    const data = response.data as {
      room: {
        joinCode: string;
        settings: {
          answerDurationSeconds: number;
          enableCitySearch: boolean;
          enablePreciseSearch: boolean;
        };
      };
      managementKey: string;
      adminSessionExpiresAt: string;
    };
    expect(data.room.joinCode).toMatch(/^[0-9]{6}$/);
    expect(data.room.settings).toEqual({
      scoreDecayMeters: 10_000_000,
      answerDurationSeconds: 60,
      enableCitySearch: false,
      enablePreciseSearch: false,
    });
    expect(data.managementKey.length).toBeGreaterThanOrEqual(20);
    expect(host.cookie('tl_admin')).toBeTruthy();

    const publicInfo = await host.request(
      'GET',
      `/api/rooms/${data.room.joinCode}`,
    );
    expect(publicInfo.status).toBe(200);
    expect((publicInfo.data as { activeSession: unknown }).activeSession).toBeNull();

    const admin = await host.request('GET', `/api/rooms/${data.room.joinCode}/admin`);
    expect(admin.status).toBe(200);
    expect((admin.data as { activeSessionId: unknown }).activeSessionId).toBeNull();
  });

  it('stores the management key as plaintext and no digest for new rooms', async () => {
    const host = new TestClient(test.app);
    const created = await createRoom(host);
    const row = test.db.db
      .select()
      .from(rooms)
      .where(eq(rooms.joinCode, created.room.joinCode))
      .get();
    expect(row?.managementKey).toBe(created.managementKey);
    expect(row?.managementKeyHash).toBe('');
    expect(row?.managementKeyHash).not.toBe(hashSecret(created.managementKey));
  });

  it('rejects wrong keys and unknown rooms without leaking existence', async () => {
    const host = new TestClient(test.app);
    const created = await createRoom(host);
    const attacker = new TestClient(test.app);
    const wrong = await attacker.request(
      'POST',
      `/api/rooms/${created.room.joinCode}/admin/session`,
      { json: { managementKey: 'x'.repeat(43) } },
    );
    expect(wrong.status).toBe(401);
    expect(errorOf(wrong).code).toBe('invalid_credentials');

    const unknown = await attacker.request(
      'POST',
      '/api/rooms/000000/admin/session',
      { json: { managementKey: 'x'.repeat(43) } },
    );
    expect(unknown.status).toBe(401);
    expect(errorOf(unknown).code).toBe('invalid_credentials');
  });

  it('logs in with the key but never returns the key again', async () => {
    const creator = new TestClient(test.app);
    const created = await createRoom(creator);
    const client = new TestClient(test.app);
    const response = await client.request(
      'POST',
      `/api/rooms/${created.room.joinCode}/admin/session`,
      { json: { managementKey: created.managementKey } },
    );
    expect(response.status).toBe(200);
    expect(response.data).not.toHaveProperty('managementKey');
    expect(client.cookie('tl_admin')).toBeTruthy();
    const admin = await client.request(
      'GET',
      `/api/rooms/${created.room.joinCode}/admin`,
    );
    expect(admin.status).toBe(200);
  });

  it('does not let a player use admin endpoints', async () => {
    const host = new TestClient(test.app);
    const created = await createRoom(host);
    const player = await createPlayerClient(test.app, '普通玩家');
    const admin = await player.client.request(
      'GET',
      `/api/rooms/${created.room.joinCode}/admin`,
    );
    expect(admin.status).toBe(401);
    expect(errorOf(admin).code).toBe('admin_required');

    const createQuestion = await player.client.request(
      'POST',
      `/api/rooms/${created.room.joinCode}/questions`,
      { json: {} },
    );
    expect(createQuestion.status).toBe(401);
    expect(errorOf(createQuestion).code).toBe('admin_required');

    const upload = await player.client.request(
      'POST',
      `/api/rooms/${created.room.joinCode}/images`,
      { raw: Buffer.from('not-image'), contentType: 'image/jpeg' },
    );
    expect(upload.status).toBe(401);
    expect(errorOf(upload).code).toBe('admin_required');
  });

  it('does not let an admin session for room A manage room B', async () => {
    const hostA = new TestClient(test.app);
    const roomA = await createRoom(hostA);
    const hostB = new TestClient(test.app);
    const roomB = await createRoom(hostB);
    const cross = await hostA.request(
      'GET',
      `/api/rooms/${roomB.room.joinCode}/admin`,
    );
    expect(cross.status).toBe(403);
    expect(errorOf(cross).code).toBe('admin_required');
    expect(roomA.room.joinCode).not.toBe(roomB.room.joinCode);
  });

  it('expires admin and player sessions according to stored expiry', async () => {
    const host = new TestClient(test.app);
    const created = await createRoom(host);
    const adminToken = host.cookie('tl_admin');
    expect(adminToken).toBeTruthy();
    test.db.db
      .update(adminSessions)
      .set({ expiresAt: test.clock.now() - 1 })
      .where(eq(adminSessions.tokenHash, hashSecret(adminToken ?? '')))
      .run();
    const admin = await host.request(
      'GET',
      `/api/rooms/${created.room.joinCode}/admin`,
    );
    expect(admin.status).toBe(401);

    const player = await createPlayerClient(test.app);
    const playerToken = player.client.cookie('tl_player');
    test.db.db
      .update(playerSessions)
      .set({ expiresAt: test.clock.now() - 1 })
      .where(eq(playerSessions.tokenHash, hashSecret(playerToken ?? '')))
      .run();
    const patch = await player.client.request('PATCH', '/api/player', {
      json: { nickname: '过期玩家' },
    });
    expect(patch.status).toBe(401);
    expect(errorOf(patch).code).toBe('player_required');
  });

  it('rejects host browsers from joining or submitting as players', async () => {
    const fixture = await setupRoom(test.app, { questionCount: 1 });
    await ensurePlayer(fixture.host, '房主浏览器');
    const session = await createSession(fixture.host, fixture.joinCode);
    const earlyJoin = await fixture.host.request(
      'POST',
      `/api/rooms/${fixture.joinCode}/join`,
      { json: {} },
    );
    expect(earlyJoin.status).toBe(403);
    expect(errorOf(earlyJoin).code).toBe('host_cannot_play');

    const started = await startSession(
      fixture.host,
      fixture.joinCode,
      session.id,
      session.phaseVersion,
    );
    const submit = await fixture.host.request(
      'PUT',
      `/api/rooms/${fixture.joinCode}/session/submissions`,
      {
        json: {
          questionId: started.currentQuestion?.id,
          lat: 31.2,
          lng: 121.4,
        },
      },
    );
    expect(submit.status).toBe(403);
    expect(errorOf(submit).code).toBe('host_cannot_play');
  });

  it('removes the same browser player from the active roster on admin login', async () => {
    const fixture = await setupRoom(test.app, { questionCount: 1 });
    await createSession(fixture.host, fixture.joinCode);
    const player = await createPlayerClient(test.app, '先玩后主持');
    const joined = await joinGame(player.client, fixture.joinCode);
    expect(joined.players).toHaveLength(1);

    await loginAdmin(player.client, fixture.joinCode, fixture.managementKey);
    expect(player.client.cookie('tl_admin')).toBeTruthy();
    const adminView = await player.client.request(
      'GET',
      `/api/rooms/${fixture.joinCode}/session`,
    );
    expect(adminView.status).toBe(200);
    expect((adminView.data as { role: string }).role).toBe('admin');
    expect((adminView.data as { players: unknown[] }).players).toHaveLength(0);

    const blocked = await player.client.request(
      'POST',
      `/api/rooms/${fixture.joinCode}/join`,
      { json: {} },
    );
    expect(blocked.status).toBe(403);
    expect(errorOf(blocked).code).toBe('host_cannot_play');
  });

  it('logs out by clearing the admin cookie and deleting the session', async () => {
    const host = new TestClient(test.app);
    const created = await createRoom(host);
    const logout = await host.request(
      'DELETE',
      `/api/rooms/${created.room.joinCode}/admin/session`,
    );
    expect(logout.status).toBe(200);
    expect(host.cookie('tl_admin')).toBeUndefined();
    const admin = await host.request(
      'GET',
      `/api/rooms/${created.room.joinCode}/admin`,
    );
    expect(admin.status).toBe(401);
  });

  it('normalizes nicknames and validates length', async () => {
    const player = await createPlayerClient(test.app);
    const updated = await player.client.request('PATCH', '/api/player', {
      json: { nickname: '  Alice   A  ' },
    });
    expect(updated.status).toBe(200);
    expect((updated.data as { nickname: string }).nickname).toBe('Alice A');

    const blank = await player.client.request('PATCH', '/api/player', {
      json: { nickname: '   ' },
    });
    expect(blank.status).toBe(400);
    expect(errorOf(blank).code).toBe('validation_error');

    const tooLong = await player.client.request('PATCH', '/api/player', {
      json: { nickname: 'x'.repeat(21) },
    });
    expect(tooLong.status).toBe(400);
    expect(errorOf(tooLong).code).toBe('validation_error');
  });

  it('rejects unknown body fields and invalid path parameters', async () => {
    const host = new TestClient(test.app);
    const extra = await host.request('POST', '/api/rooms', {
      json: { unexpected: true },
    });
    expect(extra.status).toBe(400);
    expect(errorOf(extra).code).toBe('validation_error');

    const badParam = await host.request('GET', '/api/rooms/abc');
    expect(badParam.status).toBe(400);
    expect(errorOf(badParam).code).toBe('validation_error');

    const missing = await host.request('GET', '/api/rooms/123456');
    expect(missing.status).toBe(404);
    expect(errorOf(missing).code).toBe('room_not_found');
  });
});
