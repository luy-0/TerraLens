import type { FastifyRequest } from 'fastify';
import { and, eq, gt, lte } from 'drizzle-orm';
import type { Player } from '@terralens/contracts';
import type { AppConfig } from '../config.js';
import type { Clock } from '../lib/clock.js';
import type { Db } from '../db/client.js';
import {
  adminSessions,
  playerSessions,
  players,
  rooms,
  type PlayerRow,
  type RoomRow,
} from '../db/schema.js';
import {
  constantTimeEqualHex,
  hashSecret,
  newDefaultNickname,
  newEntityId,
  newSessionToken,
} from '../lib/ids.js';
import { badRequest, forbidden, unauthorized } from '../lib/errors.js';
import { toIsoRequired } from '../lib/time.js';
import { ADMIN_COOKIE, PLAYER_COOKIE } from './cookies.js';

export interface PlayerIdentity {
  player: PlayerRow;
  expiresAt: number;
  tokenHash: string;
}

export interface AdminIdentity {
  room: RoomRow;
  expiresAt: number;
  tokenHash: string;
}

export interface IssuedPlayerIdentity {
  identity: PlayerIdentity;
  token: string | null;
}

export interface PlayerSessionResult {
  player: Player;
  expiresAt: number;
  token: string | null;
}

export class IdentityService {
  constructor(
    private readonly db: Db,
    private readonly clock: Clock,
    private readonly config: AppConfig,
  ) {}

  getPlayer(request: FastifyRequest): PlayerIdentity | null {
    const token = request.cookies[PLAYER_COOKIE];
    if (!token) return null;
    const tokenHash = hashSecret(token);
    const now = this.clock.now();
    const row = this.db
      .select({
        player: players,
        expiresAt: playerSessions.expiresAt,
      })
      .from(playerSessions)
      .innerJoin(players, eq(playerSessions.playerId, players.id))
      .where(
        and(
          eq(playerSessions.tokenHash, tokenHash),
          gt(playerSessions.expiresAt, now),
        ),
      )
      .get();
    if (!row) {
      this.db
        .delete(playerSessions)
        .where(eq(playerSessions.tokenHash, tokenHash))
        .run();
      return null;
    }
    return {
      player: row.player,
      expiresAt: row.expiresAt,
      tokenHash,
    };
  }

  requirePlayer(request: FastifyRequest): PlayerIdentity {
    const identity = this.getPlayer(request);
    if (!identity) {
      throw unauthorized('player_required', '需要有效的玩家浏览器身份，请先获取玩家会话。');
    }
    return identity;
  }

  getOrCreatePlayer(request: FastifyRequest): IssuedPlayerIdentity {
    const existing = this.getPlayer(request);
    if (existing) {
      return { identity: existing, token: null };
    }
    const now = this.clock.now();
    const expiresAt = now + this.config.playerSessionTtlMs;
    const playerId = newEntityId();
    const token = newSessionToken();
    const tokenHash = hashSecret(token);
    const nickname = newDefaultNickname();
    this.db.transaction((tx) => {
      tx.insert(players)
        .values({ id: playerId, nickname, createdAt: now })
        .run();
      tx.insert(playerSessions)
        .values({ tokenHash, playerId, createdAt: now, expiresAt })
        .run();
    });
    const player = this.db
      .select()
      .from(players)
      .where(eq(players.id, playerId))
      .get();
    if (!player) throw new Error('玩家创建失败');
    return {
      identity: { player, expiresAt, tokenHash },
      token,
    };
  }

  toPlayerSessionResult(issued: IssuedPlayerIdentity): PlayerSessionResult {
    return {
      player: this.toPlayerDto(issued.identity.player),
      expiresAt: issued.identity.expiresAt,
      token: issued.token,
    };
  }

  updateNickname(playerId: string, rawNickname: string): Player {
    const nickname = normalizeNickname(rawNickname);
    const updated = this.db
      .update(players)
      .set({ nickname })
      .where(eq(players.id, playerId))
      .returning()
      .get();
    if (!updated) throw new Error('玩家不存在');
    return this.toPlayerDto(updated);
  }

  getAdmin(request: FastifyRequest): AdminIdentity | null {
    const token = request.cookies[ADMIN_COOKIE];
    if (!token) return null;
    const tokenHash = hashSecret(token);
    const now = this.clock.now();
    const row = this.db
      .select({
        room: rooms,
        expiresAt: adminSessions.expiresAt,
      })
      .from(adminSessions)
      .innerJoin(rooms, eq(adminSessions.roomId, rooms.id))
      .where(
        and(eq(adminSessions.tokenHash, tokenHash), gt(adminSessions.expiresAt, now)),
      )
      .get();
    if (!row) {
      this.db
        .delete(adminSessions)
        .where(eq(adminSessions.tokenHash, tokenHash))
        .run();
      return null;
    }
    return { room: row.room, expiresAt: row.expiresAt, tokenHash };
  }

  requireAdmin(request: FastifyRequest, room: RoomRow): AdminIdentity {
    const admin = this.getAdmin(request);
    if (!admin) {
      throw unauthorized('admin_required', '需要该房间的有效管理会话。');
    }
    if (admin.room.id !== room.id) {
      throw forbidden('admin_required', '管理会话不属于该房间。');
    }
    return admin;
  }

  isAdminForRoom(request: FastifyRequest, roomId: string): boolean {
    const admin = this.getAdmin(request);
    return admin?.room.id === roomId;
  }

  hasAnyIdentity(request: FastifyRequest): boolean {
    return this.getPlayer(request) !== null || this.getAdmin(request) !== null;
  }

  createAdminSession(roomId: string): { token: string; expiresAt: number } {
    const now = this.clock.now();
    const expiresAt = now + this.config.adminSessionTtlMs;
    const token = newSessionToken();
    this.db
      .insert(adminSessions)
      .values({
        tokenHash: hashSecret(token),
        roomId,
        createdAt: now,
        expiresAt,
      })
      .run();
    return { token, expiresAt };
  }

  verifyManagementKey(room: RoomRow, managementKey: string): boolean {
    return constantTimeEqualHex(room.managementKeyHash, hashSecret(managementKey));
  }

  deleteAdminSession(request: FastifyRequest): void {
    const token = request.cookies[ADMIN_COOKIE];
    if (!token) return;
    this.db
      .delete(adminSessions)
      .where(eq(adminSessions.tokenHash, hashSecret(token)))
      .run();
  }

  cleanupExpiredSessions(): void {
    const now = this.clock.now();
    this.db.delete(playerSessions).where(lte(playerSessions.expiresAt, now)).run();
    this.db.delete(adminSessions).where(lte(adminSessions.expiresAt, now)).run();
  }

  toPlayerDto(player: PlayerRow): Player {
    return {
      id: player.id,
      nickname: player.nickname,
      createdAt: toIsoRequired(player.createdAt),
    };
  }
}

export function normalizeNickname(rawNickname: string): string {
  const nickname = rawNickname.trim().replace(/\s+/g, ' ');
  if (!nickname) {
    throw badRequest('昵称不能为空。');
  }
  if (Array.from(nickname).length > 20) {
    throw badRequest('昵称最多 20 个字符。');
  }
  return nickname;
}
