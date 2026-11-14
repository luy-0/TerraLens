import { Type, type Static } from '@sinclair/typebox';

/** 所有时间均为 UTC 的 ISO 8601 字符串。 */
export const IsoDateTimeSchema = Type.String({
  $id: 'IsoDateTime',
  description: 'UTC 时间，ISO 8601 字符串，例如 2026-11-14T08:00:00.000Z',
  examples: ['2026-11-14T08:00:00.000Z'],
});

/** 服务端实体标识。当前实现为 UUID；前端不应解析其内容。 */
export const EntityIdSchema = Type.String({
  $id: 'EntityId',
  minLength: 1,
  maxLength: 100,
  description: '不透明实体 ID，前端不得依赖其格式。',
});

/** 六位数字房间号，允许前导零。 */
export const JoinCodeSchema = Type.String({
  $id: 'JoinCode',
  pattern: '^[0-9]{6}$',
  description: '六位数字房间号，保留前导零。',
  examples: ['042731'],
});

/** WGS84 经纬度。 */
export const CoordinatesSchema = Type.Object(
  {
    lat: Type.Number({ minimum: -90, maximum: 90, description: '纬度，WGS84。' }),
    lng: Type.Number({ minimum: -180, maximum: 180, description: '经度，WGS84。' }),
  },
  {
    $id: 'Coordinates',
    additionalProperties: false,
    description: 'WGS84 坐标。',
  },
);

export const PlayerSummarySchema = Type.Object(
  {
    id: EntityIdSchema,
    nickname: Type.String({ minLength: 1, maxLength: 20 }),
  },
  { $id: 'PlayerSummary', additionalProperties: false },
);

export const RoomSettingsSchema = Type.Object(
  {
    questionCount: Type.Integer({
      minimum: 1,
      maximum: 100,
      description: '计划题数；开始赛次时必须与房间有序题目数一致。',
    }),
    answerDurationSeconds: Type.Integer({
      minimum: 10,
      maximum: 1800,
      description: '每题作答时长（秒）。',
    }),
  },
  {
    $id: 'RoomSettings',
    additionalProperties: false,
    description: '房间 / 赛次设置。进行中的赛次会锁定设置。',
  },
);

export const QuestionStatusSchema = Type.Union(
  [Type.Literal('empty'), Type.Literal('draft'), Type.Literal('ready')],
  {
    $id: 'QuestionStatus',
    description: 'empty=空白，draft=草稿，ready=已就绪。',
  },
);

export const GamePhaseSchema = Type.Union(
  [
    Type.Literal('waiting'),
    Type.Literal('answering'),
    Type.Literal('question_result'),
    Type.Literal('finished'),
  ],
  {
    $id: 'GamePhase',
    description:
      'waiting=等待开始；answering=答题中；question_result=本题结果；finished=赛次已结束。',
  },
);

export const ScoringVersionSchema = Type.Literal('distance-v1', {
  $id: 'ScoringVersion',
  description: '评分规则版本。已结算得分不会因规则调整重算。',
});

export const QuestionMissingFieldSchema = Type.Union(
  [Type.Literal('image'), Type.Literal('locationName'), Type.Literal('answer')],
  { $id: 'QuestionMissingField' },
);

export type IsoDateTime = Static<typeof IsoDateTimeSchema>;
export type Coordinates = Static<typeof CoordinatesSchema>;
export type PlayerSummary = Static<typeof PlayerSummarySchema>;
export type RoomSettings = Static<typeof RoomSettingsSchema>;
export type QuestionStatus = Static<typeof QuestionStatusSchema>;
export type GamePhase = Static<typeof GamePhaseSchema>;
export type ScoringVersion = Static<typeof ScoringVersionSchema>;
export type QuestionMissingField = Static<typeof QuestionMissingFieldSchema>;

export const DEFAULT_QUESTION_COUNT = 10;
export const MIN_QUESTION_COUNT = 1;
export const MAX_QUESTION_COUNT = 100;
export const DEFAULT_ANSWER_DURATION_SECONDS = 60;
export const MIN_ANSWER_DURATION_SECONDS = 10;
export const MAX_ANSWER_DURATION_SECONDS = 1800;

export const DEFAULT_ROOM_SETTINGS: RoomSettings = {
  questionCount: DEFAULT_QUESTION_COUNT,
  answerDurationSeconds: DEFAULT_ANSWER_DURATION_SECONDS,
};

export const PLAYER_SESSION_TTL_DAYS = 30;
export const ADMIN_SESSION_TTL_DAYS = 7;
export const NICKNAME_MIN_LENGTH = 1;
export const NICKNAME_MAX_LENGTH = 20;
export const MAX_IMAGE_BYTES = 15 * 1024 * 1024;
export const MAX_IMAGE_PIXELS = 40_000_000;
export const MAX_IMAGE_EDGE = 2048;
export const SCORING_VERSION = 'distance-v1' as const;
export const IMAGE_ACCEPTED_MEDIA_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
] as const;

export const HISTORY_CONTENT_NOTICE =
  '历史记录展示题目当前内容（可能已被房主后续编辑）；历史作答的距离与得分在结算时已固化，不会因题目编辑或评分规则调整而重算。';

export const HOST_EXCLUSION_NOTICE =
  '房主只主持、不参与排名；携带该房间有效管理会话的浏览器不能以玩家身份加入或提交答案。';
