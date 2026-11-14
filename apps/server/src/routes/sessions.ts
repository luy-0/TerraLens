import type { FastifyInstance, FastifyRequest } from 'fastify';
import {
  PhaseActionRequestSchema,
  SubmitAnswerRequestSchema,
  type PhaseActionRequest,
  type QuestionResultResponse,
  type RankingsResponse,
  type RoomHistoryResponse,
  type HistoryDetailResponse,
  type SessionAdminView,
  type SessionPlayerView,
  type SubmitAnswerRequest,
  type SubmitAnswerResponse,
} from '@terralens/contracts';
import type { AppContext } from '../context.js';
import type { RoomRow } from '../db/schema.js';
import { normalizeIdempotencyKey, type SessionViewer } from '../services/session.service.js';
import {
  assertPlayerNotHost,
  fschema,
  historyParamsSchema,
  joinCodeParamsSchema,
  sessionParamsSchema,
} from './helpers.js';

interface JoinCodeParams {
  joinCode: string;
}

interface SessionParams {
  joinCode: string;
  sessionId: string;
}

const phaseActionSchema = fschema(PhaseActionRequestSchema);

function resolveViewer(
  context: AppContext,
  request: FastifyRequest,
  room: RoomRow,
): SessionViewer {
  const admin = context.services.identity.getAdmin(request);
  if (admin?.room.id === room.id) {
    return { kind: 'admin' };
  }
  const player = context.services.identity.requirePlayer(request);
  return { kind: 'player', player: player.player };
}

export async function registerSessionRoutes(
  app: FastifyInstance,
  context: AppContext,
): Promise<void> {
  const { identity, rooms, sessions } = context.services;

  app.post(
    '/api/rooms/:joinCode/sessions',
    { schema: { params: joinCodeParamsSchema } },
    async (
      request: FastifyRequest<{ Params: JoinCodeParams }>,
      reply,
    ): Promise<SessionAdminView> => {
      const room = rooms.getByJoinCode(request.params.joinCode);
      identity.requireAdmin(request, room);
      const view = sessions.createSession(room);
      reply.code(201);
      return view;
    },
  );

  app.get(
    '/api/rooms/:joinCode/session',
    { schema: { params: joinCodeParamsSchema } },
    async (
      request: FastifyRequest<{ Params: JoinCodeParams }>,
    ): Promise<SessionAdminView | SessionPlayerView> => {
      const room = rooms.getByJoinCode(request.params.joinCode);
      const viewer = resolveViewer(context, request, room);
      if (viewer.kind === 'admin') {
        return sessions.getLatestAdminView(room);
      }
      return sessions.getLatestPlayerView(room, viewer.player);
    },
  );

  app.get(
    '/api/rooms/:joinCode/session/results',
    { schema: { params: joinCodeParamsSchema } },
    async (
      request: FastifyRequest<{ Params: JoinCodeParams }>,
    ): Promise<QuestionResultResponse> => {
      const room = rooms.getByJoinCode(request.params.joinCode);
      const viewer = resolveViewer(context, request, room);
      return sessions.getResults(room, viewer);
    },
  );

  app.post(
    '/api/rooms/:joinCode/join',
    { schema: { params: joinCodeParamsSchema } },
    async (
      request: FastifyRequest<{ Params: JoinCodeParams }>,
    ): Promise<SessionPlayerView> => {
      const room = rooms.getByJoinCode(request.params.joinCode);
      const player = identity.requirePlayer(request);
      assertPlayerNotHost(context, request, room);
      return sessions.join(room, player.player);
    },
  );

  app.put(
    '/api/rooms/:joinCode/session/submissions',
    {
      schema: {
        params: joinCodeParamsSchema,
        body: fschema(SubmitAnswerRequestSchema),
      },
    },
    async (
      request: FastifyRequest<{
        Params: JoinCodeParams;
        Body: SubmitAnswerRequest;
      }>,
    ): Promise<SubmitAnswerResponse> => {
      const room = rooms.getByJoinCode(request.params.joinCode);
      const player = identity.requirePlayer(request);
      assertPlayerNotHost(context, request, room);
      return sessions.submit(room, player.player, request.body);
    },
  );

  app.post(
    '/api/rooms/:joinCode/sessions/:sessionId/start',
    { schema: { params: sessionParamsSchema, body: phaseActionSchema } },
    async (
      request: FastifyRequest<{
        Params: SessionParams;
        Body: PhaseActionRequest;
      }>,
    ): Promise<SessionAdminView> => {
      const room = rooms.getByJoinCode(request.params.joinCode);
      identity.requireAdmin(request, room);
      return sessions.start(
        room,
        request.params.sessionId,
        request.body.expectedPhaseVersion,
        normalizeIdempotencyKey(request.headers['idempotency-key']),
      );
    },
  );

  app.post(
    '/api/rooms/:joinCode/sessions/:sessionId/end-question',
    { schema: { params: sessionParamsSchema, body: phaseActionSchema } },
    async (
      request: FastifyRequest<{
        Params: SessionParams;
        Body: PhaseActionRequest;
      }>,
    ): Promise<SessionAdminView> => {
      const room = rooms.getByJoinCode(request.params.joinCode);
      identity.requireAdmin(request, room);
      return sessions.endQuestion(
        room,
        request.params.sessionId,
        request.body.expectedPhaseVersion,
        normalizeIdempotencyKey(request.headers['idempotency-key']),
      );
    },
  );

  app.post(
    '/api/rooms/:joinCode/sessions/:sessionId/next-question',
    { schema: { params: sessionParamsSchema, body: phaseActionSchema } },
    async (
      request: FastifyRequest<{
        Params: SessionParams;
        Body: PhaseActionRequest;
      }>,
    ): Promise<SessionAdminView> => {
      const room = rooms.getByJoinCode(request.params.joinCode);
      identity.requireAdmin(request, room);
      return sessions.nextQuestion(
        room,
        request.params.sessionId,
        request.body.expectedPhaseVersion,
        normalizeIdempotencyKey(request.headers['idempotency-key']),
      );
    },
  );

  app.post(
    '/api/rooms/:joinCode/sessions/:sessionId/finish',
    { schema: { params: sessionParamsSchema, body: phaseActionSchema } },
    async (
      request: FastifyRequest<{
        Params: SessionParams;
        Body: PhaseActionRequest;
      }>,
    ): Promise<SessionAdminView> => {
      const room = rooms.getByJoinCode(request.params.joinCode);
      identity.requireAdmin(request, room);
      return sessions.finish(
        room,
        request.params.sessionId,
        request.body.expectedPhaseVersion,
        normalizeIdempotencyKey(request.headers['idempotency-key']),
      );
    },
  );

  app.get(
    '/api/rooms/:joinCode/sessions/:sessionId/rankings',
    { schema: { params: sessionParamsSchema } },
    async (
      request: FastifyRequest<{ Params: SessionParams }>,
    ): Promise<RankingsResponse> => {
      const room = rooms.getByJoinCode(request.params.joinCode);
      const viewer = resolveViewer(context, request, room);
      return sessions.getRankings(room, request.params.sessionId, viewer);
    },
  );

  app.get(
    '/api/rooms/:joinCode/history',
    { schema: { params: joinCodeParamsSchema } },
    async (
      request: FastifyRequest<{ Params: JoinCodeParams }>,
    ): Promise<RoomHistoryResponse> => {
      const room = rooms.getByJoinCode(request.params.joinCode);
      identity.requireAdmin(request, room);
      return sessions.getHistory(room);
    },
  );

  app.get(
    '/api/rooms/:joinCode/history/:sessionId',
    { schema: { params: historyParamsSchema } },
    async (
      request: FastifyRequest<{ Params: SessionParams }>,
    ): Promise<HistoryDetailResponse> => {
      const room = rooms.getByJoinCode(request.params.joinCode);
      identity.requireAdmin(request, room);
      return sessions.getHistoryDetail(room, request.params.sessionId);
    },
  );
}
