import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { HeartbeatEvent } from '@terralens/contracts';
import type { AppContext } from '../context.js';
import { unauthorized } from '../lib/errors.js';
import { toIsoRequired } from '../lib/time.js';
import { joinCodeParamsSchema } from './helpers.js';

interface JoinCodeParams {
  joinCode: string;
}

export async function registerEventRoutes(
  app: FastifyInstance,
  context: AppContext,
): Promise<void> {
  const { identity, rooms, sessions, hub } = context.services;

  app.get(
    '/api/rooms/:joinCode/events',
    { schema: { params: joinCodeParamsSchema } },
    async (
      request: FastifyRequest<{ Params: JoinCodeParams }>,
      reply,
    ): Promise<void> => {
      const room = rooms.getByJoinCode(request.params.joinCode);
      const admin = identity.getAdmin(request);
      const isRoomAdmin = admin?.room.id === room.id;
      const player = identity.getPlayer(request);
      if (!isRoomAdmin && !player) {
        throw unauthorized(
          'player_required',
          '需要玩家或该房间的管理会话才能订阅房间事件。',
        );
      }

      const initial = sessions.getRoomState(room);

      reply.hijack();
      const response = reply.raw;
      response.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no',
      });
      response.write('retry: 3000\n\n');

      let closed = false;
      const writeEvent = (eventName: string, payload: unknown): void => {
        if (closed || response.writableEnded) return;
        try {
          response.write(
            `event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`,
          );
        } catch {
          cleanup();
        }
      };
      const unsubscribe = hub.subscribe(room.id, writeEvent);
      const heartbeat = setInterval(() => {
        const event: HeartbeatEvent = {
          type: 'heartbeat',
          serverNow: toIsoRequired(context.clock.now()),
        };
        writeEvent('heartbeat', event);
      }, 15_000);
      heartbeat.unref();

      const cleanup = (): void => {
        if (closed) return;
        closed = true;
        clearInterval(heartbeat);
        unsubscribe();
        if (!response.writableEnded) {
          response.end();
        }
      };

      response.on('close', cleanup);
      response.on('error', cleanup);
      request.raw.on('aborted', cleanup);

      writeEvent('room-state', initial);
    },
  );
}
