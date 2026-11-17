import type {
  AdminKeyRecoveryResponse,
  AdminLoginResponse,
  AdminManagementKeyResponse,
  AnswerResult,
  CreateQuestionRequest,
  CreateRoomRequest,
  CreateRoomResponse,
  ErrorResponse,
  HeartbeatEvent,
  HealthResponse,
  HistoryDetailResponse,
  HistorySessionSummary,
  PhaseActionRequest,
  Player,
  PlayerSessionResponse,
  PublicRoomInfo,
  QuestionAdmin,
  QuestionListResponse,
  QuestionResultResponse,
  RankingEntry,
  RankingsResponse,
  RoomAdminView,
  RoomHistoryResponse,
  RoomSettings as ContractRoomSettings,
  RoomStateEvent,
  SessionAdminView,
  SessionPlayerIdentity,
  SessionPlayerView,
  SessionQuestionPublic,
  SubmitAnswerRequest,
  SubmitAnswerResponse,
  UpdateQuestionOrderRequest,
  UpdateQuestionRequest,
  UpdateRoomSettingsRequest,
  UploadImageResponse,
  Coordinates as ContractCoordinates,
  GamePhase as ContractGamePhase,
  PlayerSummary as ContractPlayerSummary,
} from "@terralens/contracts";
import {
  API_PATHS,
  HISTORY_CONTENT_NOTICE,
  IMAGE_ACCEPTED_MEDIA_TYPES,
} from "@terralens/contracts";

import type { TerraLensApi, UploadedImage, RoomEvent } from "./adapter";
import { ApiError } from "./errors";
import { monotonicNow, observeServerTime } from "@/lib/server-clock";
import type {
  Coordinates,
  GamePhase,
  HistoryDetail,
  HistoryEntry,
  HistoryList,
  HostLiveView,
  JoinResult,
  PlayerLiveView,
  PlayerQuestion,
  PlayerSummary,
  ManagementRecovery,
  Question,
  QuestionResult,
  RankingRow,
  Room,
  RoomPublicInfo,
  RoomSettings,
  SessionInfo,
  SessionRanking,
  SubmissionResult,
  SubmittedAnswer,
} from "./types";

const EMPTY_HISTORY: HistoryList = {
  contentNotice: HISTORY_CONTENT_NOTICE,
  sessions: [],
};

async function fetchHistory(code: string): Promise<HistoryList> {
  const response = await request<RoomHistoryResponse>(paths.history(code));
  return toUiHistory(response);
}

export function toUiCoordinates(coordinates: ContractCoordinates): Coordinates {
  return { lon: coordinates.lng, lat: coordinates.lat };
}

export function toContractCoordinates(coordinates: Coordinates): ContractCoordinates {
  return { lat: coordinates.lat, lng: coordinates.lon };
}

function toUiPhase(phase: ContractGamePhase): GamePhase {
  switch (phase) {
    case "waiting":
      return "waiting";
    case "answering":
      return "answering";
    case "question_result":
      return "result";
    case "finished":
      return "finished";
  }
}

function toUiPlayer(player: ContractPlayerSummary): PlayerSummary {
  return { id: player.id, nickname: player.nickname };
}

function toUiPlayers(players: ContractPlayerSummary[]): PlayerSummary[] {
  return players.map(toUiPlayer);
}

function toUiSettings(
  settings: ContractRoomSettings,
  questionIds: string[],
  displayName: string,
): RoomSettings {
  return {
    answerSeconds: settings.answerDurationSeconds,
    scoreDecayMeters: settings.scoreDecayMeters,
    displayName,
    enableCitySearch: settings.enableCitySearch,
    enablePreciseSearch: settings.enablePreciseSearch,
    questionIds: [...questionIds],
  };
}

function toUiQuestion(question: QuestionAdmin): Question {
  return {
    id: question.id,
    status: question.status,
    imageId: question.imageId,
    imageUrl: question.imageUrl,
    locationName: question.locationName,
    answer: question.answer ? toUiCoordinates(question.answer) : null,
    description: question.description,
    note: question.notes,
    tags: [...question.tags],
    readinessMissing: [...question.readiness.missing],
    createdAt: question.createdAt,
    updatedAt: question.updatedAt,
  };
}

function toUiSession(
  session: SessionAdminView | SessionPlayerView,
): SessionInfo {
  const admin = session.role === "admin" ? session : null;
  return {
    id: session.id,
    sequence: session.sequence,
    phase: toUiPhase(session.phase),
    currentIndex: session.currentIndex,
    totalQuestions: session.questionCount,
    version: session.phaseVersion,
    answerSeconds: session.settings.answerDurationSeconds,
    scoreDecayMeters: session.settings.scoreDecayMeters,
    enableCitySearch: session.settings.enableCitySearch,
    enablePreciseSearch: session.settings.enablePreciseSearch,
    startedAt: session.startedAt,
    finishedAt: session.endedAt,
    deadlineAt: session.deadlineAt,
    isLastQuestion: session.isLastQuestion,
    canStart: admin?.canStart ?? false,
    canEndQuestion: admin?.canEndQuestion ?? false,
    canNextQuestion: admin?.canNextQuestion ?? false,
    canFinish: admin?.canFinish ?? false,
  };
}

function toUiPlayerQuestion(
  question: SessionQuestionPublic,
  session: SessionPlayerView | SessionAdminView,
): PlayerQuestion {
  return {
    id: question.id,
    index: question.index + 1,
    total: session.questionCount,
    imageUrl: question.imageUrl,
    // 服务端在揭题前恒返回空字符串；答题 / 准备期不展示地点简介。
    description: question.description,
    deadlineAt: session.deadlineAt,
    // 统一揭题时刻：准备期隐藏图片 / 题干 / 地图操作，到点即揭题。
    revealAt: session.questionStartedAt,
  };
}

function toUiSubmission(submission: AnswerResult): SubmissionResult {
  return {
    playerId: submission.playerId,
    nickname: submission.nickname,
    coordinates: toUiCoordinates(submission.answer),
    distanceKm: submission.distanceKm,
    score: submission.score,
    submittedAt: submission.submittedAt,
    updatedAt: submission.updatedAt,
  };
}

function toUiResult(
  result: QuestionResultResponse,
  session: SessionAdminView | SessionPlayerView,
): QuestionResult {
  if (!result.question.answer) {
    throw new ApiError(
      "暂时无法显示本题结果，请刷新页面重试。",
      500,
      "internal_error",
    );
  }
  return {
    questionId: result.questionId,
    questionIndex: result.questionIndex + 1,
    totalQuestions: session.questionCount,
    imageUrl: result.question.imageUrl,
    correctAnswer: {
      name: result.question.locationName ?? "",
      description: result.question.description,
      coordinates: toUiCoordinates(result.question.answer),
    },
    submissions: result.submissions.map(toUiSubmission),
    unansweredPlayers: toUiPlayers(result.unansweredPlayers),
    answeredCount: result.answeredCount,
    playerCount: result.playerCount,
    isLastQuestion: session.isLastQuestion,
    phase: toUiPhase(result.phase),
  };
}

function toUiRankingRow(entry: RankingEntry): RankingRow {
  return {
    rank: entry.rank,
    playerId: entry.playerId,
    nickname: entry.nickname,
    totalScore: entry.totalScore,
    answeredCount: entry.answeredQuestionCount,
  };
}

function toUiRankings(response: RankingsResponse): SessionRanking {
  return {
    sessionId: response.sessionId,
    rows: response.rankings.map(toUiRankingRow),
    totalQuestions: response.questionCount,
    totalPossibleScore: response.totalPossibleScore,
    finishedAt: response.finishedAt,
  };
}

function toUiHistoryEntry(entry: HistorySessionSummary): HistoryEntry {
  return {
    id: entry.sessionId,
    sequence: entry.sequence,
    phase: toUiPhase(entry.phase),
    totalQuestions: entry.questionCount,
    playerCount: entry.playerCount,
    answeredPlayerCount: entry.answeredPlayerCount,
    topScore: entry.topScore,
    winners: toUiPlayers(entry.winners),
    createdAt: entry.createdAt,
    startedAt: entry.startedAt,
    finishedAt: entry.finishedAt,
  };
}

function toUiHistory(response: RoomHistoryResponse): HistoryList {
  return {
    contentNotice: response.contentNotice,
    sessions: response.sessions.map(toUiHistoryEntry),
  };
}

function toUiHistoryDetail(response: HistoryDetailResponse): HistoryDetail {
  return {
    contentNotice: response.contentNotice,
    scoresFrozen: response.scoresFrozen,
    session: toUiHistoryEntry(response.session),
    rankings: response.rankings.map(toUiRankingRow),
    questions: response.questions.map((question) => ({
      questionId: question.questionId,
      index: question.index,
      imageUrl: question.currentQuestion.imageUrl,
      locationName: question.currentQuestion.locationName,
      description: question.currentQuestion.description,
      answer: question.currentQuestion.answer
        ? toUiCoordinates(question.currentQuestion.answer)
        : null,
      submissions: question.submissions.map(toUiSubmission),
      unansweredPlayers: toUiPlayers(question.unansweredPlayers),
      answeredCount: question.answeredCount,
    })),
  };
}

function toUiOwnSubmission(
  identity: SessionPlayerIdentity,
): SubmittedAnswer | null {
  const own = identity.submission;
  if (!own) return null;
  return {
    coordinates: { lon: own.lng, lat: own.lat },
    submittedAt: own.submittedAt,
    updatedAt: own.updatedAt,
    revision: own.revision,
  };
}

function roomFromAdmin(
  room: RoomAdminView,
  questions: Question[],
  session: SessionAdminView | null,
): Room {
  return {
    code: room.joinCode,
    settings: toUiSettings(room.settings, room.questionIds, room.displayName),
    questions,
    activeSession: session ? toUiSession(session) : null,
    createdAt: room.createdAt,
    updatedAt: room.updatedAt,
  };
}

async function request<T>(
  path: string,
  init: RequestInit & { json?: unknown } = {},
): Promise<T> {
  const { json, ...rest } = init;
  const headers = new Headers(rest.headers);
  if (json !== undefined) headers.set("Content-Type", "application/json");
  // HTTP 边界记录发出 / 收到时刻，用于低 RTT 服务端时钟校准。
  const sentMonoMs = monotonicNow();
  let response: Response;
  try {
    response = await fetch(path, {
      credentials: "include",
      ...rest,
      headers,
      body: json !== undefined ? JSON.stringify(json) : rest.body,
    });
  } catch {
    throw new ApiError("无法连接，请检查网络后重试。", 0, "network");
  }
  if (response.status === 204) return undefined as T;

  const text = await response.text();
  // 收到时刻必须是**完整 body 读完**之后：`fetch` 只 resolve 到响应头，
  // 慢网下 body 还要再传一段。用响应头时刻会把服务端时间估晚一个 body 传输
  // 时长，从而让揭题 / 倒计时整体滞后；这里与 health、session 用同一完成边界。
  const receivedMonoMs = monotonicNow();
  let body: unknown = null;
  if (text.length > 0) {
    try {
      body = JSON.parse(text);
    } catch {
      if (!response.ok) {
        throw new ApiError(`操作失败（${response.status}）。`, response.status, "internal_error");
      }
      throw new ApiError("返回的数据异常，请刷新页面重试。", response.status, "internal_error");
    }
    // 响应体里的 serverNow 是时间样本；全部有限 RTT 样本都保留（高 RTT 只在
    // uncertainty 上体现，作诊断，不用于提前揭题）。
    observeServerTime(body, sentMonoMs, receivedMonoMs);
  }

  if (!response.ok) {
    const error = (body as ErrorResponse | null)?.error;
    throw new ApiError(
      error?.message || `操作失败（${response.status}）。`,
      response.status,
      error?.code || "internal_error",
    );
  }
  return body as T;
}

function isErrorCode(error: unknown, ...codes: string[]): boolean {
  return error instanceof ApiError && codes.includes(error.code);
}

function phaseActionKey(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }
  return `phase-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

const paths = {
  player: "/api/player",
  rooms: "/api/rooms",
  room: (code: string) => `/api/rooms/${code}`,
  roomAdmin: (code: string) => `/api/rooms/${code}/admin`,
  adminKeySession: API_PATHS.adminSession,
  roomAdminSession: (code: string) => `/api/rooms/${code}/admin/session`,
  roomSettings: (code: string) => `/api/rooms/${code}/settings`,
  questions: (code: string) => `/api/rooms/${code}/questions`,
  question: (code: string, id: string) =>
    `/api/rooms/${code}/questions/${encodeURIComponent(id)}`,
  questionOrder: (code: string) => `/api/rooms/${code}/questions/order`,
  images: (code: string) => `/api/rooms/${code}/images`,
  sessions: (code: string) => `/api/rooms/${code}/sessions`,
  session: (code: string) => `/api/rooms/${code}/session`,
  results: (code: string) => `/api/rooms/${code}/session/results`,
  submissions: (code: string) => `/api/rooms/${code}/session/submissions`,
  join: (code: string) => `/api/rooms/${code}/join`,
  phase: (code: string, sessionId: string, action: string) =>
    `/api/rooms/${code}/sessions/${encodeURIComponent(sessionId)}/${action}`,
  rankings: (code: string, sessionId: string) =>
    `/api/rooms/${code}/sessions/${encodeURIComponent(sessionId)}/rankings`,
  history: (code: string) => `/api/rooms/${code}/history`,
  historyDetail: (code: string, sessionId: string) =>
    `/api/rooms/${code}/history/${encodeURIComponent(sessionId)}`,
  events: (code: string) => `/api/rooms/${code}/events`,
  copy: (code: string) => `/api/rooms/${code}/copy`,
};

async function getSession(
  code: string,
): Promise<SessionAdminView | SessionPlayerView> {
  return request<SessionAdminView | SessionPlayerView>(paths.session(code));
}

async function getResultsIfAvailable(
  code: string,
  session: SessionAdminView | SessionPlayerView,
): Promise<QuestionResult | null> {
  try {
    const result = await request<QuestionResultResponse>(paths.results(code));
    return toUiResult(result, session);
  } catch (error) {
    if (isErrorCode(error, "results_not_available")) return null;
    throw error;
  }
}

async function getRankingsIfAvailable(
  code: string,
  session: SessionAdminView | SessionPlayerView,
): Promise<SessionRanking | null> {
  try {
    const result = await request<RankingsResponse>(
      paths.rankings(code, session.id),
    );
    return toUiRankings(result);
  } catch (error) {
    if (isErrorCode(error, "session_not_finished")) return null;
    throw error;
  }
}

async function phaseAction(
  code: string,
  sessionId: string,
  action: "start" | "end-question" | "next-question" | "finish",
  expectedPhaseVersion: number,
): Promise<void> {
  const body: PhaseActionRequest = { expectedPhaseVersion };
  await request<SessionAdminView>(paths.phase(code, sessionId, action), {
    method: "POST",
    headers: {
      "Idempotency-Key": phaseActionKey(),
    },
    json: body,
  });
}

function toUiPlayerLive(
  session: SessionPlayerView,
  result: QuestionResult | null = null,
  ranking: SessionRanking | null = null,
): PlayerLiveView {
  const me = session.me;
  const question =
    session.phase === "answering" && session.currentQuestion
      ? toUiPlayerQuestion(session.currentQuestion, session)
      : null;
  return {
    roomCode: session.roomCode,
    displayName: session.roomDisplayName,
    session: toUiSession(session),
    players: toUiPlayers(session.players),
    version: session.phaseVersion,
    serverTime: session.serverNow,
    me: { id: me.playerId, nickname: me.nickname },
    question,
    myAnswer: toUiOwnSubmission(me),
    result,
    ranking,
  };
}

export const httpApi: TerraLensApi = {
  async createRoom() {
    const body: CreateRoomRequest = {};
    const response = await request<CreateRoomResponse>(paths.rooms, {
      method: "POST",
      json: body,
    });
    return {
      room: roomFromAdmin(response.room, [], null),
      managementKey: response.managementKey,
      adminSessionExpiresAt: response.adminSessionExpiresAt,
    };
  },

  async recoverManagementSession(managementKey): Promise<ManagementRecovery> {
    const response = await request<AdminKeyRecoveryResponse>(
      paths.adminKeySession,
      {
        method: "POST",
        json: { managementKey },
      },
    );
    return {
      code: response.navigation.joinCode,
      managePath: response.navigation.managePath,
    };
  },

  async getManagementKey(code) {
    const response = await request<AdminManagementKeyResponse>(
      API_PATHS.roomAdminKey(code),
    );
    return response.managementKey;
  },

  async verifyRoomManagementKey(code, managementKey) {
    await request<AdminLoginResponse>(API_PATHS.roomAdminSession(code), {
      method: "POST",
      json: { managementKey },
    });
  },

  async getManagedRoom(code) {
    const [room, questions] = await Promise.all([
      request<RoomAdminView>(paths.roomAdmin(code)),
      request<QuestionListResponse>(paths.questions(code)),
    ]);
    let session: SessionAdminView | null = null;
    try {
      const latest = await getSession(code);
      if (latest.role !== "admin") {
        throw new ApiError("管理权限已失效，请重新输入管理 Key。", 403, "admin_required");
      }
      session = latest;
    } catch (error) {
      if (!isErrorCode(error, "session_not_found", "no_active_session")) {
        throw error;
      }
    }
    return roomFromAdmin(
      room,
      questions.questions.map(toUiQuestion),
      session,
    );
  },

  async updateSettings(code, settings) {
    const body: UpdateRoomSettingsRequest = {
      answerDurationSeconds: settings.answerSeconds,
      scoreDecayMeters: settings.scoreDecayMeters,
      enableCitySearch: settings.enableCitySearch,
      enablePreciseSearch: settings.enablePreciseSearch,
      displayName: settings.displayName,
    };
    const response = await request<RoomAdminView>(paths.roomSettings(code), {
      method: "PATCH",
      json: body,
    });
    return toUiSettings(
      response.settings,
      response.questionIds,
      response.displayName,
    );
  },

  async reorderQuestions(code, questionIds) {
    const body: UpdateQuestionOrderRequest = { questionIds };
    const response = await request<{ questionIds: string[] }>(
      paths.questionOrder(code),
      { method: "PUT", json: body },
    );
    return response.questionIds;
  },

  async copyRoom(code) {
    const response = await request<CreateRoomResponse>(paths.copy(code), {
      method: "POST",
    });
    return {
      room: roomFromAdmin(response.room, [], null),
      managementKey: response.managementKey,
      adminSessionExpiresAt: response.adminSessionExpiresAt,
    };
  },

  async createQuestion(code) {
    const body: CreateQuestionRequest = {};
    const response = await request<QuestionAdmin>(paths.questions(code), {
      method: "POST",
      json: body,
    });
    return toUiQuestion(response);
  },

  async updateQuestion(code, questionId, input) {
    const body: UpdateQuestionRequest = {};
    if (input.imageId !== undefined) body.imageId = input.imageId;
    if (input.locationName !== undefined) body.locationName = input.locationName;
    if (input.answer !== undefined) {
      body.answer = input.answer ? toContractCoordinates(input.answer) : null;
    }
    if (input.status !== undefined) body.status = input.status;
    if (input.description !== undefined) body.description = input.description;
    if (input.note !== undefined) body.notes = input.note;
    if (input.tags !== undefined) body.tags = input.tags;

    const response = await request<QuestionAdmin>(
      paths.question(code, questionId),
      { method: "PATCH", json: body },
    );
    return toUiQuestion(response);
  },

  async deleteQuestion(code, questionId) {
    await request<void>(paths.question(code, questionId), { method: "DELETE" });
  },

  async uploadImage(code, file) {
    if (!(IMAGE_ACCEPTED_MEDIA_TYPES as readonly string[]).includes(file.type)) {
      throw new ApiError(
        "仅支持 JPEG、PNG 或 WebP 图片。",
        415,
        "unsupported_media_type",
      );
    }
    const response = await request<UploadImageResponse>(paths.images(code), {
      method: "POST",
      headers: { "Content-Type": file.type },
      body: file,
    });
    const image = response.image;
    return {
      id: image.id,
      url: image.url,
      mediaType: image.mediaType,
      byteSize: image.byteSize,
      width: image.width,
      height: image.height,
      exifLocation: response.exifLocation
        ? toUiCoordinates(response.exifLocation)
        : null,
    } satisfies UploadedImage;
  },

  async createSession(code) {
    const response = await request<SessionAdminView>(paths.sessions(code), {
      method: "POST",
    });
    return toUiSession(response);
  },

  async startSession(code, sessionId, expectedPhaseVersion) {
    await phaseAction(code, sessionId, "start", expectedPhaseVersion);
  },

  async endQuestion(code, sessionId, expectedPhaseVersion) {
    await phaseAction(code, sessionId, "end-question", expectedPhaseVersion);
  },

  async nextQuestion(code, sessionId, expectedPhaseVersion) {
    await phaseAction(code, sessionId, "next-question", expectedPhaseVersion);
  },

  async finishSession(code, sessionId, expectedPhaseVersion) {
    await phaseAction(code, sessionId, "finish", expectedPhaseVersion);
  },

  async getPublicRoomInfo(code) {
    const response = await request<PublicRoomInfo>(paths.room(code));
    return {
      joinCode: response.joinCode,
      displayName: response.displayName,
      createdAt: response.createdAt,
      activeSession: response.activeSession
        ? {
            id: response.activeSession.id,
            sequence: response.activeSession.sequence,
            phase: toUiPhase(response.activeSession.phase),
            questionCount: response.activeSession.questionCount,
          }
        : null,
    } satisfies RoomPublicInfo;
  },

  async getPlayerRoom(code) {
    const session = await getSession(code);
    if (session.role !== "player") {
      throw new ApiError(
        "当前浏览器是该房间房主，不能以玩家身份参与本房间。",
        403,
        "host_cannot_play",
      );
    }
    const result =
      session.phase === "question_result"
        ? await getResultsIfAvailable(code, session)
        : null;
    const ranking =
      session.phase === "finished"
        ? await getRankingsIfAvailable(code, session)
        : null;
    return toUiPlayerLive(session, result, ranking);
  },

  async joinRoom(code, nickname): Promise<JoinResult> {
    // GET creates the browser player identity + cookie; PATCH applies the chosen
    // nickname; POST joins the room's current session.
    await request<PlayerSessionResponse>(paths.player);
    const player = await request<Player>(paths.player, {
      method: "PATCH",
      json: { nickname },
    });
    await request<SessionPlayerView>(paths.join(code), { method: "POST" });
    return {
      player: { id: player.id, nickname: player.nickname },
      roomCode: code,
    };
  },

  async setNickname(nickname) {
    const player = await request<Player>(paths.player, {
      method: "PATCH",
      json: { nickname },
    });
    return { id: player.id, nickname: player.nickname };
  },

  async submitAnswer(code, questionId, coordinates) {
    const body: SubmitAnswerRequest = {
      questionId,
      lat: coordinates.lat,
      lng: coordinates.lon,
    };
    const response = await request<SubmitAnswerResponse>(
      paths.submissions(code),
      { method: "PUT", json: body },
    );
    // The response already contains the authoritative post-write player view;
    // use it instead of issuing another GET that can race with older reads.
    return toUiPlayerLive(response.session);
  },

  async getHostRoom(code) {
    const session = await getSession(code);
    if (session.role !== "admin") {
      throw new ApiError("需要该房间的管理权限。", 403, "admin_required");
    }
    const question =
      session.phase === "answering" && session.currentQuestion
        ? toUiPlayerQuestion(session.currentQuestion, session)
        : null;
    const result =
      session.phase === "question_result"
        ? await getResultsIfAvailable(code, session)
        : null;
    const ranking =
      session.phase === "finished"
        ? await getRankingsIfAvailable(code, session)
        : null;
    const history =
      session.phase === "finished" ? await fetchHistory(code) : EMPTY_HISTORY;
    return {
      roomCode: session.roomCode,
      displayName: session.roomDisplayName,
      session: toUiSession(session),
      players: toUiPlayers(session.players),
      version: session.phaseVersion,
      serverTime: session.serverNow,
      question,
      result,
      ranking,
      history,
      submittedCount: session.submissionCount,
    } satisfies HostLiveView;
  },

  async getHistory(code) {
    return fetchHistory(code);
  },

  async calibrateServerClock() {
    // 只有 status / serverNow / version；`request()` 在 HTTP 边界记录往返样本。
    await request<HealthResponse>(API_PATHS.health);
  },

  async getHistoryDetail(code, sessionId) {
    const response = await request<HistoryDetailResponse>(
      paths.historyDetail(code, sessionId),
    );
    return toUiHistoryDetail(response);
  },

  subscribeRoom(code, onEvent, onState) {
    if (typeof EventSource === "undefined") {
      onState("error");
      return () => {};
    }
    const source = new EventSource(paths.events(code), {
      withCredentials: true,
    });

    const handleState = (message: MessageEvent<string>) => {
      try {
        const payload = JSON.parse(message.data) as RoomStateEvent;
        if (payload.type !== "room-state") return;
        onEvent(payload);
      } catch {
        onState("error");
      }
    };
    const handleHeartbeat = (message: MessageEvent<string>) => {
      try {
        const payload = JSON.parse(message.data) as HeartbeatEvent;
        if (payload.type !== "heartbeat") return;
        onEvent(payload);
      } catch {
        onState("error");
      }
    };
    const handleOpen = () => onState("open");
    const handleError = () => onState("error");

    source.addEventListener("room-state", handleState as EventListener);
    source.addEventListener("heartbeat", handleHeartbeat as EventListener);
    source.addEventListener("open", handleOpen);
    source.addEventListener("error", handleError);

    return () => {
      source.removeEventListener("room-state", handleState as EventListener);
      source.removeEventListener("heartbeat", handleHeartbeat as EventListener);
      source.removeEventListener("open", handleOpen);
      source.removeEventListener("error", handleError);
      source.close();
    };
  },
};

export type { RoomEvent };
