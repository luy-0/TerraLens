import Fastify, {
  type FastifyError,
  type FastifyInstance,
  type FastifyReply,
  type FastifyRequest,
} from 'fastify';
import cookie from '@fastify/cookie';
import type { ErrorResponse } from '@terralens/contracts';
import type { AppConfig } from './config.js';
import type { Clock } from './lib/clock.js';
import { systemClock } from './lib/clock.js';
import type { Db } from './db/client.js';
import { ImageService } from './services/image.service.js';
import { QuestionService } from './services/question.service.js';
import { RealtimeHub } from './services/realtime.js';
import { RoomService } from './services/room.service.js';
import { IdentityService } from './auth/identity.js';
import { SessionService } from './services/session.service.js';
import type { AppContext, AppServices } from './context.js';
import { ApiError } from './lib/errors.js';
import { registerHealthRoutes } from './routes/health.js';
import { registerPlayerRoutes } from './routes/player.js';
import { registerRoomRoutes } from './routes/rooms.js';
import { registerQuestionRoutes } from './routes/questions.js';
import { registerImageRoutes } from './routes/images.js';
import { registerSessionRoutes } from './routes/sessions.js';
import { registerEventRoutes } from './routes/events.js';
import { registerMapTileRoutes } from './routes/map-tiles.js';
import {
  isReservedNonSpaPath,
  registerStaticRoutes,
} from './routes/static.js';

export interface BuildAppOptions {
  config: AppConfig;
  db: Db;
  clock?: Clock;
  logger?: boolean;
}

export interface BuiltApp {
  app: FastifyInstance;
  context: AppContext;
}

export async function buildApp(options: BuildAppOptions): Promise<BuiltApp> {
  const { config, db } = options;
  const clock = options.clock ?? systemClock;
  const app = Fastify({
    logger:
      options.logger === false
        ? false
        : {
            level: config.logLevel,
          },
    bodyLimit: 1024 * 1024,
    ajv: {
      customOptions: {
        removeAdditional: false,
        useDefaults: false,
        coerceTypes: 'array',
      },
    },
  });

  await app.register(cookie);

  app.addContentTypeParser(
    ['image/jpeg', 'image/png', 'image/webp'],
    { parseAs: 'buffer', bodyLimit: config.maxImageBytes },
    (_request, body, done) => {
      done(null, body);
    },
  );

  const hub = new RealtimeHub();
  const identity = new IdentityService(db, clock, config);
  const rooms = new RoomService(db, clock, config);
  const questions = new QuestionService(db, clock);
  const images = new ImageService(db, clock, config);
  // SessionService 依赖 RoomService 与 RealtimeHub。
  const sessions = new SessionService(db, clock, config, rooms, hub);
  const services: AppServices = {
    identity,
    rooms,
    questions,
    images,
    hub,
    sessions,
  };

  const context: AppContext = { config, clock, services };

  app.setErrorHandler(
    (error: FastifyError | ApiError, request: FastifyRequest, reply: FastifyReply) => {
      if (reply.sent) return;
      if (error instanceof ApiError) {
        reply.code(error.statusCode).send({
          error: {
            code: error.code,
            message: error.message,
            ...(error.details === undefined ? {} : { details: error.details }),
          },
        });
        return;
      }
      if (error.validation) {
        reply.code(400).send({
          error: {
            code: 'validation_error',
            message: '请求参数不合法。',
            details: error.validation.map((item) => ({
              instancePath: item.instancePath,
              keyword: item.keyword,
              message: item.message,
            })),
          },
        });
        return;
      }
      if (error.code === 'FST_ERR_CTP_BODY_TOO_LARGE') {
        reply.code(413).send(errorBody('file_too_large', '上传内容超过大小限制。'));
        return;
      }
      if (error.code === 'FST_ERR_CTP_INVALID_MEDIA_TYPE') {
        reply
          .code(415)
          .send(errorBody('unsupported_media_type', '不支持的 Content-Type。'));
        return;
      }
      if (
        error.code === 'FST_ERR_CTP_INVALID_JSON_BODY' ||
        error.code === 'FST_ERR_CTP_EMPTY_JSON_BODY'
      ) {
        reply.code(400).send(errorBody('invalid_json', 'JSON 请求体不合法。'));
        return;
      }
      const statusCode =
        typeof error.statusCode === 'number' && error.statusCode >= 400
          ? error.statusCode
          : 500;
      if (statusCode >= 500) {
        request.log.error({ err: error }, 'unhandled request error');
        reply.code(500).send(errorBody('internal_error', '服务器内部错误。'));
        return;
      }
      reply
        .code(statusCode)
        .send(errorBody('validation_error', error.message || '请求处理失败。'));
    },
  );

  await registerHealthRoutes(app, context);
  await registerPlayerRoutes(app, context);
  await registerRoomRoutes(app, context);
  await registerQuestionRoutes(app, context);
  await registerImageRoutes(app, context);
  await registerSessionRoutes(app, context);
  await registerEventRoutes(app, context);

  await registerMapTileRoutes(app, context);
  const { webIndexAvailable } = await registerStaticRoutes(app, context);

  app.addHook('onSend', async (request, reply, payload) => {
    const url = request.raw.url ?? '';
    if (
      (url === '/api' || url.startsWith('/api/')) &&
      !reply.hasHeader('cache-control')
    ) {
      reply.header('Cache-Control', 'no-store');
    }
    return payload;
  });

  app.setNotFoundHandler((request, reply) => {
    const pathname = (request.raw.url ?? '/').split('?')[0] ?? '/';
    if (isReservedNonSpaPath(pathname)) {
      reply
        .header('Cache-Control', 'no-store')
        .code(404)
        .send(errorBody('route_not_found', '接口不存在。'));
      return;
    }
    const accept = String(request.headers.accept ?? '');
    const wantsHtml =
      accept.includes('text/html') || accept.includes('application/xhtml+xml');
    if (
      webIndexAvailable &&
      wantsHtml &&
      (request.method === 'GET' || request.method === 'HEAD')
    ) {
      reply.header('Cache-Control', 'no-cache');
      reply.sendFile('index.html');
      return;
    }
    reply
      .header('Cache-Control', 'no-store')
      .code(404)
      .send(errorBody('route_not_found', '资源不存在。'));
  });

  if (config.deadlineTimerEnabled) {
    const interval = setInterval(() => {
      try {
        context.services.sessions.settleExpiredSessions();
      } catch (error) {
        app.log.error({ err: error }, 'deadline settlement failed');
      }
    }, config.deadlineTickMs);
    interval.unref();
    app.addHook('onClose', async () => {
      clearInterval(interval);
      hub.close();
    });
  } else {
    app.addHook('onClose', async () => {
      hub.close();
    });
  }

  return { app, context };
}

function errorBody(
  code: ErrorResponse['error']['code'],
  message: string,
): ErrorResponse {
  return { error: { code, message } };
}
