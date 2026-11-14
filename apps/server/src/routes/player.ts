import type { FastifyInstance, FastifyRequest } from 'fastify';
import {
  UpdatePlayerRequestSchema,
  type Player,
  type PlayerSessionResponse,
  type UpdatePlayerRequest,
} from '@terralens/contracts';
import type { AppContext } from '../context.js';
import { PLAYER_COOKIE, setSessionCookie } from '../auth/cookies.js';
import { fschema } from './helpers.js';
import { toIsoRequired } from '../lib/time.js';

const PLAYER_IDENTITY_NOTICE =
  '玩家身份由浏览器 Cookie 自动维持，有效期 30 天；无账号、密码、邮箱或找回渠道。刷新或重连会恢复同一身份。';

export async function registerPlayerRoutes(
  app: FastifyInstance,
  context: AppContext,
): Promise<void> {
  app.get('/api/player', async (request, reply): Promise<PlayerSessionResponse> => {
    const issued = context.services.identity.getOrCreatePlayer(request);
    if (issued.token) {
      setSessionCookie(
        reply,
        PLAYER_COOKIE,
        issued.token,
        issued.identity.expiresAt,
        context.config,
      );
    }
    const result = context.services.identity.toPlayerSessionResult(issued);
    return {
      player: result.player,
      sessionExpiresAt: toIsoRequired(result.expiresAt),
      identityNotice: PLAYER_IDENTITY_NOTICE,
    };
  });

  app.patch(
    '/api/player',
    { schema: { body: fschema(UpdatePlayerRequestSchema) } },
    async (
      request: FastifyRequest<{ Body: UpdatePlayerRequest }>,
    ): Promise<Player> => {
      const identity = context.services.identity.requirePlayer(request);
      return context.services.identity.updateNickname(
        identity.player.id,
        request.body.nickname,
      );
    },
  );
}
