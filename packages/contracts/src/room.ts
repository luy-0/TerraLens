import { Type, type Static } from '@sinclair/typebox';
import {
  GamePhaseSchema,
  IsoDateTimeSchema,
  JoinCodeSchema,
  MAX_ANSWER_DURATION_SECONDS,
  MIN_ANSWER_DURATION_SECONDS,
  RoomDisplayNameSchema,
  RoomSettingsSchema,
  ScoreDecayMetersSchema,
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
    displayName: RoomDisplayNameSchema,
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
    displayName: RoomDisplayNameSchema,
    settings: RoomSettingsSchema,
    questionIds: Type.Array(Type.String({ minLength: 1 }), {
      description: '有序选题列表，位置即出题顺序。',
    }),
    questionCount: Type.Integer({
      minimum: 0,
      description: '派生值：有序选题列表长度，不是可配置字段。',
    }),
    readyQuestionCount: Type.Integer({
      minimum: 0,
      description: '派生值：有序选题列表中状态为 ready 的题目数量。',
    }),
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
    scoreDecayMeters: Type.Optional(ScoreDecayMetersSchema),
    answerDurationSeconds: Type.Optional(
      Type.Integer({
        minimum: MIN_ANSWER_DURATION_SECONDS,
        maximum: MAX_ANSWER_DURATION_SECONDS,
      }),
    ),
    enableCitySearch: Type.Optional(
      Type.Boolean({
        description:
          '是否允许玩家在答题地图中使用城市搜索定位视角。只移动视野，不选择或提交坐标。',
      }),
    ),
    enablePreciseSearch: Type.Optional(
      Type.Boolean({
        description:
          '是否允许玩家在答题地图中联网搜索精确地点定位视角；开启时同时开启城市搜索。只移动视野，不选择或提交坐标。',
      }),
    ),
    displayName: Type.Optional(RoomDisplayNameSchema),
  },
  {
    $id: 'UpdateRoomSettingsRequest',
    additionalProperties: false,
    description:
      '房间设置包含评分参数 D、作答时长、搜索开关与可选展示名称；题数由有序选题列表派生。至少应提供一个字段，未提供字段保持原值。enablePreciseSearch=true 会同时开启 enableCitySearch；关闭 enableCitySearch 且未显式提供 enablePreciseSearch=true 时精确搜索一并关闭。',
  },
);

export const UpdateQuestionOrderRequestSchema = Type.Object(
  {
    questionIds: Type.Array(Type.String({ minLength: 1 }), {
      minItems: 0,
      uniqueItems: true,
      description:
        '必须全部属于该房间、不得重复；位置即出题顺序。长度即赛次题数，不设固定上限。',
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
    description:
      '可选覆盖默认设置；默认 D=10000000 米、每题 60 秒、搜索关闭、无展示名称。题数由房主保存的有序选题列表派生，新房间初始为 0 题。',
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

export const AdminManagementKeyResponseSchema = Type.Object(
  {
    managementKey: Type.Union(
      [
        Type.String({
          minLength: 20,
          description: '该房间管理 Key 原值，仅返回给该房间的有效管理会话。',
        }),
        Type.Null(),
      ],
      {
        description:
          '旧房间只保存摘要时返回 null；用户需在该房间用已保存的 Key 验证一次以补录原值。',
      },
    ),
  },
  { $id: 'AdminManagementKeyResponse', additionalProperties: false },
);

export const AdminKeyRecoveryRequestSchema = Type.Object(
  {
    managementKey: Type.String({
      minLength: 20,
      maxLength: 200,
      description:
        '管理 Key 明文只放在请求体；不得进入 URL、浏览器存储、Cookie 明文或日志。',
    }),
  },
  { $id: 'AdminKeyRecoveryRequest', additionalProperties: false },
);

export const AdminKeyRecoveryNavigationSchema = Type.Object(
  {
    joinCode: JoinCodeSchema,
    managePath: Type.String({
      pattern: '^/manage/[0-9]{6}$',
      description: '恢复成功后前端应导航到的管理页面路径。',
    }),
  },
  { $id: 'AdminKeyRecoveryNavigation', additionalProperties: false },
);

export const AdminKeyRecoveryResponseSchema = Type.Object(
  {
    room: RoomAdminViewSchema,
    adminSessionExpiresAt: IsoDateTimeSchema,
    navigation: AdminKeyRecoveryNavigationSchema,
  },
  { $id: 'AdminKeyRecoveryResponse', additionalProperties: false },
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
export type AdminManagementKeyResponse = Static<
  typeof AdminManagementKeyResponseSchema
>;
export type AdminKeyRecoveryRequest = Static<typeof AdminKeyRecoveryRequestSchema>;
export type AdminKeyRecoveryNavigation = Static<typeof AdminKeyRecoveryNavigationSchema>;
export type AdminKeyRecoveryResponse = Static<typeof AdminKeyRecoveryResponseSchema>;
export type CopyRoomResponse = Static<typeof CopyRoomResponseSchema>;
export type AdminLogoutResponse = Static<typeof AdminLogoutResponseSchema>;
