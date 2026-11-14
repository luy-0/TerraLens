import { Type, type Static } from '@sinclair/typebox';
import {
  GamePhaseSchema,
  IsoDateTimeSchema,
  JoinCodeSchema,
  MAX_ANSWER_DURATION_SECONDS,
  MAX_QUESTION_COUNT,
  MIN_ANSWER_DURATION_SECONDS,
  MIN_QUESTION_COUNT,
  RoomSettingsSchema,
} from './common.js';

export const ActiveSessionSummarySchema = Type.Object(
  {
    id: Type.String({ minLength: 1 }),
    sequence: Type.Integer({ minimum: 1 }),
    phase: GamePhaseSchema,
    questionCount: Type.Integer({ minimum: 0 }),
  },
  { $id: 'ActiveSessionSummary', additionalProperties: false },
);

export const PublicRoomInfoSchema = Type.Object(
  {
    joinCode: JoinCodeSchema,
    createdAt: IsoDateTimeSchema,
    activeSession: Type.Union([ActiveSessionSummarySchema, Type.Null()], {
      description: '当前未结束赛次；没有时为 null。',
    }),
  },
  { $id: 'PublicRoomInfo', additionalProperties: false },
);

export const RoomAdminViewSchema = Type.Object(
  {
    joinCode: JoinCodeSchema,
    settings: RoomSettingsSchema,
    questionIds: Type.Array(Type.String({ minLength: 1 }), {
      description: '有序选题列表，位置即出题顺序。',
    }),
    questionCount: Type.Integer({ minimum: 0 }),
    readyQuestionCount: Type.Integer({ minimum: 0 }),
    activeSessionId: Type.Union([Type.String(), Type.Null()], {
      description: '当前未结束赛次 ID。',
    }),
    latestSessionId: Type.Union([Type.String(), Type.Null()]),
    createdAt: IsoDateTimeSchema,
    updatedAt: IsoDateTimeSchema,
  },
  { $id: 'RoomAdminView', additionalProperties: false },
);

export const UpdateRoomSettingsRequestSchema = Type.Object(
  {
    questionCount: Type.Optional(
      Type.Integer({
        minimum: MIN_QUESTION_COUNT,
        maximum: MAX_QUESTION_COUNT,
      }),
    ),
    answerDurationSeconds: Type.Optional(
      Type.Integer({
        minimum: MIN_ANSWER_DURATION_SECONDS,
        maximum: MAX_ANSWER_DURATION_SECONDS,
      }),
    ),
  },
  {
    $id: 'UpdateRoomSettingsRequest',
    additionalProperties: false,
    description: '至少应提供一个字段；未提供字段保持原值。',
  },
);

export const UpdateQuestionOrderRequestSchema = Type.Object(
  {
    questionIds: Type.Array(Type.String({ minLength: 1 }), {
      minItems: 0,
      maxItems: MAX_QUESTION_COUNT,
      uniqueItems: true,
      description: '必须全部属于该房间、不得重复；位置即出题顺序。',
    }),
  },
  { $id: 'UpdateQuestionOrderRequest', additionalProperties: false },
);

export const QuestionOrderResponseSchema = Type.Object(
  {
    questionIds: Type.Array(Type.String({ minLength: 1 })),
  },
  { $id: 'QuestionOrderResponse', additionalProperties: false },
);

export const CreateRoomRequestSchema = Type.Object(
  {
    settings: Type.Optional(UpdateRoomSettingsRequestSchema),
  },
  {
    $id: 'CreateRoomRequest',
    additionalProperties: false,
    description: '可选覆盖默认设置；默认 10 题、每题 60 秒。',
  },
);

export const CreateRoomResponseSchema = Type.Object(
  {
    room: RoomAdminViewSchema,
    managementKey: Type.String({
      minLength: 20,
      description: '仅在创建 / 复制房间时返回一次，请立即妥善保存。',
    }),
    adminSessionExpiresAt: IsoDateTimeSchema,
  },
  { $id: 'CreateRoomResponse', additionalProperties: false },
);

export const AdminLoginRequestSchema = Type.Object(
  {
    managementKey: Type.String({ minLength: 20, maxLength: 200 }),
  },
  { $id: 'AdminLoginRequest', additionalProperties: false },
);

export const AdminLoginResponseSchema = Type.Object(
  {
    room: RoomAdminViewSchema,
    adminSessionExpiresAt: IsoDateTimeSchema,
  },
  { $id: 'AdminLoginResponse', additionalProperties: false },
);

export const CopyRoomResponseSchema = CreateRoomResponseSchema;

export const AdminLogoutResponseSchema = Type.Object(
  { ok: Type.Literal(true) },
  { $id: 'AdminLogoutResponse', additionalProperties: false },
);

export type ActiveSessionSummary = Static<typeof ActiveSessionSummarySchema>;
export type PublicRoomInfo = Static<typeof PublicRoomInfoSchema>;
export type RoomAdminView = Static<typeof RoomAdminViewSchema>;
export type UpdateRoomSettingsRequest = Static<typeof UpdateRoomSettingsRequestSchema>;
export type UpdateQuestionOrderRequest = Static<typeof UpdateQuestionOrderRequestSchema>;
export type QuestionOrderResponse = Static<typeof QuestionOrderResponseSchema>;
export type CreateRoomRequest = Static<typeof CreateRoomRequestSchema>;
export type CreateRoomResponse = Static<typeof CreateRoomResponseSchema>;
export type AdminLoginRequest = Static<typeof AdminLoginRequestSchema>;
export type AdminLoginResponse = Static<typeof AdminLoginResponseSchema>;
export type CopyRoomResponse = Static<typeof CopyRoomResponseSchema>;
export type AdminLogoutResponse = Static<typeof AdminLogoutResponseSchema>;
