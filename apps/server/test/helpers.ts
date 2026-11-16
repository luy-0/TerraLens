import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import sharp from 'sharp';
import piexif from 'piexifjs';
import type {
  Coordinates,
  CreateRoomResponse,
  Player,
  QuestionAdmin,
  RoomAdminView,
  SessionAdminView,
  SessionPlayerView,
} from '@terralens/contracts';
import { testConfig, type AppConfig } from '../src/config.js';
import { createTestClock, type Clock } from '../src/lib/clock.js';
import { openDatabase, type DatabaseHandle } from '../src/db/client.js';
import { runMigrations } from '../src/db/migrate.js';
import { buildApp } from '../src/app.js';
import type { AppContext } from '../src/context.js';

const DEFAULT_NOW = Date.UTC(2026, 10, 14, 8, 0, 0);

export interface TestApp {
  app: FastifyInstance;
  context: AppContext;
  db: DatabaseHandle;
  config: AppConfig;
  clock: Clock & { advance(ms: number): void; set(ms: number): void };
  dir: string;
  close(): Promise<void>;
  cleanup(): Promise<void>;
}

type MutableTestClock = Clock & { advance(ms: number): void; set(ms: number): void };

/** inject 测试没有真实网络，helper 需要可控时钟才能模拟统一揭题的准备期。 */
const clocksByApp = new WeakMap<FastifyInstance, MutableTestClock>();

function clockForApp(app: FastifyInstance): MutableTestClock | undefined {
  return clocksByApp.get(app);
}

/**
 * 统一揭题引入 5 秒准备期（`questionStartedAt` = 动作时间 + 5000ms）。
 * 大多数流程测试关心的是“揭题后的作答 / 结算”语义，因此 start / next-question
 * 成功后把可控时钟推进到揭题时刻（只前进、不回拨），模拟准备期已经结束。
 * 准备期本身的拒绝规则由 `question-reveal.test.ts` 用原始请求单独覆盖。
 */
function alignClockToReveal(
  host: TestClient,
  view: { questionStartedAt: string | null },
): void {
  const clock = clockForApp(host.app);
  if (!clock || !view.questionStartedAt) return;
  const revealAt = Date.parse(view.questionStartedAt);
  if (!Number.isFinite(revealAt)) return;
  if (clock.now() < revealAt) clock.set(revealAt);
}

export interface StartAppOptions {
  dir?: string;
  clock?: Clock & { advance(ms: number): void; set(ms: number): void };
  config?: Partial<AppConfig>;
  startupRecovery?: boolean;
}

export async function startTestApp(
  options: StartAppOptions = {},
): Promise<TestApp> {
  const dir =
    options.dir ?? (await mkdtemp(path.join(os.tmpdir(), 'terralens-test-')));
  const config = testConfig({
    databasePath: path.join(dir, 'terralens.sqlite'),
    storageDir: path.join(dir, 'uploads'),
    ...options.config,
  });
  const clock =
    options.clock ??
    (createTestClock(DEFAULT_NOW) as Clock & {
      advance(ms: number): void;
      set(ms: number): void;
    });
  const db = openDatabase(config.databasePath);
  runMigrations(db.db);
  const built = await buildApp({ config, db: db.db, clock, logger: false });
  await built.app.ready();
  clocksByApp.set(built.app, clock);
  if (options.startupRecovery !== false) {
    built.context.services.identity.cleanupExpiredSessions();
    built.context.services.sessions.settleExpiredSessions();
  }
  let closed = false;
  const close = async (): Promise<void> => {
    if (closed) return;
    closed = true;
    await built.app.close();
    db.close();
  };
  return {
    app: built.app,
    context: built.context,
    db,
    config,
    clock,
    dir,
    close,
    cleanup: async () => {
      await close();
      await rm(dir, { recursive: true, force: true });
    },
  };
}

export interface RequestOptions {
  json?: unknown;
  raw?: Buffer | string;
  contentType?: string;
  headers?: Record<string, string>;
}

export interface TestResponse<T = unknown> {
  status: number;
  data: T;
  raw: Buffer;
  headers: LightMyRequestResponse['headers'];
}

export class TestClient {
  private readonly cookies = new Map<string, string>();

  constructor(
    readonly app: FastifyInstance,
    initialCookies: Record<string, string> = {},
  ) {
    for (const [name, value] of Object.entries(initialCookies)) {
      this.cookies.set(name, value);
    }
  }

  cookie(name: string): string | undefined {
    return this.cookies.get(name);
  }

  exportCookies(): Record<string, string> {
    return Object.fromEntries(this.cookies);
  }

  importCookies(cookies: Record<string, string>): void {
    for (const [name, value] of Object.entries(cookies)) {
      this.cookies.set(name, value);
    }
  }

  clearCookie(name: string): void {
    this.cookies.delete(name);
  }

  async request<T = unknown>(
    method: string,
    url: string,
    options: RequestOptions = {},
  ): Promise<TestResponse<T>> {
    const headers: Record<string, string> = { ...options.headers };
    if (this.cookies.size > 0) {
      headers.cookie = [...this.cookies.entries()]
        .map(([name, value]) => `${name}=${value}`)
        .join('; ');
    }
    let payload: string | Buffer | undefined;
    if (options.json !== undefined) {
      headers['content-type'] = 'application/json';
      payload = JSON.stringify(options.json);
    } else if (options.raw !== undefined) {
      payload = options.raw;
      if (options.contentType) headers['content-type'] = options.contentType;
    }
    const response = await this.app.inject({
      method: method as 'GET',
      url,
      headers,
      payload,
    });
    this.captureCookies(response);
    let data: unknown = null;
    const contentType = String(response.headers['content-type'] ?? '');
    if (response.statusCode !== 204) {
      if (contentType.includes('application/json')) {
        data = response.body ? JSON.parse(response.body) : null;
      } else if (contentType.startsWith('image/')) {
        data = response.rawPayload;
      } else {
        data = response.body;
      }
    }
    return {
      status: response.statusCode,
      data: data as T,
      raw: response.rawPayload,
      headers: response.headers,
    };
  }

  private captureCookies(response: LightMyRequestResponse): void {
    const raw = response.headers['set-cookie'];
    const values = Array.isArray(raw) ? raw : raw ? [raw] : [];
    for (const entry of values) {
      const first = entry.split(';')[0];
      if (!first) continue;
      const separator = first.indexOf('=');
      if (separator <= 0) continue;
      const name = first.slice(0, separator);
      const value = first.slice(separator + 1);
      if (!value) this.cookies.delete(name);
      else this.cookies.set(name, value);
    }
  }
}

export async function ensurePlayer(
  client: TestClient,
  nickname?: string,
): Promise<Player> {
  const session = await client.request<{ player: Player }>('GET', '/api/player');
  if (session.status !== 200) {
    throw new Error(`创建玩家失败: ${session.status} ${JSON.stringify(session.data)}`);
  }
  if (nickname) {
    const updated = await client.request<Player>('PATCH', '/api/player', {
      json: { nickname },
    });
    if (updated.status !== 200) {
      throw new Error(`修改昵称失败: ${updated.status}`);
    }
    return updated.data;
  }
  return session.data.player;
}

export async function createPlayerClient(
  app: FastifyInstance,
  nickname?: string,
): Promise<{ client: TestClient; player: Player }> {
  const client = new TestClient(app);
  const player = await ensurePlayer(client, nickname);
  return { client, player };
}

export async function createRoom(
  host: TestClient,
  settings?: {
    answerDurationSeconds?: number;
    enableCitySearch?: boolean;
    enablePreciseSearch?: boolean;
  },
): Promise<CreateRoomResponse> {
  const response = await host.request<CreateRoomResponse>('POST', '/api/rooms', {
    json: settings ? { settings } : {},
  });
  if (response.status !== 201) {
    throw new Error(
      `创建房间失败: ${response.status} ${JSON.stringify(response.data)}`,
    );
  }
  return response.data;
}

export async function loginAdmin(
  client: TestClient,
  joinCode: string,
  managementKey: string,
): Promise<void> {
  const response = await client.request('POST', `/api/rooms/${joinCode}/admin/session`, {
    json: { managementKey },
  });
  if (response.status !== 200) {
    throw new Error(
      `管理登录失败: ${response.status} ${JSON.stringify(response.data)}`,
    );
  }
}

export async function makeImageBuffer(options: {
  format?: 'jpeg' | 'png' | 'webp';
  width?: number;
  height?: number;
  color?: { r: number; g: number; b: number };
  gps?: Coordinates;
} = {}): Promise<Buffer> {
  const {
    format = 'jpeg',
    width = 320,
    height = 240,
    color = { r: 20, g: 120, b: 90 },
  } = options;
  const pipeline = sharp({
    create: { width, height, channels: 3, background: color },
  });
  const base =
    format === 'jpeg'
      ? await pipeline.jpeg({ quality: 90 }).toBuffer()
      : format === 'png'
        ? await pipeline.png().toBuffer()
        : await pipeline.webp({ quality: 90 }).toBuffer();
  if (!options.gps || format !== 'jpeg') return base;
  const dataUrl = `data:image/jpeg;base64,${base.toString('base64')}`;
  const exif: {
    '0th': Record<number, unknown>;
    Exif: Record<number, unknown>;
    GPS: Record<number, unknown>;
  } = { '0th': {}, Exif: {}, GPS: {} };
  exif.GPS[piexif.GPSIFD.GPSLatitudeRef] =
    options.gps.lat >= 0 ? 'N' : 'S';
  exif.GPS[piexif.GPSIFD.GPSLatitude] = piexif.GPSHelper.degToDmsRational(
    Math.abs(options.gps.lat),
  );
  exif.GPS[piexif.GPSIFD.GPSLongitudeRef] =
    options.gps.lng >= 0 ? 'E' : 'W';
  exif.GPS[piexif.GPSIFD.GPSLongitude] = piexif.GPSHelper.degToDmsRational(
    Math.abs(options.gps.lng),
  );
  const inserted = piexif.insert(piexif.dump(exif), dataUrl);
  return Buffer.from(inserted.split(',')[1] ?? '', 'base64');
}

export async function uploadImage(
  host: TestClient,
  joinCode: string,
  buffer: Buffer,
  mediaType = 'image/jpeg',
) {
  return host.request<{
    image: {
      id: string;
      url: string;
      width: number;
      height: number;
      byteSize: number;
      mediaType: string;
    };
    exifLocation: Coordinates | null;
  }>('POST', `/api/rooms/${joinCode}/images`, {
    raw: buffer,
    contentType: mediaType,
  });
}

export async function createReadyQuestion(
  host: TestClient,
  joinCode: string,
  options: {
    answer: Coordinates;
    locationName?: string;
    imageBuffer?: Buffer;
    mediaType?: string;
    description?: string;
    notes?: string;
    tags?: string[];
  },
): Promise<{ question: QuestionAdmin; imageId: string }> {
  const mediaType = options.mediaType ?? 'image/jpeg';
  const uploaded = await uploadImage(
    host,
    joinCode,
    options.imageBuffer ?? (await makeImageBuffer()),
    mediaType,
  );
  if (uploaded.status !== 201) {
    throw new Error(
      `上传图片失败: ${uploaded.status} ${JSON.stringify(uploaded.data)}`,
    );
  }
  const created = await host.request<QuestionAdmin>(
    'POST',
    `/api/rooms/${joinCode}/questions`,
    {
      json: {
        imageId: uploaded.data.image.id,
        locationName: options.locationName ?? '测试地点',
        answer: options.answer,
        status: 'ready',
        ...(options.description === undefined
          ? {}
          : { description: options.description }),
        ...(options.notes === undefined ? {} : { notes: options.notes }),
        ...(options.tags === undefined ? {} : { tags: options.tags }),
      },
    },
  );
  if (created.status !== 201) {
    throw new Error(
      `创建题目失败: ${created.status} ${JSON.stringify(created.data)}`,
    );
  }
  return { question: created.data, imageId: uploaded.data.image.id };
}

export interface GameFixture {
  host: TestClient;
  joinCode: string;
  managementKey: string;
  room: CreateRoomResponse;
  questionIds: string[];
  answers: Coordinates[];
}

export async function setupRoom(
  app: FastifyInstance,
  options: {
    /** 仅用于生成 N 道题目，不再写入房间设置。 */
    questionCount?: number;
    answerDurationSeconds?: number;
    answers?: Coordinates[];
  } = {},
): Promise<GameFixture> {
  const questionCount = options.questionCount ?? 1;
  const host = new TestClient(app);
  const room = await createRoom(host, {
    answerDurationSeconds: options.answerDurationSeconds ?? 10,
  });
  const answers =
    options.answers ??
    Array.from({ length: questionCount }, (_, index) => ({
      lat: 31.2 + index * 0.01,
      lng: 121.4 + index * 0.01,
    }));
  const questionIds: string[] = [];
  for (let index = 0; index < questionCount; index += 1) {
    const answer = answers[index];
    if (!answer) throw new Error('缺少答案');
    const created = await createReadyQuestion(host, room.room.joinCode, {
      answer,
      locationName: `测试地点 ${index + 1}`,
      imageBuffer: await makeImageBuffer({
        color: { r: 20 + index * 10, g: 100, b: 80 },
      }),
    });
    questionIds.push(created.question.id);
  }
  const order = await host.request('PUT', `/api/rooms/${room.room.joinCode}/questions/order`, {
    json: { questionIds },
  });
  if (order.status !== 200) {
    throw new Error(`设置顺序失败: ${order.status} ${JSON.stringify(order.data)}`);
  }
  return {
    host,
    joinCode: room.room.joinCode,
    managementKey: room.managementKey,
    room,
    questionIds,
    answers,
  };
}

export async function getAdminRoom(
  host: TestClient,
  joinCode: string,
): Promise<RoomAdminView> {
  const response = await host.request<RoomAdminView>(
    'GET',
    `/api/rooms/${joinCode}/admin`,
  );
  if (response.status !== 200) {
    throw new Error(`读取房间失败: ${response.status}`);
  }
  return response.data;
}

export async function createSession(
  host: TestClient,
  joinCode: string,
): Promise<SessionAdminView> {
  const response = await host.request<SessionAdminView>(
    'POST',
    `/api/rooms/${joinCode}/sessions`,
    { json: {} },
  );
  if (response.status !== 201) {
    throw new Error(
      `创建赛次失败: ${response.status} ${JSON.stringify(response.data)}`,
    );
  }
  return response.data;
}

export async function startSession(
  host: TestClient,
  joinCode: string,
  sessionId: string,
  expectedPhaseVersion: number,
  idempotencyKey?: string,
): Promise<SessionAdminView> {
  const response = await host.request<SessionAdminView>(
    'POST',
    `/api/rooms/${joinCode}/sessions/${sessionId}/start`,
    {
      json: { expectedPhaseVersion },
      ...(idempotencyKey
        ? { headers: { 'idempotency-key': idempotencyKey } }
        : {}),
    },
  );
  if (response.status !== 200) {
    throw new Error(
      `开始赛次失败: ${response.status} ${JSON.stringify(response.data)}`,
    );
  }
  alignClockToReveal(host, response.data);
  return response.data;
}

export async function joinGame(
  client: TestClient,
  joinCode: string,
): Promise<SessionPlayerView> {
  const response = await client.request<SessionPlayerView>(
    'POST',
    `/api/rooms/${joinCode}/join`,
    { json: {} },
  );
  if (response.status !== 200) {
    throw new Error(
      `加入失败: ${response.status} ${JSON.stringify(response.data)}`,
    );
  }
  return response.data;
}

export async function submitAnswer(
  client: TestClient,
  joinCode: string,
  questionId: string,
  coordinates: Coordinates,
) {
  return client.request('PUT', `/api/rooms/${joinCode}/session/submissions`, {
    json: { questionId, ...coordinates },
  });
}

export async function getSession(
  client: TestClient,
  joinCode: string,
): Promise<SessionAdminView | SessionPlayerView> {
  const response = await client.request<SessionAdminView | SessionPlayerView>(
    'GET',
    `/api/rooms/${joinCode}/session`,
  );
  if (response.status !== 200) {
    throw new Error(
      `读取赛次失败: ${response.status} ${JSON.stringify(response.data)}`,
    );
  }
  return response.data;
}

export async function endQuestion(
  host: TestClient,
  joinCode: string,
  sessionId: string,
  expectedPhaseVersion: number,
  idempotencyKey?: string,
) {
  return host.request<SessionAdminView>(
    'POST',
    `/api/rooms/${joinCode}/sessions/${sessionId}/end-question`,
    {
      json: { expectedPhaseVersion },
      ...(idempotencyKey
        ? { headers: { 'idempotency-key': idempotencyKey } }
        : {}),
    },
  );
}

export async function nextQuestion(
  host: TestClient,
  joinCode: string,
  sessionId: string,
  expectedPhaseVersion: number,
) {
  const response = await host.request<SessionAdminView>(
    'POST',
    `/api/rooms/${joinCode}/sessions/${sessionId}/next-question`,
    { json: { expectedPhaseVersion } },
  );
  if (response.status === 200) alignClockToReveal(host, response.data);
  return response;
}

export async function finishSession(
  host: TestClient,
  joinCode: string,
  sessionId: string,
  expectedPhaseVersion: number,
  idempotencyKey?: string,
) {
  return host.request<SessionAdminView>(
    'POST',
    `/api/rooms/${joinCode}/sessions/${sessionId}/finish`,
    {
      json: { expectedPhaseVersion },
      ...(idempotencyKey
        ? { headers: { 'idempotency-key': idempotencyKey } }
        : {}),
    },
  );
}

export function unwrapSessionId(view: SessionAdminView | SessionPlayerView): string {
  return view.id;
}

export function errorOf(response: TestResponse): { code: string; message: string } {
  const data = response.data as { error?: { code?: string; message?: string } };
  if (!data?.error?.code) {
    throw new Error(
      `响应不是标准错误结构: ${response.status} ${JSON.stringify(response.data)}`,
    );
  }
  return { code: data.error.code, message: data.error.message ?? '' };
}
