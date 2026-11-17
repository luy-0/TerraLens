import { Type, type Static } from '@sinclair/typebox';
import {
  GamePhaseSchema,
  IsoDateTimeSchema,
  JoinCodeSchema,
  RoomDisplayNameSchema,
} from './common.js';

export const RoomSessionSummarySchema = Type.Object(
  {
    sessionId: Type.Union([Type.String(), Type.Null()]),
    phase: Type.Union([GamePhaseSchema, Type.Null()]),
    phaseVersion: Type.Integer({ minimum: 0 }),
    currentIndex: Type.Integer({ minimum: -1 }),
    questionCount: Type.Integer({ minimum: 0 }),
    playerCount: Type.Integer({ minimum: 0 }),
    submissionCount: Type.Integer({ minimum: 0 }),
    serverNow: IsoDateTimeSchema,
  },
  {
    $id: 'RoomSessionSummary',
    additionalProperties: false,
    description:
      'SSE room-state 事件中的安全摘要：不包含答案、玩家坐标、昵称或备注。',
  },
);

export const RoomStateEventSchema = Type.Object(
  {
    type: Type.Literal('room-state'),
    roomCode: JoinCodeSchema,
    roomDisplayName: RoomDisplayNameSchema,
    session: Type.Union([RoomSessionSummarySchema, Type.Null()]),
  },
  { $id: 'RoomStateEvent', additionalProperties: false },
);

export const HeartbeatEventSchema = Type.Object(
  {
    type: Type.Literal('heartbeat'),
    serverNow: IsoDateTimeSchema,
  },
  { $id: 'HeartbeatEvent', additionalProperties: false },
);

export type RoomSessionSummary = Static<typeof RoomSessionSummarySchema>;
export type RoomStateEvent = Static<typeof RoomStateEventSchema>;
export type HeartbeatEvent = Static<typeof HeartbeatEventSchema>;
