import type { FastifyInstance, FastifyRequest } from 'fastify';
import {
  CreateQuestionRequestSchema,
  UpdateQuestionRequestSchema,
  type CreateQuestionRequest,
  type QuestionAdmin,
  type QuestionListResponse,
  type UpdateQuestionRequest,
} from '@terralens/contracts';
import type { AppContext } from '../context.js';
import {
  fschema,
  joinCodeParamsSchema,
  questionParamsSchema,
} from './helpers.js';

interface JoinCodeParams {
  joinCode: string;
}

interface QuestionParams {
  joinCode: string;
  questionId: string;
}

export async function registerQuestionRoutes(
  app: FastifyInstance,
  context: AppContext,
): Promise<void> {
  const { identity, rooms, questions } = context.services;

  app.get(
    '/api/rooms/:joinCode/questions',
    { schema: { params: joinCodeParamsSchema } },
    async (
      request: FastifyRequest<{ Params: JoinCodeParams }>,
    ): Promise<QuestionListResponse> => {
      const room = rooms.getByJoinCode(request.params.joinCode);
      identity.requireAdmin(request, room);
      return questions.list(room);
    },
  );

  app.post(
    '/api/rooms/:joinCode/questions',
    {
      schema: {
        params: joinCodeParamsSchema,
        body: fschema(CreateQuestionRequestSchema),
      },
    },
    async (
      request: FastifyRequest<{
        Params: JoinCodeParams;
        Body: CreateQuestionRequest;
      }>,
      reply,
    ): Promise<QuestionAdmin> => {
      const room = rooms.getByJoinCode(request.params.joinCode);
      identity.requireAdmin(request, room);
      const player = identity.getPlayer(request);
      const created = questions.create(room, request.body, player?.player.id ?? null);
      reply.code(201);
      return created;
    },
  );

  app.patch(
    '/api/rooms/:joinCode/questions/:questionId',
    {
      schema: {
        params: questionParamsSchema,
        body: fschema(UpdateQuestionRequestSchema),
      },
    },
    async (
      request: FastifyRequest<{
        Params: QuestionParams;
        Body: UpdateQuestionRequest;
      }>,
    ): Promise<QuestionAdmin> => {
      const room = rooms.getByJoinCode(request.params.joinCode);
      identity.requireAdmin(request, room);
      return questions.update(room, request.params.questionId, request.body);
    },
  );

  app.delete(
    '/api/rooms/:joinCode/questions/:questionId',
    { schema: { params: questionParamsSchema } },
    async (
      request: FastifyRequest<{ Params: QuestionParams }>,
      reply,
    ): Promise<void> => {
      const room = rooms.getByJoinCode(request.params.joinCode);
      identity.requireAdmin(request, room);
      questions.delete(room, request.params.questionId);
      reply.code(204).send();
    },
  );
}
