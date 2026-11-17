import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import {
  AdminKeyRecoveryRequestSchema,
  AdminLoginRequestSchema,
  CreateRoomRequestSchema,
  UpdateQuestionOrderRequestSchema,
  UpdateRoomSettingsRequestSchema,
  type AdminKeyRecoveryRequest,
  type AdminKeyRecoveryResponse,
  type AdminLoginRequest,
  type AdminLoginResponse,
  type AdminLogoutResponse,
  type AdminManagementKeyResponse,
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
import type { RoomRow } from '../db/schema.js';
import {
  ADMIN_COOKIE,
  clearSessionCookie,
  setSessionCookie,
} from '../auth/cookies.js';
import { ApiError } from '../lib/errors.js';
import { badRequest, unauthorized } from '../lib/errors.js';
import { toIsoRequired } from '../lib/time.js';
import { fschema, joinCodeParamsSchema } from './helpers.js';

interface JoinCodeParams {
  joinCode: string;
}

/**
 * Fastify 默认会把字符串形式的标量强制转换成 schema 类型（coerceTypes），
 * 这会让 `"true"` 被当作合法布尔值、掩盖客户端类型错误。房间设置属于
 * 房间级持久配置，宁可拒绝隐式转换：在校验前按原始 JSON 类型严格检查。
 */
function assertStrictRoomSettingsTypes(settings: unknown): void {
  if (
    settings === null ||
    typeof settings !== 'object' ||
    Array.isArray(settings)
  ) {
    return;
  }
  const record = settings as Record<string, unknown>;
  if (
    'answerDurationSeconds' in record &&
    typeof record.answerDurationSeconds !== 'number'
  ) {
    throw badRequest('answerDurationSeconds 必须是数字。');
  }
  if (
    'enableCitySearch' in record &&
    typeof record.enableCitySearch !== 'boolean'
  ) {
    throw badRequest('enableCitySearch 必须是布尔值。');
  }
  if (
    'enablePreciseSearch' in record &&
    typeof record.enablePreciseSearch !== 'boolean'
  ) {
    throw badRequest('enablePreciseSearch 必须是布尔值。');
  }
  if ('displayName' in record && typeof record.displayName !== 'string') {
    throw badRequest('displayName 必须是字符串。');
  }
}

/**
 * 为已验证的房间签发管理 Cookie。全局 Key 恢复与旧版按房间登录共用，
 * 确保“同一浏览器先玩后主持时退出当前赛次名单”的行为一致。
 */
function openAdminSession(
  context: AppContext,
  request: FastifyRequest,
  reply: FastifyReply,
  room: RoomRow,
): { room: RoomAdminView; adminSessionExpiresAt: string } {
  const { identity, rooms, sessions } = context.services;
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

  app.post<{ Body: CreateRoomRequest }>(
    '/api/rooms',
    {
      preValidation: async (request) => {
        const body = request.body as CreateRoomRequest | undefined;
        assertStrictRoomSettingsTypes(body?.settings);
      },
      schema: { body: fschema(CreateRoomRequestSchema) },
    },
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
    '/api/admin/session',
    { schema: { body: fschema(AdminKeyRecoveryRequestSchema) } },
    async (
      request: FastifyRequest<{ Body: AdminKeyRecoveryRequest }>,
      reply,
    ): Promise<AdminKeyRecoveryResponse> => {
      const room = rooms.findByManagementKey(request.body.managementKey);
      if (!room) {
        throw unauthorized('invalid_credentials', '管理 Key 不正确。');
      }
      const session = openAdminSession(context, request, reply, room);
      return {
        ...session,
        navigation: {
          joinCode: room.joinCode,
          managePath: `/manage/${room.joinCode}`,
        },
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
      const verified = rooms.verifyManagementKey(room, request.body.managementKey);
      if (!verified) {
        throw unauthorized('invalid_credentials', '房间号或管理 Key 不正确。');
      }
      return openAdminSession(context, request, reply, verified);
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

  app.get(
    '/api/rooms/:joinCode/admin/key',
    { schema: { params: joinCodeParamsSchema } },
    async (
      request: FastifyRequest<{ Params: JoinCodeParams }>,
      reply,
    ): Promise<AdminManagementKeyResponse> => {
      const room = rooms.getByJoinCode(request.params.joinCode);
      const admin = identity.requireAdmin(request, room);
      reply.header('Cache-Control', 'no-store');
      return { managementKey: admin.room.managementKey };
    },
  );

  app.patch<{ Params: JoinCodeParams; Body: UpdateRoomSettingsRequest }>(
    '/api/rooms/:joinCode/settings',
    {
      preValidation: async (request) => {
        assertStrictRoomSettingsTypes(request.body);
      },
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
      const previousDisplayName = room.displayName;
      const updated = rooms.updateSettings(room, request.body);
      const synced = sessions.syncWaitingSession(updated);
      if (!synced && updated.displayName !== previousDisplayName) {
        sessions.publishRoomStateFor(updated);
      }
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
