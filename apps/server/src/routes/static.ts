import { existsSync } from 'node:fs';
import path from 'node:path';
import fastifyStatic from '@fastify/static';
import type { FastifyInstance } from 'fastify';
import type { AppContext } from '../context.js';

export interface StaticRoutesResult {
  webIndexAvailable: boolean;
}

/**
 * 生产同源静态资源：
 * - `/maps/` 明确优先服务样式与 GeoJSON；
 * - 其余 web 构建产物由根静态插件服务，SPA 深链由 notFound 兜底。
 */
export async function registerStaticRoutes(
  app: FastifyInstance,
  context: AppContext,
): Promise<StaticRoutesResult> {
  const { config } = context;

  if (existsSync(config.mapsDir)) {
    await app.register(fastifyStatic, {
      root: config.mapsDir,
      prefix: '/maps/',
      index: false,
      decorateReply: false,
      setHeaders: (response) => {
        response.header('Cache-Control', 'public, max-age=300');
      },
    });
  }

  const webIndex = path.join(config.webDistDir, 'index.html');
  if (!existsSync(webIndex)) {
    return { webIndexAvailable: false };
  }

  await app.register(fastifyStatic, {
    root: config.webDistDir,
    prefix: '/',
    index: ['index.html'],
    decorateReply: true,
    setHeaders: (response, filePath) => {
      const normalized = filePath.replaceAll('\\', '/');
      if (normalized.endsWith('index.html') || normalized.endsWith('.html')) {
        response.header('Cache-Control', 'no-cache');
      } else if (normalized.includes('/assets/')) {
        response.header(
          'Cache-Control',
          'public, max-age=31536000, immutable',
        );
      } else {
        response.header('Cache-Control', 'public, max-age=3600');
      }
    },
  });

  return { webIndexAvailable: true };
}

/** 这些前缀必须返回 JSON 404，不能被 SPA fallback 或静态目录吞掉。 */
export function isReservedNonSpaPath(pathname: string): boolean {
  return (
    pathname === '/api' ||
    pathname.startsWith('/api/') ||
    pathname === '/map-tiles' ||
    pathname.startsWith('/map-tiles/') ||
    pathname === '/maps' ||
    pathname.startsWith('/maps/') ||
    pathname === '/admin' ||
    pathname.startsWith('/admin/')
  );
}
