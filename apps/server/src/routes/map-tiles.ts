import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { AppContext } from '../context.js';
import { ApiError } from '../lib/errors.js';

interface TileParams {
  z: string;
  x: string;
  y: string;
}

const tileParamsSchema = {
  type: 'object',
  required: ['z', 'x', 'y'],
  additionalProperties: false,
  properties: {
    z: { type: 'string', pattern: '^[0-9]{1,2}$' },
    x: { type: 'string', pattern: '^[0-9]{1,8}$' },
    y: { type: 'string', pattern: '^[0-9]{1,8}$' },
  },
} as const;

const TILE_CONTENT_TYPES = new Set([
  'application/x-protobuf',
  'application/vnd.mapbox-vector-tile',
  'application/octet-stream',
]);

/**
 * 严格只代理 MapTiler 的 china-2020 XYZ 矢量瓦片读取路径。
 * 不代理 tiles.json、/admin、许可证或其他管理端点，也不接受任意上游 URL。
 */
export async function registerMapTileRoutes(
  app: FastifyInstance,
  context: AppContext,
): Promise<void> {
  app.get(
    '/map-tiles/:z/:x/:y',
    { schema: { params: tileParamsSchema } },
    async (
      request: FastifyRequest<{ Params: TileParams }>,
      reply,
    ): Promise<void> => {
      const z = Number(request.params.z);
      const x = Number(request.params.x);
      const y = Number(request.params.y);
      if (!Number.isInteger(z) || z < 0 || z > 22) {
        throw new ApiError(404, 'route_not_found', '瓦片缩放级别不存在。');
      }
      const maxIndex = 2 ** z;
      if (x < 0 || y < 0 || x >= maxIndex || y >= maxIndex) {
        throw new ApiError(404, 'route_not_found', '瓦片坐标不存在。');
      }

      const upstream = new URL(
        `/api/tiles/china-2020/${z}/${x}/${y}`,
        context.config.mapTilesOrigin,
      );
      let response: Response;
      try {
        response = await fetch(upstream, {
          method: 'GET',
          redirect: 'error',
          signal: AbortSignal.timeout(15_000),
          headers: {
            accept: 'application/x-protobuf',
            'accept-encoding': 'identity',
            'user-agent': 'TerraLens/0.1',
          },
        });
      } catch (error) {
        request.log.warn({ err: error, upstream: upstream.toString() }, 'map tile upstream failed');
        throw new ApiError(
          502,
          'map_tiles_unavailable',
          '地图瓦片服务暂时不可用。',
        );
      }

      if (response.status === 404) {
        reply.code(404).send();
        return;
      }
      if (!response.ok) {
        throw new ApiError(
          502,
          'map_tiles_unavailable',
          '地图瓦片服务返回异常状态。',
        );
      }

      const data = Buffer.from(await response.arrayBuffer());
      if (data.length === 0) {
        throw new ApiError(
          502,
          'map_tiles_unavailable',
          '地图瓦片服务返回空内容。',
        );
      }

      const rawType = (response.headers.get('content-type') ?? '')
        .split(';')[0]
        ?.trim()
        .toLowerCase();
      const contentType =
        rawType && TILE_CONTENT_TYPES.has(rawType)
          ? rawType
          : 'application/x-protobuf';

      reply
        .code(200)
        .type(contentType)
        .header('Content-Length', String(data.length))
        .header(
          'Cache-Control',
          response.headers.get('cache-control') ?? 'public, max-age=3600',
        );
      const etag = response.headers.get('etag');
      const lastModified = response.headers.get('last-modified');
      if (etag) reply.header('ETag', etag);
      if (lastModified) reply.header('Last-Modified', lastModified);
      reply.send(data);
    },
  );
}
