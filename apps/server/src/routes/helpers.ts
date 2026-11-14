import type { FastifyRequest } from 'fastify';
import { HOST_EXCLUSION_NOTICE } from '@terralens/contracts';
import type { AppContext } from '../context.js';
import { forbidden } from '../lib/errors.js';
import type { RoomRow } from '../db/schema.js';

/**
 * Fastify 的 Ajv 会登记 schema `$id`；共享契约中同一子 schema 会在多个路由复用，
 * 因此注册路由前移除 `$id`，避免重复注册，同时保持请求校验行为一致。
 */
export function fschema<T>(schema: T): T {
  return JSON.parse(
    JSON.stringify(schema, (key, value) => (key === '$id' ? undefined : value)),
  ) as T;
}

export const joinCodeParamsSchema = {
  type: 'object',
  required: ['joinCode'],
  additionalProperties: false,
  properties: {
    joinCode: { type: 'string', pattern: '^[0-9]{6}$' },
  },
} as const;

export const sessionParamsSchema = {
  type: 'object',
  required: ['joinCode', 'sessionId'],
  additionalProperties: false,
  properties: {
    joinCode: { type: 'string', pattern: '^[0-9]{6}$' },
    sessionId: { type: 'string', minLength: 1, maxLength: 100 },
  },
} as const;

export const questionParamsSchema = {
  type: 'object',
  required: ['joinCode', 'questionId'],
  additionalProperties: false,
  properties: {
    joinCode: { type: 'string', pattern: '^[0-9]{6}$' },
    questionId: { type: 'string', minLength: 1, maxLength: 100 },
  },
} as const;

export const historyParamsSchema = {
  type: 'object',
  required: ['joinCode', 'sessionId'],
  additionalProperties: false,
  properties: {
    joinCode: { type: 'string', pattern: '^[0-9]{6}$' },
    sessionId: { type: 'string', minLength: 1, maxLength: 100 },
  },
} as const;

export const imageParamsSchema = {
  type: 'object',
  required: ['imageId'],
  additionalProperties: false,
  properties: {
    imageId: { type: 'string', minLength: 1, maxLength: 100 },
  },
} as const;

export function assertPlayerNotHost(
  context: AppContext,
  request: FastifyRequest,
  room: RoomRow,
): void {
  if (context.services.identity.isAdminForRoom(request, room.id)) {
    throw forbidden('host_cannot_play', HOST_EXCLUSION_NOTICE);
  }
}
