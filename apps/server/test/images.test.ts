import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import path from 'node:path';
import sharp from 'sharp';
import { MAX_IMAGE_BYTES } from '@terralens/contracts';
import {
  createRoom,
  errorOf,
  makeImageBuffer,
  startTestApp,
  TestClient,
  uploadImage,
  type TestApp,
} from './helpers.js';

describe('image upload, EXIF extraction and processed display images', () => {
  let test: TestApp;
  beforeAll(async () => {
    test = await startTestApp();
  });
  afterAll(async () => {
    await test.cleanup();
  });

  it('extracts JPEG GPS, resizes, converts to WebP and strips EXIF', async () => {
    const host = new TestClient(test.app);
    const room = await createRoom(host);
    const gps = { lat: 31.2304, lng: 121.4737 };
    const buffer = await makeImageBuffer({
      width: 3000,
      height: 2000,
      gps,
    });
    const uploaded = await uploadImage(
      host,
      room.room.joinCode,
      buffer,
      'image/jpeg',
    );
    expect(uploaded.status).toBe(201);
    const data = uploaded.data as {
      image: {
        id: string;
        url: string;
        width: number;
        height: number;
        mediaType: string;
      };
      exifLocation: { lat: number; lng: number } | null;
    };
    expect(data.exifLocation?.lat).toBeCloseTo(gps.lat, 4);
    expect(data.exifLocation?.lng).toBeCloseTo(gps.lng, 4);
    expect(data.image.mediaType).toBe('image/webp');
    expect(data.image.width).toBeLessThanOrEqual(2048);
    expect(data.image.height).toBeLessThanOrEqual(2048);
    expect(data.image.url).toBe(`/api/images/${data.image.id}`);

    const fetched = await host.request('GET', data.image.url);
    expect(fetched.status).toBe(200);
    expect(String(fetched.headers['content-type'])).toContain('image/webp');
    expect(Buffer.isBuffer(fetched.data)).toBe(true);
    expect((fetched.data as Buffer).subarray(0, 4).toString()).toBe('RIFF');
    expect((fetched.data as Buffer).subarray(8, 12).toString()).toBe('WEBP');

    const filePath = path.join(
      test.dir,
      'uploads',
      `${data.image.id}.webp`,
    );
    const metadata = await sharp(filePath).metadata();
    expect(metadata.format).toBe('webp');
    expect(metadata.width).toBe(data.image.width);
    expect(metadata.height).toBe(data.image.height);
    expect(metadata.exif).toBeUndefined();

    const anonymous = new TestClient(test.app);
    const unauthorized = await anonymous.request('GET', data.image.url);
    expect(unauthorized.status).toBe(401);
    expect(errorOf(unauthorized).code).toBe('player_required');
  });

  it('accepts PNG and WebP inputs', async () => {
    const host = new TestClient(test.app);
    const room = await createRoom(host);
    const png = await uploadImage(
      host,
      room.room.joinCode,
      await makeImageBuffer({ format: 'png', width: 64, height: 48 }),
      'image/png',
    );
    expect(png.status).toBe(201);
    expect((png.data as { image: { mediaType: string } }).image.mediaType).toBe(
      'image/webp',
    );
    const webp = await uploadImage(
      host,
      room.room.joinCode,
      await makeImageBuffer({ format: 'webp', width: 64, height: 48 }),
      'image/webp',
    );
    expect(webp.status).toBe(201);
  });

  it('rejects malformed images, unsupported media types and oversized bodies', async () => {
    const host = new TestClient(test.app);
    const room = await createRoom(host);
    const malformed = await uploadImage(
      host,
      room.room.joinCode,
      Buffer.from('definitely-not-an-image'),
      'image/jpeg',
    );
    expect(malformed.status).toBe(422);
    expect(errorOf(malformed).code).toBe('invalid_image');

    const unsupported = await uploadImage(
      host,
      room.room.joinCode,
      Buffer.from('GIF89a'),
      'image/gif',
    );
    expect(unsupported.status).toBe(415);
    expect(errorOf(unsupported).code).toBe('unsupported_media_type');

    const oversized = await host.request(
      'POST',
      `/api/rooms/${room.room.joinCode}/images`,
      {
        raw: Buffer.alloc(MAX_IMAGE_BYTES + 1),
        contentType: 'image/jpeg',
      },
    );
    expect(oversized.status).toBe(413);
    expect(errorOf(oversized).code).toBe('file_too_large');
  });

  it('enforces the configured decoded-pixel limit', async () => {
    const limited = await startTestApp({
      config: { maxImagePixels: 1_500_000 },
    });
    try {
      const host = new TestClient(limited.app);
      const room = await createRoom(host);
      const response = await uploadImage(
        host,
        room.room.joinCode,
        await makeImageBuffer({ width: 2000, height: 1000 }),
        'image/jpeg',
      );
      expect(response.status).toBe(422);
      expect(errorOf(response).code).toBe('image_too_large');
    } finally {
      await limited.cleanup();
    }
  });
});
