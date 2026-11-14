import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startTestApp, type TestApp, TestClient, setupRoom } from './helpers.js';

describe('server smoke', () => {
  let test: TestApp;
  beforeAll(async () => {
    test = await startTestApp();
  });
  afterAll(async () => {
    await test.cleanup();
  });

  it('serves health', async () => {
    const client = new TestClient(test.app);
    const response = await client.request('GET', '/api/health');
    expect(response.status).toBe(200);
    expect(response.data).toMatchObject({ status: 'ok' });
  });

  it('creates a room, questions, session and starts', async () => {
    const fixture = await setupRoom(test.app, {
      questionCount: 1,
      answerDurationSeconds: 10,
    });
    const created = await fixture.host.request(
      'POST',
      `/api/rooms/${fixture.joinCode}/sessions`,
      { json: {} },
    );
    expect(created.status).toBe(201);
    const session = created.data as { id: string; phase: string; phaseVersion: number };
    expect(session.phase).toBe('waiting');
    const started = await fixture.host.request(
      'POST',
      `/api/rooms/${fixture.joinCode}/sessions/${session.id}/start`,
      { json: { expectedPhaseVersion: session.phaseVersion } },
    );
    expect(started.status).toBe(200);
    expect((started.data as { phase: string }).phase).toBe('answering');
    expect((started.data as { currentQuestion: unknown }).currentQuestion).toMatchObject({
      revealed: false,
    });
  });
});
