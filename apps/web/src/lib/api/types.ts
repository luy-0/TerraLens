/**
 * UI domain models.
 *
 * The network boundary is `@terralens/contracts`; every field here is produced
 * by an explicit one-to-one mapping in `lib/api/http-api.ts`. Do not import
 * contract DTOs into components: that keeps player/admin DTOs from mixing and
 * makes the conversion auditable in one place.
 */

import type { QuestionStatus } from "@terralens/contracts";

export type { QuestionStatus };
export type {
  ApiErrorCode,
  Coordinates as ContractCoordinates,
  GamePhase as ContractGamePhase,
  HistorySessionSummary,
  RoomSettings as ContractRoomSettings,
  SessionAdminView,
  SessionPlayerView,
} from "@terralens/contracts";

// Shared constants are re-exported only for UI convenience; contracts remain
// the single source of truth.
export {
  DEFAULT_ANSWER_DURATION_SECONDS,
  HISTORY_CONTENT_NOTICE,
  HOST_EXCLUSION_NOTICE,
  IMAGE_ACCEPTED_MEDIA_TYPES,
  MAX_ANSWER_DURATION_SECONDS,
  MAX_IMAGE_BYTES,
  MAX_IMAGE_EDGE,
  MAX_IMAGE_PIXELS,
  MAX_ROOM_DISPLAY_NAME_LENGTH,
  MIN_ANSWER_DURATION_SECONDS,
  SCORING_VERSION,
} from "@terralens/contracts";

export const MAX_IMAGE_LABEL = "15 MiB";

/** UI phase name; contract `question_result` maps to the internal `result`. */
export type GamePhase = "waiting" | "answering" | "result" | "finished";

export interface Coordinates {
  lon: number;
  lat: number;
}

export interface AnswerLocation {
  name: string;
  /** 可选地点简介；仅结果 / 历史展示，支持安全 Markdown。 */
  description: string;
  coordinates: Coordinates;
}

export interface Question {
  id: string;
  status: QuestionStatus;
  imageId: string | null;
  imageUrl: string | null;
  locationName: string | null;
  answer: Coordinates | null;
  description: string;
  note: string;
  tags: string[];
  readinessMissing: string[];
  createdAt?: string;
  updatedAt?: string;
}

export interface RoomSettings {
  answerSeconds: number;
  scoreDecayMeters: number;
  /** 房间展示名称；空字符串表示未设置，服务端单独存储，不写入 settings JSON。 */
  displayName: string;
  /** 是否允许玩家答题时使用城市搜索移动视野；不改变选点 / 提交。 */
  enableCitySearch: boolean;
  /** 是否允许联网精确搜索（必定包含城市搜索）；不改变选点 / 提交。 */
  enablePreciseSearch: boolean;
  /**
   * 有序选题列表。长度即赛次题数；服务端同样以该列表为准，
   * 不再有独立的“计划题数”设置。
   */
  questionIds: string[];
}

export interface SessionInfo {
  id: string;
  sequence: number;
  phase: GamePhase;
  currentIndex: number;
  totalQuestions: number;
  version: number;
  answerSeconds: number;
  scoreDecayMeters: number;
  /** 当前赛次下发的城市搜索开关；与房间设置按等待同步规则保持一致。 */
  enableCitySearch: boolean;
  /** 当前赛次下发的精确搜索开关；开启时必定同时开启城市搜索。 */
  enablePreciseSearch: boolean;
  startedAt: string | null;
  finishedAt: string | null;
  deadlineAt: string | null;
  isLastQuestion: boolean;
  canStart: boolean;
  canEndQuestion: boolean;
  canNextQuestion: boolean;
  canFinish: boolean;
}

export interface Room {
  code: string;
  settings: RoomSettings;
  questions: Question[];
  /** Latest session, including a finished one. Null when the room has none. */
  activeSession: SessionInfo | null;
  createdAt?: string;
  updatedAt?: string;
}

export interface RoomPublicInfo {
  joinCode: string;
  displayName: string;
  createdAt: string;
  activeSession: {
    id: string;
    sequence: number;
    phase: GamePhase;
    questionCount: number;
  } | null;
}

export interface PlayerIdentity {
  id: string;
  nickname: string;
}

export interface PlayerSummary {
  id: string;
  nickname: string;
}

export interface PlayerQuestion {
  id: string;
  /** 1-based display index; the contract uses 0-based. */
  index: number;
  total: number;
  imageUrl: string | null;
  description: string;
  deadlineAt: string | null;
  /** 统一揭题时刻（服务端questionStartedAt）；此刻前隐藏图片 / 题干 / 地图操作。 */
  revealAt: string | null;
}

export interface SubmittedAnswer {
  coordinates: Coordinates;
  submittedAt: string;
  updatedAt: string;
  revision: number;
}

export interface SubmissionResult {
  playerId: string;
  nickname: string;
  coordinates: Coordinates;
  distanceKm: number;
  score: number;
  submittedAt: string;
  updatedAt: string;
}

export interface QuestionResult {
  questionId: string;
  /** 1-based display index. */
  questionIndex: number;
  totalQuestions: number;
  imageUrl: string | null;
  correctAnswer: AnswerLocation;
  submissions: SubmissionResult[];
  unansweredPlayers: PlayerSummary[];
  answeredCount: number;
  playerCount: number;
  isLastQuestion: boolean;
  phase: GamePhase;
}

export interface RankingRow {
  rank: number;
  playerId: string;
  nickname: string;
  totalScore: number;
  answeredCount: number;
}

export interface SessionRanking {
  sessionId: string;
  rows: RankingRow[];
  totalQuestions: number;
  totalPossibleScore: number;
  finishedAt: string | null;
}

export interface HistoryEntry {
  id: string;
  sequence: number;
  phase: GamePhase;
  totalQuestions: number;
  playerCount: number;
  answeredPlayerCount: number;
  topScore: number | null;
  winners: PlayerSummary[];
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
}

export interface HistoryList {
  contentNotice: string;
  sessions: HistoryEntry[];
}

export interface HistoryQuestionDetail {
  questionId: string;
  index: number;
  imageUrl: string | null;
  locationName: string | null;
  /** 地点简介；历史展示题目当前内容，空字符串表示未填写。 */
  description: string;
  answer: Coordinates | null;
  submissions: SubmissionResult[];
  unansweredPlayers: PlayerSummary[];
  answeredCount: number;
}

export interface HistoryDetail {
  contentNotice: string;
  scoresFrozen: true;
  session: HistoryEntry;
  rankings: RankingRow[];
  questions: HistoryQuestionDetail[];
}

export interface RoomLiveBase {
  roomCode: string;
  /** 房间展示名称；空字符串时界面回退展示房间号。 */
  displayName: string;
  session: SessionInfo;
  players: PlayerSummary[];
  version: number;
  serverTime: string;
}

export interface PlayerLiveView extends RoomLiveBase {
  me: PlayerIdentity;
  question: PlayerQuestion | null;
  myAnswer: SubmittedAnswer | null;
  result: QuestionResult | null;
  ranking: SessionRanking | null;
}

export interface HostQuestion {
  id: string;
  index: number;
  total: number;
  imageUrl: string | null;
  description: string;
  deadlineAt: string | null;
  /** 统一揭题时刻；此刻前大屏也只显示准备倒计时。 */
  revealAt: string | null;
}

export interface HostLiveView extends RoomLiveBase {
  question: HostQuestion | null;
  result: QuestionResult | null;
  ranking: SessionRanking | null;
  history: HistoryList;
  submittedCount: number;
}

export interface CreateRoomResult {
  room: Room;
  managementKey: string;
  adminSessionExpiresAt: string;
}

export interface ManagementRecovery {
  /** Key 所属房间，由服务端按原值（旧行回退摘要）查找后返回。 */
  code: string;
  /** 恢复成功后应导航到的管理页面路径。 */
  managePath: string;
}

export interface JoinResult {
  player: PlayerIdentity;
  roomCode: string;
}
