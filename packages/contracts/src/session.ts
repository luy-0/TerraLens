import { Type, type Static } from '@sinclair/typebox';
import {
  CoordinatesSchema,
  GamePhaseSchema,
  IsoDateTimeSchema,
  JoinCodeSchema,
  PlayerSummarySchema,
  RoomDisplayNameSchema,
  RoomSettingsSchema,
  ScoringVersionSchema,
} from './common.js';

export const SessionQuestionPublicSchema = Type.Object(
  {
    id: Type.String({ minLength: 1 }),
    index: Type.Integer({ minimum: 0 }),
    imageUrl: Type.Union([Type.String(), Type.Null()], {
      description: '当前题目展示图 URL。',
    }),
    description: Type.String({
      description:
        '可选地点简介。准备期与答题阶段恒为空字符串，揭晓答案后才随 locationName 一起公开；不包含 notes。',
    }),
    locationName: Type.Union([Type.String(), Type.Null()], {
      description: '答案揭晓前恒为 null。',
    }),
    answer: Type.Union([CoordinatesSchema, Type.Null()], {
      description: '标准答案；只在本题结果 / 总成绩阶段出现。',
    }),
    revealed: Type.Boolean({
      description: '本题答案是否已揭晓（phase 为 question_result 或 finished）。',
    }),
  },
  { $id: 'SessionQuestionPublic', additionalProperties: false },
);

const sessionBaseProperties = {
  id: Type.String({ minLength: 1 }),
  roomCode: JoinCodeSchema,
  roomDisplayName: RoomDisplayNameSchema,
  sequence: Type.Integer({ minimum: 1 }),
  phase: GamePhaseSchema,
  phaseVersion: Type.Integer({ minimum: 0 }),
  questionCount: Type.Integer({ minimum: 0 }),
  currentIndex: Type.Integer({ minimum: -1, description: '等待开始为 -1。' }),
  lastSettledIndex: Type.Integer({ minimum: -1 }),
  isLastQuestion: Type.Boolean(),
  settings: RoomSettingsSchema,
  scoringVersion: ScoringVersionSchema,
  players: Type.Array(PlayerSummarySchema, {
    description: '已加入本赛次的玩家名单（轻量 JSON 名单，未作答者也包含）。',
  }),
  playerCount: Type.Integer({ minimum: 0 }),
  submissionCount: Type.Integer({ minimum: 0 }),
  currentQuestion: Type.Union([SessionQuestionPublicSchema, Type.Null()]),
  questionStartedAt: Type.Union([IsoDateTimeSchema, Type.Null()], {
    description:
      '统一揭题时刻（绝对时间）。开始 / 下一题动作时写入 = 动作时间 + 5 秒准备期；早于该时刻服务端拒绝提交与手动结束，客户端隐藏图片 / 题干 / 地图操作并显示准备倒计时。仅 answering 阶段非空。',
  }),
  deadlineAt: Type.Union([IsoDateTimeSchema, Type.Null()], {
    description:
      '服务端截止时间 = questionStartedAt + 作答时长；倒计时以此为准（准备期不计入作答时长）。仅 answering 阶段非空。',
  }),
  startedAt: Type.Union([IsoDateTimeSchema, Type.Null()]),
  endedAt: Type.Union([IsoDateTimeSchema, Type.Null()]),
  serverNow: IsoDateTimeSchema,
};

export const SessionBaseSchema = Type.Object(sessionBaseProperties, {
  $id: 'SessionBase',
  additionalProperties: false,
});

export const SessionAdminViewSchema = Type.Object(
  {
    ...sessionBaseProperties,
    role: Type.Literal('admin'),
    canStart: Type.Boolean(),
    canEndQuestion: Type.Boolean(),
    canNextQuestion: Type.Boolean(),
    canFinish: Type.Boolean(),
  },
  { $id: 'SessionAdminView', additionalProperties: false },
);

export const OwnSubmissionSchema = Type.Object(
  {
    questionId: Type.String({ minLength: 1 }),
    lat: Type.Number({ minimum: -90, maximum: 90 }),
    lng: Type.Number({ minimum: -180, maximum: 180 }),
    revision: Type.Integer({ minimum: 1 }),
    submittedAt: IsoDateTimeSchema,
    updatedAt: IsoDateTimeSchema,
  },
  {
    $id: 'OwnSubmission',
    additionalProperties: false,
    description:
      '当前玩家在当前题目的最后一次成功提交，不含距离与得分；未提交为 null。',
  },
);

export const SessionPlayerIdentitySchema = Type.Object(
  {
    playerId: Type.String({ minLength: 1 }),
    nickname: Type.String({ minLength: 1, maxLength: 20 }),
    hasSubmitted: Type.Boolean(),
    submittedAt: Type.Union([IsoDateTimeSchema, Type.Null()]),
    submission: Type.Union([OwnSubmissionSchema, Type.Null()], {
      description:
        '本人当前题最后成功提交；只按当前玩家会话过滤，未提交或非答题阶段为 null。',
    }),
  },
  { $id: 'SessionPlayerIdentity', additionalProperties: false },
);

export const SessionPlayerViewSchema = Type.Object(
  {
    ...sessionBaseProperties,
    role: Type.Literal('player'),
    me: SessionPlayerIdentitySchema,
  },
  { $id: 'SessionPlayerView', additionalProperties: false },
);

export const PhaseActionRequestSchema = Type.Object(
  {
    expectedPhaseVersion: Type.Integer({
      minimum: 0,
      description:
        '乐观并发版本。与服务端不一致返回 409 stale_phase_version；重试请先刷新会话。',
    }),
  },
  { $id: 'PhaseActionRequest', additionalProperties: false },
);

export const SubmitAnswerRequestSchema = Type.Object(
  {
    questionId: Type.String({ minLength: 1, description: '必须等于当前题目 ID。' }),
    lat: Type.Number({ minimum: -90, maximum: 90 }),
    lng: Type.Number({ minimum: -180, maximum: 180 }),
  },
  { $id: 'SubmitAnswerRequest', additionalProperties: false },
);

export const SubmitAnswerResponseSchema = Type.Object(
  {
    session: SessionPlayerViewSchema,
    submission: OwnSubmissionSchema,
  },
  { $id: 'SubmitAnswerResponse', additionalProperties: false },
);

export const AnswerResultSchema = Type.Object(
  {
    playerId: Type.String({ minLength: 1 }),
    nickname: Type.String({ minLength: 1, maxLength: 20 }),
    answer: CoordinatesSchema,
    distanceKm: Type.Number({ minimum: 0 }),
    score: Type.Integer({ minimum: 0, maximum: 100 }),
    submittedAt: IsoDateTimeSchema,
    updatedAt: IsoDateTimeSchema,
  },
  { $id: 'AnswerResult', additionalProperties: false },
);

export const QuestionResultQuestionSchema = Type.Object(
  {
    id: Type.String({ minLength: 1 }),
    index: Type.Integer({ minimum: 0 }),
    imageUrl: Type.Union([Type.String(), Type.Null()]),
    description: Type.String({
      description:
        '题目当前地点简介（可为空，支持安全 Markdown）；仅结果/历史公开，与 locationName 一起展示，不暴露 notes。',
    }),
    locationName: Type.Union([Type.String(), Type.Null()]),
    answer: Type.Union([CoordinatesSchema, Type.Null()]),
  },
  { $id: 'QuestionResultQuestion', additionalProperties: false },
);

export const QuestionResultResponseSchema = Type.Object(
  {
    sessionId: Type.String({ minLength: 1 }),
    roomCode: JoinCodeSchema,
    questionId: Type.String({ minLength: 1 }),
    questionIndex: Type.Integer({ minimum: 0 }),
    phase: GamePhaseSchema,
    question: QuestionResultQuestionSchema,
    submissions: Type.Array(AnswerResultSchema),
    unansweredPlayers: Type.Array(PlayerSummarySchema),
    answeredCount: Type.Integer({ minimum: 0 }),
    playerCount: Type.Integer({ minimum: 0 }),
    serverNow: IsoDateTimeSchema,
  },
  {
    $id: 'QuestionResultResponse',
    additionalProperties: false,
    description:
      '仅在本题结果 / 赛次结束阶段可读。作答阶段读取返回 409 results_not_available。',
  },
);

export const RankingEntrySchema = Type.Object(
  {
    rank: Type.Integer({ minimum: 1, description: '同分并列（competition ranking）。' }),
    playerId: Type.String({ minLength: 1 }),
    nickname: Type.String({ minLength: 1, maxLength: 20 }),
    totalScore: Type.Integer({ minimum: 0 }),
    answeredQuestionCount: Type.Integer({ minimum: 0 }),
  },
  { $id: 'RankingEntry', additionalProperties: false },
);

export const RankingsResponseSchema = Type.Object(
  {
    sessionId: Type.String({ minLength: 1 }),
    roomCode: JoinCodeSchema,
    sequence: Type.Integer({ minimum: 1 }),
    phase: GamePhaseSchema,
    questionCount: Type.Integer({ minimum: 0 }),
    totalPossibleScore: Type.Integer({ minimum: 0 }),
    scoringVersion: ScoringVersionSchema,
    finishedAt: Type.Union([IsoDateTimeSchema, Type.Null()]),
    rankings: Type.Array(RankingEntrySchema),
    serverNow: IsoDateTimeSchema,
  },
  {
    $id: 'RankingsResponse',
    additionalProperties: false,
    description: '玩家仅在赛次 finished 后可读；统一由服务端汇总，未作答计 0 分。',
  },
);

export const HistorySessionSummarySchema = Type.Object(
  {
    sessionId: Type.String({ minLength: 1 }),
    sequence: Type.Integer({ minimum: 1 }),
    phase: GamePhaseSchema,
    questionCount: Type.Integer({ minimum: 0 }),
    playerCount: Type.Integer({ minimum: 0 }),
    answeredPlayerCount: Type.Integer({ minimum: 0 }),
    topScore: Type.Union([Type.Integer({ minimum: 0 }), Type.Null()]),
    winners: Type.Array(PlayerSummarySchema),
    createdAt: IsoDateTimeSchema,
    startedAt: Type.Union([IsoDateTimeSchema, Type.Null()]),
    finishedAt: Type.Union([IsoDateTimeSchema, Type.Null()]),
  },
  { $id: 'HistorySessionSummary', additionalProperties: false },
);

export const RoomHistoryResponseSchema = Type.Object(
  {
    joinCode: JoinCodeSchema,
    contentNotice: Type.String(),
    sessions: Type.Array(HistorySessionSummarySchema),
  },
  { $id: 'RoomHistoryResponse', additionalProperties: false },
);

export const HistoryQuestionEntrySchema = Type.Object(
  {
    questionId: Type.String({ minLength: 1 }),
    index: Type.Integer({ minimum: 0 }),
    currentQuestion: QuestionResultQuestionSchema,
    submissions: Type.Array(AnswerResultSchema),
    unansweredPlayers: Type.Array(PlayerSummarySchema),
    answeredCount: Type.Integer({ minimum: 0 }),
  },
  { $id: 'HistoryQuestionEntry', additionalProperties: false },
);

export const HistoryDetailResponseSchema = Type.Object(
  {
    joinCode: JoinCodeSchema,
    contentNotice: Type.String(),
    scoresFrozen: Type.Literal(true),
    session: HistorySessionSummarySchema,
    rankings: Type.Array(RankingEntrySchema),
    questions: Type.Array(HistoryQuestionEntrySchema),
    serverNow: IsoDateTimeSchema,
  },
  { $id: 'HistoryDetailResponse', additionalProperties: false },
);

export type SessionQuestionPublic = Static<typeof SessionQuestionPublicSchema>;
export type SessionAdminView = Static<typeof SessionAdminViewSchema>;
export type SessionPlayerIdentity = Static<typeof SessionPlayerIdentitySchema>;
export type SessionPlayerView = Static<typeof SessionPlayerViewSchema>;
export type PhaseActionRequest = Static<typeof PhaseActionRequestSchema>;
export type SubmitAnswerRequest = Static<typeof SubmitAnswerRequestSchema>;
export type OwnSubmission = Static<typeof OwnSubmissionSchema>;
export type SubmitAnswerResponse = Static<typeof SubmitAnswerResponseSchema>;
export type AnswerResult = Static<typeof AnswerResultSchema>;
export type QuestionResultQuestion = Static<typeof QuestionResultQuestionSchema>;
export type QuestionResultResponse = Static<typeof QuestionResultResponseSchema>;
export type RankingEntry = Static<typeof RankingEntrySchema>;
export type RankingsResponse = Static<typeof RankingsResponseSchema>;
export type HistorySessionSummary = Static<typeof HistorySessionSummarySchema>;
export type RoomHistoryResponse = Static<typeof RoomHistoryResponseSchema>;
export type HistoryQuestionEntry = Static<typeof HistoryQuestionEntrySchema>;
export type HistoryDetailResponse = Static<typeof HistoryDetailResponseSchema>;
