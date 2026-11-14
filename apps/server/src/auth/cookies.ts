import '@fastify/cookie';
import type { FastifyReply } from 'fastify';
import type { AppConfig } from '../config.js';

export const PLAYER_COOKIE = 'tl_player';
export const ADMIN_COOKIE = 'tl_admin';

export function setSessionCookie(
  reply: FastifyReply,
  name: string,
  token: string,
  expiresAt: number,
  config: AppConfig,
): void {
  reply.setCookie(name, token, {
    path: '/',
    httpOnly: true,
    sameSite: 'lax',
    secure: config.cookieSecure,
    expires: new Date(expiresAt),
  });
}

export function clearSessionCookie(reply: FastifyReply, name: string): void {
  reply.clearCookie(name, { path: '/' });
}
