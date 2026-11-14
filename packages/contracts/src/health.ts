import { Type, type Static } from '@sinclair/typebox';
import { IsoDateTimeSchema } from './common.js';

export const HealthResponseSchema = Type.Object(
  {
    status: Type.Literal('ok'),
    serverNow: IsoDateTimeSchema,
    version: Type.String(),
  },
  { $id: 'HealthResponse', additionalProperties: false },
);

export type HealthResponse = Static<typeof HealthResponseSchema>;
