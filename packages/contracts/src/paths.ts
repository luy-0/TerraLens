/**
 * TerraLens 确定性 HTTP 路径清单。
 *
 * 前端网络层应直接使用这些构造函数，不要维护 provisional endpoint map 或
 * 猜测别名。路径参数会在拼接前进行 URL 编码。
 */

export const ROOM_SESSION_ACTIONS = [
  'start',
  'end-question',
  'next-question',
  'finish',
] as const;

export type RoomSessionAction = (typeof ROOM_SESSION_ACTIONS)[number];

const enc = (value: string): string => encodeURIComponent(value);

export const API_PATHS = {
  health: '/api/health',

  player: '/api/player',

  /** 全局管理 Key 恢复：只提交 Key，由服务端按原值（旧行回退摘要）查找所属房间。 */
  adminSession: '/api/admin/session',

  rooms: '/api/rooms',
  room: (joinCode: string) => `/api/rooms/${enc(joinCode)}`,
  roomAdmin: (joinCode: string) => `/api/rooms/${enc(joinCode)}/admin`,
  /** 房间管理会话读取本房间管理 Key 原值；旧房间未补录时返回 null。 */
  roomAdminKey: (joinCode: string) =>
    `/api/rooms/${enc(joinCode)}/admin/key`,
  /** 旧版按房间管理登录，仅为兼容保留；新前端使用 `adminSession`。 */
  roomAdminSession: (joinCode: string) =>
    `/api/rooms/${enc(joinCode)}/admin/session`,
  roomSettings: (joinCode: string) => `/api/rooms/${enc(joinCode)}/settings`,
  roomCopy: (joinCode: string) => `/api/rooms/${enc(joinCode)}/copy`,
  roomQuestions: (joinCode: string) => `/api/rooms/${enc(joinCode)}/questions`,
  roomQuestionOrder: (joinCode: string) =>
    `/api/rooms/${enc(joinCode)}/questions/order`,
  roomQuestion: (joinCode: string, questionId: string) =>
    `/api/rooms/${enc(joinCode)}/questions/${enc(questionId)}`,
  roomImages: (joinCode: string) => `/api/rooms/${enc(joinCode)}/images`,
  image: (imageId: string) => `/api/images/${enc(imageId)}`,

  roomJoin: (joinCode: string) => `/api/rooms/${enc(joinCode)}/join`,
  roomSessions: (joinCode: string) => `/api/rooms/${enc(joinCode)}/sessions`,
  roomSession: (joinCode: string) => `/api/rooms/${enc(joinCode)}/session`,
  roomSessionResults: (joinCode: string) =>
    `/api/rooms/${enc(joinCode)}/session/results`,
  roomSessionSubmissions: (joinCode: string) =>
    `/api/rooms/${enc(joinCode)}/session/submissions`,
  roomSessionAction: (
    joinCode: string,
    sessionId: string,
    action: RoomSessionAction,
  ) =>
    `/api/rooms/${enc(joinCode)}/sessions/${enc(sessionId)}/${action}`,
  roomSessionRankings: (joinCode: string, sessionId: string) =>
    `/api/rooms/${enc(joinCode)}/sessions/${enc(sessionId)}/rankings`,
  roomHistory: (joinCode: string) => `/api/rooms/${enc(joinCode)}/history`,
  roomHistoryDetail: (joinCode: string, sessionId: string) =>
    `/api/rooms/${enc(joinCode)}/history/${enc(sessionId)}`,
  roomEvents: (joinCode: string) => `/api/rooms/${enc(joinCode)}/events`,
} as const;
