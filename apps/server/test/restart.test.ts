import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { rm } from 'node:fs/promises';
import { eq } from 'drizzle-orm';
import type {
  QuestionResultResponse,
  SessionAdminView,
  SessionPlayerView,
} from '@terralens/contracts';
import {
  createPlayerClient,
  createSession,
  getSession,
  joinGame,
  setupRoom,
  startSession,
  startTestApp,
  submitAnswer,
  TestClient,
  type TestApp,
} from './helpers.js';
import { createTestClock } from '../src/lib/clock.js';
import { gameSessions } from '../src/db/schema.js';

describe('restart recovery', () => {
  it('settles an expired question once on startup and never auto-advances', async () => {
    const first = await startTestApp();
    const dir = first.dir;
    let active: TestApp | null = first;
    try {
      const fixture = await setupRoom(first.app, {
        questionCount: 2,
        answerDurationSeconds: 10,
      });
      const player = await createPlayerClient(first.app, '重启玩家');
      const session = await createSession(fixture.host, fixture.joinCode);
      await joinGame(player.client, fixture.joinCode);
      const started = await startSession(
        fixture.host,
        fixture.joinCode,
        session.id,
        session.phaseVersion,
      );
      const submit = await submitAnswer(
        player.client,
        fixture.joinCode,
        fixture.questionIds[0] ?? '',
        fixture.answers[0] ?? { lat: 0, lng: 0 },
      );
      expect(submit.status).toBe(200);
      const hostCookies = fixture.host.exportCookies();
      const playerCookies = player.client.exportCookies();
      first.clock.advance(10_000);
      expect(started.currentIndex).toBe(0);

      await first.close();
      active = null;

      const second = await startTestApp({
        dir,
        clock: createTestClock(first.clock.now()),
        startupRecovery: true,
      });
      active = second;
      const row = second.db.db
        .select()
        .from(gameSessions)
        .where(eq(gameSessions.id, session.id))
        .get();
      expect(row?.phase).toBe('question_result');
      expect(row?.phaseVersion).toBe(2);
      expect(row?.currentIndex).toBe(0);
      expect(row?.lastSettledIndex).toBe(0);
      expect(row?.deadlineAt).toBeNull();

      const host = new TestClient(second.app, hostCookies);
      const persistedKey = await host.request(
        'GET',
        `/api/rooms/${fixture.joinCode}/admin/key`,
      );
      expect(persistedKey.status).toBe(200);
      expect(
        (persistedKey.data as { managementKey: string }).managementKey,
      ).toBe(fixture.managementKey);
      const restoredPlayer = new TestClient(second.app, playerCookies);
      const view = (await getSession(
        restoredPlayer,
        fixture.joinCode,
      )) as SessionPlayerView;
      expect(view.phase).toBe('question_result');
      expect(view.phaseVersion).toBe(2);
      expect(view.currentIndex).toBe(0);
      expect(view.currentQuestion?.revealed).toBe(true);

      const results = await restoredPlayer.request<QuestionResultResponse>(
        'GET',
        `/api/rooms/${fixture.joinCode}/session/results`,
      );
      expect(results.status).toBe(200);
      expect(results.data.questionIndex).toBe(0);
      expect(results.data.submissions).toHaveLength(1);

      await second.close();
      active = null;

      const third = await startTestApp({
        dir,
        clock: createTestClock(second.clock.now()),
        startupRecovery: true,
      });
      active = third;
      const rowAfterSecondStart = third.db.db
        .select()
        .from(gameSessions)
        .where(eq(gameSessions.id, session.id))
        .get();
      expect(rowAfterSecondStart?.phase).toBe('question_result');
      expect(rowAfterSecondStart?.phaseVersion).toBe(2);
      expect(rowAfterSecondStart?.currentIndex).toBe(0);

      const hostThird = new TestClient(third.app, hostCookies);
      const viewThird = (await getSession(
        hostThird,
        fixture.joinCode,
      )) as SessionAdminView;
      expect(viewThird.phase).toBe('question_result');
      expect(viewThird.phaseVersion).toBe(2);
      expect(viewThird.currentQuestion?.index).toBe(0);
      expect(viewThird.canNextQuestion).toBe(true);
    } finally {
      if (active) await active.close();
      await rm(dir, { recursive: true, force: true });
    }
  });
});
