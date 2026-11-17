import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AddressInfo } from 'node:net';
import type { RoomStateEvent, SessionAdminView } from '@terralens/contracts';
import {
  createPlayerClient,
  createSession,
  joinGame,
  setupRoom,
  startSession,
  startTestApp,
  submitAnswer,
  type TestApp,
} from './helpers.js';

interface SseEvent {
  event: string;
  data: unknown;
}

function createSseReader(response: Response): {
  next(timeoutMs?: number): Promise<SseEvent>;
  close(): Promise<void>;
} {
  if (!response.body) throw new Error('SSE 响应没有 body');
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  return {
    async next(timeoutMs = 5000): Promise<SseEvent> {
      const deadline = Date.now() + timeoutMs;
      for (;;) {
        const boundary = buffer.indexOf('\n\n');
        if (boundary >= 0) {
          const raw = buffer.slice(0, boundary);
          buffer = buffer.slice(boundary + 2);
          let event = 'message';
          const dataLines: string[] = [];
          for (const line of raw.split('\n')) {
            if (line.startsWith('event:')) event = line.slice(6).trim();
            else if (line.startsWith('data:')) dataLines.push(line.slice(5).trimStart());
          }
          const dataText = dataLines.join('\n');
          if (!dataText) continue;
          return {
            event,
            data: JSON.parse(dataText),
          };
        }
        const remaining = deadline - Date.now();
        if (remaining <= 0) throw new Error('SSE 读取超时');
        const read = await Promise.race([
          reader.read(),
          new Promise<never>((_, reject) => {
            setTimeout(() => reject(new Error('SSE 读取超时')), remaining);
          }),
        ]);
        if (read.done) throw new Error('SSE 连接已关闭');
        buffer += decoder.decode(read.value, { stream: true });
      }
    },
    async close(): Promise<void> {
      await reader.cancel().catch(() => undefined);
    },
  };
}

describe('SSE room-state notifications', () => {
  let test: TestApp;
  beforeAll(async () => {
    test = await startTestApp();
  });
  afterAll(async () => {
    test.app.server.closeAllConnections?.();
    await test.cleanup();
  });

  it('streams safe room summaries on join, start and submit', async () => {
    await test.app.listen({ host: '127.0.0.1', port: 0 });
    const address = test.app.server.address();
    if (!address || typeof address === 'string') {
      throw new Error('无法读取监听地址');
    }
    const baseUrl = `http://127.0.0.1:${(address as AddressInfo).port}`;
    const fixture = await setupRoom(test.app, {
      questionCount: 1,
      answerDurationSeconds: 10,
    });
    const player = await createPlayerClient(test.app, 'SSE 玩家');
    const session = await createSession(fixture.host, fixture.joinCode);
    const eventsUrl = `${baseUrl}/api/rooms/${fixture.joinCode}/events`;

    const anonymous = await fetch(eventsUrl);
    expect(anonymous.status).toBe(401);
    const anonymousBody = (await anonymous.json()) as {
      error: { code: string };
    };
    expect(anonymousBody.error.code).toBe('player_required');

    const controller = new AbortController();
    const response = await fetch(eventsUrl, {
      headers: { cookie: `tl_admin=${fixture.host.cookie('tl_admin') ?? ''}` },
      signal: controller.signal,
    });
    expect(response.status).toBe(200);
    expect(String(response.headers.get('content-type'))).toContain(
      'text/event-stream',
    );
    expect(String(response.headers.get('cache-control'))).toContain('no-cache');
    expect(response.headers.get('x-accel-buffering')).toBe('no');
    const sse = createSseReader(response);
    let reconnect: (() => Promise<void>) | null = null;
    try {
      const initial = await sse.next();
      expect(initial.event).toBe('room-state');
      const initialData = initial.data as RoomStateEvent;
      expect(initialData.roomCode).toBe(fixture.joinCode);
      expect(initialData.roomDisplayName).toBe('');
      expect(initialData.session?.phase).toBe('waiting');
      expect(initialData.session?.playerCount).toBe(0);

      const renamed = await fixture.host.request(
        'PATCH',
        `/api/rooms/${fixture.joinCode}/settings`,
        { json: { displayName: '  SSE 房间  ' } },
      );
      expect(renamed.status).toBe(200);
      const renameEvent = await sse.next();
      expect(renameEvent.event).toBe('room-state');
      const renameData = renameEvent.data as RoomStateEvent;
      expect(renameData.roomCode).toBe(fixture.joinCode);
      expect(renameData.roomDisplayName).toBe('SSE 房间');
      expect(renameData.session?.phase).toBe('waiting');

      await joinGame(player.client, fixture.joinCode);
      const joined = await sse.next();
      expect(joined.event).toBe('room-state');
      const joinedData = joined.data as RoomStateEvent;
      expect(joinedData.session?.phase).toBe('waiting');
      expect(joinedData.session?.playerCount).toBe(1);

      const started = await startSession(
        fixture.host,
        fixture.joinCode,
        session.id,
        session.phaseVersion,
      );
      const startEvent = await sse.next();
      expect(startEvent.event).toBe('room-state');
      const startData = startEvent.data as RoomStateEvent;
      expect(startData.session?.phase).toBe('answering');
      expect(startData.session?.currentIndex).toBe(0);
      expect(startData.session?.submissionCount).toBe(0);

      await submitAnswer(
        player.client,
        fixture.joinCode,
        fixture.questionIds[0] ?? '',
        fixture.answers[0] ?? { lat: 0, lng: 0 },
      );
      const submitEvent = await sse.next();
      expect(submitEvent.event).toBe('room-state');
      const submitData = submitEvent.data as RoomStateEvent;
      expect(submitData.session?.phase).toBe('answering');
      expect(submitData.session?.submissionCount).toBe(1);

      for (const payload of [
        initial.data,
        renameEvent.data,
        joined.data,
        startEvent.data,
        submitEvent.data,
      ]) {
        const serialized = JSON.stringify(payload);
        expect(serialized).not.toMatch(
          /"answer"|"lat"|"lng"|"nickname"|"locationName"/,
        );
        expect(serialized).not.toContain(fixture.managementKey);
      }

      await sse.close();
      controller.abort();

      const reconnectController = new AbortController();
      const reconnectResponse = await fetch(eventsUrl, {
        headers: {
          cookie: `tl_player=${player.client.cookie('tl_player') ?? ''}`,
        },
        signal: reconnectController.signal,
      });
      expect(reconnectResponse.status).toBe(200);
      const reconnectSse = createSseReader(reconnectResponse);
      reconnect = async () => {
        await reconnectSse.close();
        reconnectController.abort();
      };
      const snapshot = await reconnectSse.next();
      expect(snapshot.event).toBe('room-state');
      const snapshotData = snapshot.data as RoomStateEvent;
      expect(snapshotData.session?.phase).toBe('answering');
      expect(snapshotData.session?.submissionCount).toBe(1);
      expect(started.currentQuestion?.id).toBe(fixture.questionIds[0]);

      await reconnect();
      reconnect = null;
    } finally {
      await sse.close();
      controller.abort();
      if (reconnect) await reconnect();
      test.app.server.closeAllConnections?.();
    }
  });
});
