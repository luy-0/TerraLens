# ADR 2026-11-14：单 Node 生产静态资源、地图代理与 SSE

- **状态：已接受并实现。**
- **日期：2026-11-14。**
- **关联：`docs/adr/2026-11-14-integration-boundaries.md` 决策六；`infrastructure/maptiler/README.md`。**

## 决策

1. 生产由单个 Node 进程提供：
   - `apps/web/dist` 前端构建产物；
   - `/api/*` HTTP API；
   - `/api/images/:id` 受权图片；
   - `/api/rooms/:code/events` SSE；
   - `/maps/*` 静态样式 / GeoJSON；
   - `/map-tiles/:z/:x/:y` MapTiler china-2020 瓦片代理。
2. `/maps/` 优先注册为独立静态根（默认 `apps/web/public/maps`，可由 `MAPS_DIR` 覆盖）；前端构建产物作为根静态（`WEB_DIST_DIR`）。SPA 深链在非保留路径且 `Accept: text/html` 时 fallback 到 `index.html`。
3. `/api`、`/map-tiles`、`/maps`、`/admin` 前缀禁止 SPA fallback；未知 API 返回 JSON 404。`/admin` 明确 404，不代理 MapTiler 管理端。
4. `/map-tiles` 只接受三个数值路径段 `z/x/y`，z 0–22、x/y 在 `2^z` 范围内；上游固定为 `${MAPTILER_ORIGIN}/api/tiles/china-2020/${z}/${x}/${y}`。不代理 `tiles.json`、许可证、管理端点，不接受任意 URL。
5. 瓦片代理缓冲上游二进制后透传，保留 Content-Type、ETag、Last-Modified、Cache-Control，重新计算 Content-Length；上游 404 原样 404，其他失败 502 `map_tiles_unavailable`。使用 `redirect: error`、15s 超时、`accept-encoding: identity`，避免重定向到管理端或压缩歧义。
6. SSE 响应固定 `Content-Type: text/event-stream`、`Cache-Control: no-cache, no-transform`、`X-Accel-Buffering: no`、`Connection: keep-alive`；每 15s 心跳，不压缩。事件名为 `room-state` / `heartbeat`。
7. API 响应默认 `Cache-Control: no-store`（图片为 private，SSE 为 no-cache），防止玩家视图被共享缓存。
8. 静态 / 地图 / API 路由注册顺序与 Fastify 错误处理：自定义 error handler 必须在 `@fastify/static` 注册前设置，否则静态插件上下文会导致业务 ApiError 落到 Fastify 默认错误形状。该顺序已固化为实现约束。
9. Node 默认监听 `0.0.0.0`；局域网手机使用主机 IP 访问同源。`MAPTILER_ORIGIN` 是服务端地址，手机不访问 `localhost:3650`。`COOKIE_SECURE` 局域网默认 false，HTTPS 终止后显式开启。
10. MapTiler 容器仍由 `infrastructure/maptiler` 独立管理；本服务只读取瓦片，不启动、重启或部署 MapTiler。

## 已知限制

- 瓦片代理在 Node 内存中缓冲单张瓦片；china-2020 单瓦片通常较小，MVP 可接受。若需要大文件流式传输，可后续改造。
- 前端样式仍使用远程 CARTO glyphs（字体）；本次只保证 `/maps/` 与 `/map-tiles` 同源。完全自托管字体不在 MVP。
- 反代若启用 gzip/buffering，需要按部署文档关闭 SSE 缓冲；Node 本身不压缩 SSE。
- `@fastify/static` 的 SPA fallback 需要 `Accept: text/html`；纯 API/资源客户端得到 JSON 404，避免误吞。

## 验证

- `apps/server/test/production-static.test.ts`：SPA 深链、静态资源、`/maps/`、瓦片二进制、严格路径、`/admin` 404、上游失败 502。
- `apps/server/test/sse.test.ts`：真实连接、事件、无答案/坐标泄露、Cache-Control / X-Accel-Buffering。
- `apps/server/test/images.test.ts`：图片授权与 Content-Type。
