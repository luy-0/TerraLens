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
  DEFAULT_QUESTION_COUNT,
  HISTORY_CONTENT_NOTICE,
  HOST_EXCLUSION_NOTICE,
  IMAGE_ACCEPTED_MEDIA_TYPES,
  MAX_ANSWER_DURATION_SECONDS,
  MAX_IMAGE_BYTES,
  MAX_IMAGE_EDGE,
  MAX_IMAGE_PIXELS,
  MAX_QUESTION_COUNT,
  MIN_ANSWER_DURATION_SECONDS,
  MIN_QUESTION_COUNT,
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
  plannedQuestions: number;
  answerSeconds: number;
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

export interface JoinResult {
  player: PlayerIdentity;
  roomCode: string;
}
