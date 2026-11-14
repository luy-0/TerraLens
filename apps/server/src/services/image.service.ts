import { mkdir, rename, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { eq, inArray } from 'drizzle-orm';
import exifr from 'exifr';
import sharp from 'sharp';
import {
  IMAGE_ACCEPTED_MEDIA_TYPES,
  MAX_IMAGE_EDGE,
  type Coordinates,
  type ImageAsset,
  type UploadImageResponse,
} from '@terralens/contracts';
import type { AppConfig } from '../config.js';
import type { Clock } from '../lib/clock.js';
import type { Db } from '../db/client.js';
import {
  gameSessions,
  imageAssets,
  questions,
  type ImageAssetRow,
  type RoomRow,
} from '../db/schema.js';
import { ApiError, notFound, unprocessable } from '../lib/errors.js';
import { newEntityId } from '../lib/ids.js';
import { toIsoRequired } from '../lib/time.js';

const ACCEPTED_FORMATS = new Set(['jpeg', 'png', 'webp']);
type SharpMetadata = Awaited<
  ReturnType<ReturnType<typeof sharp>['metadata']>
>;

export class ImageService {
  constructor(
    private readonly db: Db,
    private readonly clock: Clock,
    private readonly config: AppConfig,
  ) {}

  async upload(
    room: RoomRow,
    buffer: Buffer,
    declaredMediaType: string,
  ): Promise<UploadImageResponse> {
    if (!(IMAGE_ACCEPTED_MEDIA_TYPES as readonly string[]).includes(declaredMediaType)) {
      throw new ApiError(415, 'unsupported_media_type', '仅支持 JPEG、PNG、WebP 图片。');
    }
    if (buffer.length === 0) {
      throw unprocessable('invalid_image', '上传内容为空，不是有效图片。');
    }
    if (buffer.length > this.config.maxImageBytes) {
      throw new ApiError(413, 'file_too_large', '图片超过 15 MiB 限制。');
    }

    let metadata: SharpMetadata;
    try {
      metadata = await sharp(buffer, { failOn: 'error' }).metadata();
    } catch {
      throw unprocessable('invalid_image', '无法解析图片内容。');
    }
    if (!metadata.format || !ACCEPTED_FORMATS.has(metadata.format)) {
      throw unprocessable('invalid_image', '图片格式必须是 JPEG、PNG 或 WebP。');
    }
    const width = metadata.width ?? 0;
    const height = metadata.height ?? 0;
    if (width <= 0 || height <= 0) {
      throw unprocessable('invalid_image', '无法读取图片尺寸。');
    }
    if (width * height > this.config.maxImagePixels) {
      throw unprocessable('image_too_large', '图片解码像素超过服务端限制。', {
        width,
        height,
        maxPixels: this.config.maxImagePixels,
      });
    }

    const exifLocation = await extractGpsLocation(buffer);

    let processed: { data: Buffer; width: number; height: number };
    try {
      const result = await sharp(buffer, {
        limitInputPixels: this.config.maxImagePixels,
        failOn: 'error',
      })
        .rotate()
        .resize({
          width: MAX_IMAGE_EDGE,
          height: MAX_IMAGE_EDGE,
          fit: 'inside',
          withoutEnlargement: true,
        })
        .webp({ quality: 82, effort: 4 })
        .toBuffer({ resolveWithObject: true });
      processed = {
        data: result.data,
        width: result.info.width,
        height: result.info.height,
      };
    } catch (error) {
      if (error instanceof Error && /pixel limit/i.test(error.message)) {
        throw unprocessable('image_too_large', '图片解码像素超过服务端限制。');
      }
      throw unprocessable('invalid_image', '图片处理失败，请换一张图片重试。');
    }

    const id = newEntityId();
    const relativePath = `${id}.webp`;
    const absolutePath = path.join(this.config.storageDir, relativePath);
    const tempPath = path.join(this.config.storageDir, `.${id}.tmp`);
    await mkdir(this.config.storageDir, { recursive: true });
    await writeFile(tempPath, processed.data);
    await rename(tempPath, absolutePath);

    const now = this.clock.now();
    try {
      this.db
        .insert(imageAssets)
        .values({
          id,
          ownerRoomId: room.id,
          filePath: relativePath,
          mediaType: 'image/webp',
          byteSize: processed.data.length,
          width: processed.width,
          height: processed.height,
          createdAt: now,
        })
        .run();
    } catch (error) {
      await unlink(absolutePath).catch(() => undefined);
      throw error;
    }

    return {
      image: this.toDto(this.getAsset(id)),
      exifLocation,
    };
  }

  getAsset(imageId: string): ImageAssetRow {
    const asset = this.db
      .select()
      .from(imageAssets)
      .where(eq(imageAssets.id, imageId))
      .get();
    if (!asset) throw notFound('image_not_found', '图片资源不存在。');
    return asset;
  }

  getAssetPath(asset: ImageAssetRow): string {
    return path.join(this.config.storageDir, asset.filePath);
  }

  /**
   * 图片不是公开静态资源。管理端按房间授权；玩家按已加入赛次的公开进度授权。
   * - 房主：本房间上传的 asset，或本房间任一题目引用的共享 asset；
   * - 玩家：已加入赛次中，finished 全部公开；answering/question_result 仅当前及之前题；
   * - waiting、未加入、无关房间均拒绝。
   */
  canAccess(
    asset: ImageAssetRow,
    adminRoomId: string | null,
    playerId: string | null,
  ): boolean {
    const linkedQuestions = this.db
      .select({ id: questions.id, ownerRoomId: questions.ownerRoomId })
      .from(questions)
      .where(eq(questions.imageId, asset.id))
      .all();

    if (adminRoomId) {
      if (asset.ownerRoomId === adminRoomId) return true;
      if (linkedQuestions.some((question) => question.ownerRoomId === adminRoomId)) {
        return true;
      }
    }

    if (!playerId) return false;
    const questionIds = new Set(linkedQuestions.map((question) => question.id));
    const roomIds = [...new Set(linkedQuestions.map((question) => question.ownerRoomId))];
    if (questionIds.size === 0 || roomIds.length === 0) return false;

    const sessions = this.db
      .select()
      .from(gameSessions)
      .where(inArray(gameSessions.roomId, roomIds))
      .all();
    for (const session of sessions) {
      if (!session.playerIdsJson.includes(playerId)) continue;
      const accessible = session.questionIdsJson
        .slice(
          0,
          session.phase === 'finished'
            ? session.questionIdsJson.length
            : session.phase === 'answering' || session.phase === 'question_result'
              ? session.currentIndex + 1
              : 0,
        )
        .some((id) => questionIds.has(id));
      if (accessible) return true;
    }
    return false;
  }

  toDto(asset: ImageAssetRow): ImageAsset {
    return {
      id: asset.id,
      url: imageUrl(asset.id),
      mediaType: asset.mediaType,
      byteSize: asset.byteSize,
      width: asset.width,
      height: asset.height,
      createdAt: toIsoRequired(asset.createdAt),
    };
  }
}

export function imageUrl(imageId: string): string {
  return `/api/images/${encodeURIComponent(imageId)}`;
}

async function extractGpsLocation(buffer: Buffer): Promise<Coordinates | null> {
  try {
    const gps = await exifr.gps(buffer);
    if (
      gps &&
      Number.isFinite(gps.latitude) &&
      Number.isFinite(gps.longitude) &&
      gps.latitude >= -90 &&
      gps.latitude <= 90 &&
      gps.longitude >= -180 &&
      gps.longitude <= 180
    ) {
      return { lat: gps.latitude, lng: gps.longitude };
    }
  } catch {
    // 缺失 EXIF 或 EXIF 损坏时返回 null，由房主手动设置坐标。
  }
  return null;
}
