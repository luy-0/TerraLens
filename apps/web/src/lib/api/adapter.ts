import type {
  HeartbeatEvent,
  RoomStateEvent,
} from "@terralens/contracts";

import type {
  Coordinates,
  CreateRoomResult,
  HistoryDetail,
  HistoryList,
  HostLiveView,
  JoinResult,
  PlayerIdentity,
  PlayerLiveView,
  Question,
  QuestionStatus,
  Room,
  RoomPublicInfo,
  RoomSettings,
  SessionInfo,
} from "./types";

export type RoomEvent = RoomStateEvent | HeartbeatEvent;

export interface QuestionInput {
  imageId?: string | null;
  locationName?: string | null;
  status?: QuestionStatus;
  answer?: Coordinates | null;
  /** Public description, player-visible. */
  description?: string;
  /** Admin-only notes. */
  note?: string;
  tags?: string[];
}

export interface UploadedImage {
  id: string;
  url: string;
  mediaType: string;
  byteSize: number;
  width: number;
  height: number;
  exifLocation: Coordinates | null;
}

/**
 * UI-facing API. Paths, DTO mapping, cookies, SSE and phase concurrency are all
 * handled in `http-api.ts`; components never see contract or route details.
 */
export interface TerraLensApi {
  createRoom(): Promise<CreateRoomResult>;
  establishManagementSession(code: string, managementKey: string): Promise<void>;
  getManagedRoom(code: string): Promise<Room>;
  updateSettings(code: string, settings: RoomSettings): Promise<RoomSettings>;
  reorderQuestions(code: string, questionIds: string[]): Promise<string[]>;
  copyRoom(code: string): Promise<CreateRoomResult>;

  createQuestion(code: string): Promise<Question>;
  updateQuestion(
    code: string,
    questionId: string,
    input: QuestionInput,
  ): Promise<Question>;
  deleteQuestion(code: string, questionId: string): Promise<void>;
  uploadImage(code: string, file: File): Promise<UploadedImage>;

  createSession(code: string): Promise<SessionInfo>;
  startSession(
    code: string,
    sessionId: string,
    expectedPhaseVersion: number,
  ): Promise<void>;
  endQuestion(
    code: string,
    sessionId: string,
    expectedPhaseVersion: number,
  ): Promise<void>;
  nextQuestion(
    code: string,
    sessionId: string,
    expectedPhaseVersion: number,
  ): Promise<void>;
  finishSession(
    code: string,
    sessionId: string,
    expectedPhaseVersion: number,
  ): Promise<void>;

  getPublicRoomInfo(code: string): Promise<RoomPublicInfo>;
  getPlayerRoom(code: string): Promise<PlayerLiveView>;
  joinRoom(code: string, nickname: string): Promise<JoinResult>;
  setNickname(nickname: string): Promise<PlayerIdentity>;
  submitAnswer(
    code: string,
    questionId: string,
    coordinates: Coordinates,
  ): Promise<PlayerLiveView>;

  getHostRoom(code: string): Promise<HostLiveView>;
  getHistory(code: string): Promise<HistoryList>;
  getHistoryDetail(code: string, sessionId: string): Promise<HistoryDetail>;

  subscribeRoom(
    code: string,
    onEvent: (event: RoomEvent) => void,
    onState: (state: "open" | "error") => void,
  ): () => void;
}
