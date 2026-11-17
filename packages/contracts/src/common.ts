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

/** 房间展示名称。空字符串表示未设置；服务端按 Unicode 码点校验上限并 trim 首尾。 */
export const RoomDisplayNameSchema = Type.String({
  $id: 'RoomDisplayName',
  description:
    '房间展示名称；最多 60 个 Unicode 码点，首尾空白由服务端去除；空字符串表示未设置。',
});

export const DEFAULT_SCORE_DECAY_METERS = 10_000_000;
export const MAX_SCORE_DECAY_METERS = 100_000_000;
export const ScoreDecayMetersSchema = Type.Integer({
  minimum: 1, maximum: MAX_SCORE_DECAY_METERS,
  description: '评分参数 D（米），默认 10000000；越大越宽松。',
});

export const RoomSettingsSchema = Type.Object(
  {
    scoreDecayMeters: ScoreDecayMetersSchema,
    answerDurationSeconds: Type.Integer({
      minimum: 10,
      maximum: 1800,
      description:
        '每题作答时长（秒）。题数不是设置字段，而是由有序选题列表长度派生。',
    }),
    enableCitySearch: Type.Boolean({
      description:
        '是否允许玩家在答题地图中使用城市搜索定位视角；只移动视野，不选择或提交坐标。默认 false。',
    }),
    enablePreciseSearch: Type.Boolean({
      description:
        '是否允许玩家在答题地图中联网搜索精确地点定位视角；必定同时包含城市搜索。只移动视野，不选择或提交坐标。默认 false。',
    }),
  },
  {
    $id: 'RoomSettings',
    additionalProperties: false,
    description:
      '房间 / 赛次设置。进行中的赛次会锁定设置；题数由有序选题列表派生，不保存在设置中。scoreDecayMeters 为评分参数 D（整数米），缺失时默认 10000000；旧数据缺少 enableCitySearch 时按 false 处理；缺少 enablePreciseSearch 时按 false 处理，且精确搜索开启时城市搜索必定开启。',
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

/**
 * 统一揭题延迟（毫秒）。主持人开始 / 下一题后，所有客户端先同步同一段准备倒计时；
 * `questionStartedAt` 是真实揭题时刻（动作时间 + 该延迟），`deadlineAt` = 揭题时刻 + 作答时长。
 * 服务端以绝对时间校验：早于揭题时刻拒绝提交与手动结束，客户端据此隐藏图片 / 题干 / 地图操作。
 */
export const QUESTION_REVEAL_DELAY_MS = 5000;

export const MAX_ROOM_DISPLAY_NAME_LENGTH = 60;

export const DEFAULT_ANSWER_DURATION_SECONDS = 60;
export const MIN_ANSWER_DURATION_SECONDS = 10;
export const MAX_ANSWER_DURATION_SECONDS = 1800;

export const DEFAULT_ROOM_SETTINGS: RoomSettings = {
  scoreDecayMeters: DEFAULT_SCORE_DECAY_METERS,
  answerDurationSeconds: DEFAULT_ANSWER_DURATION_SECONDS,
  enableCitySearch: false,
  enablePreciseSearch: false,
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
