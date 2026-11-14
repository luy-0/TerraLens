import type { FastifyInstance, FastifyRequest } from 'fastify';
import {
  AdminLoginRequestSchema,
  CreateRoomRequestSchema,
  UpdateQuestionOrderRequestSchema,
  UpdateRoomSettingsRequestSchema,
  type AdminLoginRequest,
  type AdminLoginResponse,
  type AdminLogoutResponse,
  type CopyRoomResponse,
  type CreateRoomRequest,
  type CreateRoomResponse,
  type PublicRoomInfo,
  type QuestionOrderResponse,
  type RoomAdminView,
  type UpdateQuestionOrderRequest,
  type UpdateRoomSettingsRequest,
} from '@terralens/contracts';
import type { AppContext } from '../context.js';
import {
  ADMIN_COOKIE,
  clearSessionCookie,
  setSessionCookie,
} from '../auth/cookies.js';
import { ApiError } from '../lib/errors.js';
import { unauthorized } from '../lib/errors.js';
import { toIsoRequired } from '../lib/time.js';
import { fschema, joinCodeParamsSchema } from './helpers.js';

interface JoinCodeParams {
  joinCode: string;
}

export async function registerRoomRoutes(
  app: FastifyInstance,
  context: AppContext,
): Promise<void> {
  const { identity, rooms, sessions } = context.services;

  app.get(
    '/api/rooms/:joinCode',
    { schema: { params: joinCodeParamsSchema } },
    async (
      request: FastifyRequest<{ Params: JoinCodeParams }>,
    ): Promise<PublicRoomInfo> => {
      return rooms.getPublicInfo(request.params.joinCode);
    },
  );

  app.post(
    '/api/rooms',
    { schema: { body: fschema(CreateRoomRequestSchema) } },
    async (
      request: FastifyRequest<{ Body: CreateRoomRequest }>,
      reply,
    ): Promise<CreateRoomResponse> => {
      const body = request.body ?? {};
      const { room, managementKey } = rooms.createRoom(body.settings ?? {});
      reply.code(201);
      const adminSession = identity.createAdminSession(room.id);
      setSessionCookie(
        reply,
        ADMIN_COOKIE,
        adminSession.token,
        adminSession.expiresAt,
        context.config,
      );
      return {
        room: rooms.getAdminView(room),
        managementKey,
        adminSessionExpiresAt: toIsoRequired(adminSession.expiresAt),
      };
    },
  );

  app.post(
    '/api/rooms/:joinCode/admin/session',
    {
      schema: {
        params: joinCodeParamsSchema,
        body: fschema(AdminLoginRequestSchema),
      },
    },
    async (
      request: FastifyRequest<{
        Params: JoinCodeParams;
        Body: AdminLoginRequest;
      }>,
      reply,
    ): Promise<AdminLoginResponse> => {
      let room;
      try {
        room = rooms.getByJoinCode(request.params.joinCode);
      } catch (error) {
        if (error instanceof ApiError && error.code === 'room_not_found') {
          throw unauthorized(
            'invalid_credentials',
            '房间号或管理 Key 不正确。',
          );
        }
        throw error;
      }
      if (!identity.verifyManagementKey(room, request.body.managementKey)) {
        throw unauthorized('invalid_credentials', '房间号或管理 Key 不正确。');
      }
      const player = identity.getPlayer(request);
      const adminSession = identity.createAdminSession(room.id);
      setSessionCookie(
        reply,
        ADMIN_COOKIE,
        adminSession.token,
        adminSession.expiresAt,
        context.config,
      );
      // 房主只主持：同一浏览器先以玩家身份加入时，登录管理后从当前赛次移除。
      if (player) {
        sessions.removePlayerFromActiveSession(room, player.player.id);
      }
      return {
        room: rooms.getAdminView(room),
        adminSessionExpiresAt: toIsoRequired(adminSession.expiresAt),
      };
    },
  );

  app.delete(
    '/api/rooms/:joinCode/admin/session',
    { schema: { params: joinCodeParamsSchema } },
    async (
      request: FastifyRequest<{ Params: JoinCodeParams }>,
      reply,
    ): Promise<AdminLogoutResponse> => {
      const room = rooms.getByJoinCode(request.params.joinCode);
      const admin = identity.getAdmin(request);
      if (admin?.room.id === room.id) {
        identity.deleteAdminSession(request);
      }
      clearSessionCookie(reply, ADMIN_COOKIE);
      return { ok: true };
    },
  );

  app.get(
    '/api/rooms/:joinCode/admin',
    { schema: { params: joinCodeParamsSchema } },
    async (
      request: FastifyRequest<{ Params: JoinCodeParams }>,
    ): Promise<RoomAdminView> => {
      const room = rooms.getByJoinCode(request.params.joinCode);
      identity.requireAdmin(request, room);
      return rooms.getAdminView(room);
    },
  );

  app.patch(
    '/api/rooms/:joinCode/settings',
    {
      schema: {
        params: joinCodeParamsSchema,
        body: fschema(UpdateRoomSettingsRequestSchema),
      },
    },
    async (
      request: FastifyRequest<{
        Params: JoinCodeParams;
        Body: UpdateRoomSettingsRequest;
      }>,
    ): Promise<RoomAdminView> => {
      const room = rooms.getByJoinCode(request.params.joinCode);
      identity.requireAdmin(request, room);
      const updated = rooms.updateSettings(room, request.body);
      sessions.syncWaitingSession(updated);
      return rooms.getAdminView(updated);
    },
  );

  app.put(
    '/api/rooms/:joinCode/questions/order',
    {
      schema: {
        params: joinCodeParamsSchema,
        body: fschema(UpdateQuestionOrderRequestSchema),
      },
    },
    async (
      request: FastifyRequest<{
        Params: JoinCodeParams;
        Body: UpdateQuestionOrderRequest;
      }>,
    ): Promise<QuestionOrderResponse> => {
      const room = rooms.getByJoinCode(request.params.joinCode);
      identity.requireAdmin(request, room);
      const updated = rooms.setQuestionOrder(room, request.body.questionIds);
      sessions.syncWaitingSession(updated);
      return { questionIds: updated.questionIdsJson };
    },
  );

  app.post(
    '/api/rooms/:joinCode/copy',
    { schema: { params: joinCodeParamsSchema } },
    async (
      request: FastifyRequest<{ Params: JoinCodeParams }>,
      reply,
    ): Promise<CopyRoomResponse> => {
      const source = rooms.getByJoinCode(request.params.joinCode);
      identity.requireAdmin(request, source);
      const copied = rooms.copyRoom(source);
      const adminSession = identity.createAdminSession(copied.room.id);
      reply.code(201);
      setSessionCookie(
        reply,
        ADMIN_COOKIE,
        adminSession.token,
        adminSession.expiresAt,
        context.config,
      );
      return {
        room: rooms.getAdminView(copied.room),
        managementKey: copied.managementKey,
        adminSessionExpiresAt: toIsoRequired(adminSession.expiresAt),
      };
    },
  );
}
