import { afterAll, describe, expect, it } from 'vitest';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { errorOf, startTestApp, TestClient, type TestApp } from './helpers.js';

describe('production single-Node static assets and map tile proxy', () => {
  let test: TestApp | null = null;
  let upstream: Server | null = null;
  let staticRoot: string | null = null;

  afterAll(async () => {
    if (test) await test.cleanup();
    if (upstream?.listening) {
      await new Promise<void>((resolve) => upstream?.close(() => resolve()));
    }
    if (staticRoot) await rm(staticRoot, { recursive: true, force: true });
  });

  it('serves SPA fallback, /maps, strict /map-tiles and JSON 404 boundaries', async () => {
    const requests: string[] = [];
    upstream = createServer((request, response) => {
      requests.push(request.url ?? '');
      if (request.url?.startsWith('/api/tiles/china-2020/')) {
        response.writeHead(200, {
          'content-type': 'application/x-protobuf',
          'cache-control': 'public, max-age=123',
          etag: '"tile-1"',
        });
        response.end(Buffer.from([0x1a, 0x02, 0x03]));
        return;
      }
      response.writeHead(404);
      response.end('upstream-not-found');
    });
    await new Promise<void>((resolve) =>
      upstream?.listen(0, '127.0.0.1', () => resolve()),
    );
    const upstreamPort = (upstream.address() as AddressInfo).port;

    staticRoot = await mkdtemp(path.join(os.tmpdir(), 'terralens-static-'));
    const webDistDir = path.join(staticRoot, 'web');
    const mapsDir = path.join(staticRoot, 'maps');
    await mkdir(path.join(webDistDir, 'assets'), { recursive: true });
    await mkdir(mapsDir, { recursive: true });
    await writeFile(
      path.join(webDistDir, 'index.html'),
      '<!doctype html><html><body>SPA-SHELL</body></html>',
    );
    await writeFile(path.join(webDistDir, 'assets', 'app.js'), 'console.log(1);');
    await writeFile(path.join(mapsDir, 'style.json'), '{"version":8}');
    await writeFile(
      path.join(mapsDir, 'china-provinces.geojson'),
      '{"type":"FeatureCollection","features":[]}',
    );

    test = await startTestApp({
      config: {
        webDistDir,
        mapsDir,
        mapTilesOrigin: `http://127.0.0.1:${upstreamPort}`,
      },
    });
    const client = new TestClient(test.app);

    const health = await client.request('GET', '/api/health');
    expect(health.status).toBe(200);
    expect(String(health.headers['cache-control'])).toBe('no-store');

    const root = await client.request('GET', '/', {
      headers: { accept: 'text/html' },
    });
    expect(root.status).toBe(200);
    expect(String(root.data)).toContain('SPA-SHELL');
    expect(String(root.headers['cache-control'])).toBe('no-cache');

    const deepLink = await client.request('GET', '/room/123456', {
      headers: { accept: 'text/html' },
    });
    expect(deepLink.status).toBe(200);
    expect(String(deepLink.data)).toContain('SPA-SHELL');

    const asset = await client.request('GET', '/assets/app.js');
    expect(asset.status).toBe(200);
    expect(String(asset.headers['cache-control'])).toContain('immutable');

    const api404 = await client.request('GET', '/api/does-not-exist', {
      headers: { accept: 'text/html' },
    });
    expect(api404.status).toBe(404);
    expect(String(api404.headers['content-type'])).toContain('application/json');
    expect(errorOf(api404).code).toBe('route_not_found');
    expect(String(api404.data)).not.toContain('SPA-SHELL');

    const admin = await client.request('GET', '/admin', {
      headers: { accept: 'text/html' },
    });
    expect(admin.status).toBe(404);
    expect(errorOf(admin).code).toBe('route_not_found');

    const style = await client.request('GET', '/maps/style.json');
    expect(style.status).toBe(200);
    expect(String(style.headers['content-type'])).toContain('application/json');
    expect(String(style.headers['cache-control'])).toContain('max-age=300');

    const geojson = await client.request(
      'GET',
      '/maps/china-provinces.geojson',
    );
    expect(geojson.status).toBe(200);

    const tile = await client.request('GET', '/map-tiles/5/1/2');
    expect(tile.status).toBe(200);
    expect(String(tile.headers['content-type'])).toBe('application/x-protobuf');
    expect(tile.raw.equals(Buffer.from([0x1a, 0x02, 0x03]))).toBe(true);
    expect(String(tile.headers['cache-control'])).toContain('max-age=123');
    expect(requests).toContain('/api/tiles/china-2020/5/1/2');

    const requestCount = requests.length;
    const adminTilePath = await client.request('GET', '/map-tiles/admin');
    expect(adminTilePath.status).toBe(404);
    expect(errorOf(adminTilePath).code).toBe('route_not_found');
    const extraPath = await client.request('GET', '/map-tiles/5/1/2/extra');
    expect(extraPath.status).toBe(404);
    const tileJsonPath = await client.request(
      'GET',
      '/api/tiles/china-2020/5/1/2',
    );
    expect(tileJsonPath.status).toBe(404);
    expect(requests.length).toBe(requestCount);

    await new Promise<void>((resolve) => upstream?.close(() => resolve()));
    upstream = null;
    const unavailable = await client.request('GET', '/map-tiles/5/1/2');
    expect(unavailable.status).toBe(502);
    expect(errorOf(unavailable).code).toBe('map_tiles_unavailable');
  });
});
