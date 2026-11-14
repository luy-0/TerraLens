import { readFile } from 'node:fs/promises';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import {
  IMAGE_ACCEPTED_MEDIA_TYPES,
  type UploadImageResponse,
} from '@terralens/contracts';
import type { AppContext } from '../context.js';
import { ApiError, notFound, unauthorized } from '../lib/errors.js';
import {
  imageParamsSchema,
  joinCodeParamsSchema,
} from './helpers.js';

interface JoinCodeParams {
  joinCode: string;
}

interface ImageParams {
  imageId: string;
}

export async function registerImageRoutes(
  app: FastifyInstance,
  context: AppContext,
): Promise<void> {
  const { identity, rooms, images } = context.services;

  app.post(
    '/api/rooms/:joinCode/images',
    {
      schema: {
        params: joinCodeParamsSchema,
      },
    },
    async (
      request: FastifyRequest<{ Params: JoinCodeParams }>,
      reply,
    ): Promise<UploadImageResponse> => {
      const room = rooms.getByJoinCode(request.params.joinCode);
      identity.requireAdmin(request, room);
      const contentType = String(request.headers['content-type'] ?? '')
        .split(';')[0]
        ?.trim()
        .toLowerCase();
      if (
        !contentType ||
        !(IMAGE_ACCEPTED_MEDIA_TYPES as readonly string[]).includes(contentType)
      ) {
        throw new ApiError(
          415,
          'unsupported_media_type',
          '请求 Content-Type 必须是 image/jpeg、image/png 或 image/webp。',
        );
      }
      if (!Buffer.isBuffer(request.body)) {
        throw new ApiError(
          415,
          'unsupported_media_type',
          '请求体必须是图片二进制内容。',
        );
      }
      const result = await images.upload(room, request.body, contentType);
      reply.code(201);
      return result;
    },
  );

  app.get(
    '/api/images/:imageId',
    { schema: { params: imageParamsSchema } },
    async (
      request: FastifyRequest<{ Params: ImageParams }>,
      reply,
    ): Promise<void> => {
      const admin = identity.getAdmin(request);
      const player = identity.getPlayer(request);
      if (!admin && !player) {
        throw unauthorized('player_required', '需要玩家或管理会话才能读取图片。');
      }
      const asset = images.getAsset(request.params.imageId);
      if (
        !images.canAccess(
          asset,
          admin?.room.id ?? null,
          player?.player.id ?? null,
        )
      ) {
        // 使用 404 避免向无关身份确认图片资源存在。
        throw notFound('image_not_found', '图片资源不存在。');
      }
      const filePath = images.getAssetPath(asset);
      let data: Buffer;
      try {
        data = await readFile(filePath);
      } catch {
        throw notFound('image_file_missing', '图片文件缺失，请联系房主重新上传。');
      }
      reply
        .type(asset.mediaType)
        .header('Cache-Control', 'private, max-age=31536000, immutable')
        .header('Content-Length', String(data.length));
      reply.send(data);
    },
  );
}
