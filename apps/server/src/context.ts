import type { AppConfig } from './config.js';
import type { Clock } from './lib/clock.js';
import type { IdentityService } from './auth/identity.js';
import type { ImageService } from './services/image.service.js';
import type { QuestionService } from './services/question.service.js';
import type { RealtimeHub } from './services/realtime.js';
import type { RoomService } from './services/room.service.js';
import type { SessionService } from './services/session.service.js';

export interface AppServices {
  identity: IdentityService;
  rooms: RoomService;
  questions: QuestionService;
  images: ImageService;
  sessions: SessionService;
  hub: RealtimeHub;
}

export interface AppContext {
  config: AppConfig;
  clock: Clock;
  services: AppServices;
}
