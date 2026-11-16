import { Type, type Static } from '@sinclair/typebox';

export const ApiErrorCodeSchema = Type.Union(
  [
    Type.Literal('validation_error'),
    Type.Literal('invalid_json'),
    Type.Literal('not_found'),
    Type.Literal('route_not_found'),
    Type.Literal('player_required'),
    Type.Literal('admin_required'),
    Type.Literal('invalid_credentials'),
    Type.Literal('host_cannot_play'),
    Type.Literal('not_joined'),
    Type.Literal('join_closed'),
    Type.Literal('room_not_found'),
    Type.Literal('question_not_found'),
    Type.Literal('image_not_found'),
    Type.Literal('image_file_missing'),
    Type.Literal('session_not_found'),
    Type.Literal('no_active_session'),
    Type.Literal('session_not_active'),
    Type.Literal('session_already_running'),
    Type.Literal('phase_conflict'),
    Type.Literal('stale_phase_version'),
    Type.Literal('idempotency_key_reused'),
    Type.Literal('room_locked'),
    Type.Literal('question_locked'),
    Type.Literal('question_in_use'),
    Type.Literal('question_not_owned'),
    Type.Literal('question_mismatch'),
    Type.Literal('question_not_started'),
    Type.Literal('no_questions'),
    Type.Literal('question_count_mismatch'),
    Type.Literal('questions_not_ready'),
    Type.Literal('incomplete_question'),
    Type.Literal('submission_closed'),
    Type.Literal('last_question_use_finish'),
    Type.Literal('session_not_finished'),
    Type.Literal('results_not_available'),
    Type.Literal('file_too_large'),
    Type.Literal('unsupported_media_type'),
    Type.Literal('invalid_image'),
    Type.Literal('image_too_large'),
    Type.Literal('map_tiles_unavailable'),
    Type.Literal('internal_error'),
  ],
  { $id: 'ApiErrorCode' },
);

export const ApiErrorSchema = Type.Object(
  {
    code: ApiErrorCodeSchema,
    message: Type.String({ description: '可展示给用户的中文错误说明。' }),
    details: Type.Optional(
      Type.Unknown({ description: '可选的机器可读细节；结构随错误码变化。' }),
    ),
  },
  { $id: 'ApiError', additionalProperties: false },
);

export const ErrorResponseSchema = Type.Object(
  { error: ApiErrorSchema },
  {
    $id: 'ErrorResponse',
    additionalProperties: false,
    description: '所有非 2xx JSON 响应统一使用此结构。',
  },
);

export type ApiErrorCode = Static<typeof ApiErrorCodeSchema>;
export type ApiError = Static<typeof ApiErrorSchema>;
export type ErrorResponse = Static<typeof ErrorResponseSchema>;
