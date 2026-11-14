import type { FastifyInstance } from 'fastify';
import type { HealthResponse } from '@terralens/contracts';
import type { AppContext } from '../context.js';
import { toIsoRequired } from '../lib/time.js';

export async function registerHealthRoutes(
  app: FastifyInstance,
  context: AppContext,
): Promise<void> {
  app.get('/api/health', async (): Promise<HealthResponse> => {
    return {
      status: 'ok',
      serverNow: toIsoRequired(context.clock.now()),
      version: context.config.appVersion,
    };
  });
}
