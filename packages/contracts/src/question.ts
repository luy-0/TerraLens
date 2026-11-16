import { Type, type Static } from '@sinclair/typebox';
import {
  CoordinatesSchema,
  IsoDateTimeSchema,
  QuestionMissingFieldSchema,
  QuestionStatusSchema,
} from './common.js';

export const QuestionReadinessSchema = Type.Object(
  {
    isReady: Type.Boolean(),
    missing: Type.Array(QuestionMissingFieldSchema, {
      description: '未满足就绪条件的字段。',
    }),
  },
  { $id: 'QuestionReadiness', additionalProperties: false },
);

export const QuestionAdminSchema = Type.Object(
  {
    id: Type.String({ minLength: 1 }),
    status: QuestionStatusSchema,
    imageId: Type.Union([Type.String({ minLength: 1 }), Type.Null()]),
    imageUrl: Type.Union([Type.String(), Type.Null()], {
      description: '有图片时为同源 URL；否则为 null。',
    }),
    locationName: Type.Union([Type.String(), Type.Null()]),
    description: Type.String({
      description:
        '可选地点简介，支持安全 Markdown，仅答案阶段（结果/历史）与地点名称一起公开；准备与答题阶段为空，不包含 notes。',
    }),
    answer: Type.Union([CoordinatesSchema, Type.Null()], {
      description: '标准答案坐标。仅管理接口返回。',
    }),
    notes: Type.String({ description: '仅房主可见的内部备注，不得进入玩家 DTO。' }),
    tags: Type.Array(Type.String()),
    readiness: QuestionReadinessSchema,
    createdAt: IsoDateTimeSchema,
    updatedAt: IsoDateTimeSchema,
  },
  { $id: 'QuestionAdmin', additionalProperties: false },
);

export const CreateQuestionRequestSchema = Type.Object(
  {
    imageId: Type.Optional(Type.String({ minLength: 1 })),
    locationName: Type.Optional(Type.String({ maxLength: 120 })),
    description: Type.Optional(
      Type.String({
        maxLength: 1000,
        description:
          '可选地点简介，支持安全 Markdown，仅答案阶段（结果/历史）展示；不渲染 raw HTML，不包含 notes。',
      }),
    ),
    answer: Type.Optional(CoordinatesSchema),
    notes: Type.Optional(
      Type.String({ maxLength: 4000, description: '仅房主可见的内部备注。' }),
    ),
    tags: Type.Optional(
      Type.Array(Type.String({ maxLength: 30 }), { maxItems: 20, uniqueItems: true }),
    ),
    status: Type.Optional(QuestionStatusSchema),
  },
  {
    $id: 'CreateQuestionRequest',
    additionalProperties: false,
    description: '未指定 status 时：有任何内容为 draft，否则为 empty。',
  },
);

export const UpdateQuestionRequestSchema = Type.Object(
  {
    imageId: Type.Optional(Type.Union([Type.String({ minLength: 1 }), Type.Null()])),
    locationName: Type.Optional(Type.Union([Type.String({ maxLength: 120 }), Type.Null()])),
    description: Type.Optional(
      Type.Union([
        Type.String({
          maxLength: 1000,
          description:
            '可选地点简介，支持安全 Markdown，仅答案阶段（结果/历史）展示；不渲染 raw HTML，不包含 notes。',
        }),
        Type.Null(),
      ]),
    ),
    answer: Type.Optional(Type.Union([CoordinatesSchema, Type.Null()])),
    notes: Type.Optional(
      Type.String({ maxLength: 4000, description: '仅房主可见的内部备注。' }),
    ),
    tags: Type.Optional(
      Type.Array(Type.String({ maxLength: 30 }), { maxItems: 20, uniqueItems: true }),
    ),
    status: Type.Optional(QuestionStatusSchema),
  },
  {
    $id: 'UpdateQuestionRequest',
    additionalProperties: false,
    description:
      '内容变更会锁定检查；已就绪题目在未显式保持 ready 时自动回到 draft，必须重新确认就绪。',
  },
);

export const QuestionListResponseSchema = Type.Object(
  {
    questions: Type.Array(QuestionAdminSchema),
    orderedQuestionIds: Type.Array(Type.String({ minLength: 1 })),
  },
  { $id: 'QuestionListResponse', additionalProperties: false },
);

export const ImageAssetSchema = Type.Object(
  {
    id: Type.String({ minLength: 1 }),
    url: Type.String({ description: '同源图片 URL；文件名使用资源 ID。' }),
    mediaType: Type.Literal('image/webp', {
      description: '统一转为 WebP 展示图并移除 EXIF。',
    }),
    byteSize: Type.Integer({ minimum: 1 }),
    width: Type.Integer({ minimum: 1 }),
    height: Type.Integer({ minimum: 1 }),
    createdAt: IsoDateTimeSchema,
  },
  { $id: 'ImageAsset', additionalProperties: false },
);

export const UploadImageResponseSchema = Type.Object(
  {
    image: ImageAssetSchema,
    exifLocation: Type.Union([CoordinatesSchema, Type.Null()], {
      description: '上传原图 EXIF GPS；缺失或无效时为 null，需手动设置答案。',
    }),
  },
  { $id: 'UploadImageResponse', additionalProperties: false },
);

export type QuestionReadiness = Static<typeof QuestionReadinessSchema>;
export type QuestionAdmin = Static<typeof QuestionAdminSchema>;
export type CreateQuestionRequest = Static<typeof CreateQuestionRequestSchema>;
export type UpdateQuestionRequest = Static<typeof UpdateQuestionRequestSchema>;
export type QuestionListResponse = Static<typeof QuestionListResponseSchema>;
export type ImageAsset = Static<typeof ImageAssetSchema>;
export type UploadImageResponse = Static<typeof UploadImageResponseSchema>;
