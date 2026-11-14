import { Type, type Static } from '@sinclair/typebox';
import { IsoDateTimeSchema, NICKNAME_MAX_LENGTH, NICKNAME_MIN_LENGTH } from './common.js';

export const PlayerSchema = Type.Object(
  {
    id: Type.String({ minLength: 1 }),
    nickname: Type.String({ minLength: 1, maxLength: 20 }),
    createdAt: IsoDateTimeSchema,
  },
  { $id: 'Player', additionalProperties: false },
);

export const PlayerSessionResponseSchema = Type.Object(
  {
    player: PlayerSchema,
    sessionExpiresAt: IsoDateTimeSchema,
    identityNotice: Type.String({
      description: '浏览器轻量身份说明；没有账号、密码或找回渠道。',
    }),
  },
  { $id: 'PlayerSessionResponse', additionalProperties: false },
);

export const UpdatePlayerRequestSchema = Type.Object(
  {
    nickname: Type.String({
      minLength: NICKNAME_MIN_LENGTH,
      maxLength: NICKNAME_MAX_LENGTH,
      pattern: '\\S',
      description: '1–20 个字符，不能只包含空白。',
    }),
  },
  { $id: 'UpdatePlayerRequest', additionalProperties: false },
);

export type Player = Static<typeof PlayerSchema>;
export type PlayerSessionResponse = Static<typeof PlayerSessionResponseSchema>;
export type UpdatePlayerRequest = Static<typeof UpdatePlayerRequestSchema>;
