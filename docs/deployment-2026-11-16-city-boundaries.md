# 2026-11-16 市界图层（china-city-boundaries）前端部署记录

## 1. 授权与范围

- 用户要求：**不做数据核验，调整后直接部署**。本轮只发布已完成的正式前端样式改动（`apps/web/public/maps/maptiler-{light,dark}-zh.json` 新增 `china-city-boundaries`，`source-layer=boundary`、`admin_level=5`、`minzoom=9`）。
- 未跑测试、未做数据核验、未重新全量构建、未跑浏览器 / E2E / 瓦片核验。
- 未触碰 MapTiler、`pre-test-mapcn/`、交互会话进程；未写生产业务数据；未提交 git。

## 2. 部署前状态（实际运行拓扑）

| 项 | 结论 |
| --- | --- |
| 生产进程 | PID **69727**，`<NODE_BIN> <PROJECT_ROOT>/apps/server/dist/index.js`，cwd `<PROJECT_ROOT>`，父进程 1 |
| 运行中 release | `data/releases/20261116-200132/{web,maps}` |
| 服务配置（白名单原样沿用） | `NODE_ENV=production HOST=0.0.0.0 PORT=3000 MAPTILER_ORIGIN=http://127.0.0.1:3650 COOKIE_SECURE=false DATABASE_PATH=<PROJECT_ROOT>/data/terralens.sqlite STORAGE_DIR=<PROJECT_ROOT>/data/uploads` |
| 文档 PID 差异 | `docs/deployment-2026-11-16.md` 中的 30676 已过期，以实际 PID 69727 为准 |

## 3. 构建判定：无需重建

- `apps/web/dist` 构建于 20:01，已包含本轮样式：`dist/maps/maptiler-{light,dark}-zh.json` 与 `apps/web/public/maps/` 逐文件 sha256 **完全一致**，且均含 `"id": "china-city-boundaries"`。
- `dist/index.html` 引用 `/assets/index-3xNaq4AC.js`、`/assets/index-CAA3ie_y.css`，与实际产物一致；JS/CSS 文件名与上一 release 相同（本轮仅样式 JSON 变化）。
- 因此**未执行 `build:web`**、未执行 `pnpm build`。

## 4. 新 release 与校验

- 路径：`data/releases/20261116-201312/`
  - `web/`：`index.html`、`assets/index-3xNaq4AC.js`、`assets/index-CAA3ie_y.css`、`assets/maplibre-gl-BJqcOGhp.js`、`favicon.svg`、`maps/*`
  - `maps/`：`maptiler-light-zh.json`、`maptiler-dark-zh.json`、`china-provinces.geojson`
- 校验：`web/` 与 `apps/web/dist` sha256 全一致；`maps/` 与 `apps/web/public/maps` sha256 全一致；两套样式各含 1 处 `china-city-boundaries`。
- `data/` 已在 `.gitignore` 内。

## 5. 切换

1. 核对 3000 端口监听者确为 PID 69727 后，精确 `kill -INT 69727`，约 0.2 秒内正常退出，端口释放（未按端口杀进程、未删 DB / uploads）。
2. 以原 node 绝对路径、根目录 cwd、原配置启动，仅 `WEB_DIST_DIR` / `MAPS_DIR` 指向新 release：
   - `WEB_DIST_DIR=<PROJECT_ROOT>/data/releases/20261116-201312/web`
   - `MAPS_DIR=<PROJECT_ROOT>/data/releases/20261116-201312/maps`
   - `DATABASE_PATH` / `STORAGE_DIR` / `MAPTILER_ORIGIN` / `COOKIE_SECURE` / `HOST` / `PORT` 与旧进程一致。
3. **新 PID：72489**（父进程 1，与原拓扑一致）。启动后仅清理了本次启动遗留的包装 shell（PID 72487，经核实为本轮 `bash -c` 包装器），node 未再重启。
4. 启动日志：`data/deploy-logs/server-20261116-201312.log`
   - 监听 `127.0.0.1:3000`、`<LAN_IP>:3000`、`<TAILSCALE_IP>:3000`
   - `databasePath=<PROJECT_ROOT>/data/terralens.sqlite`、`storageDir=<PROJECT_ROOT>/data/uploads`
   - 未新增迁移（本轮无 server/contracts 变更）。

## 6. 部署后必要检查（全部通过）

| 检查 | 结果 |
| --- | --- |
| `http://127.0.0.1:3000/api/health` | 200 `{"status":"ok",...}` |
| `http://127.0.0.1:3000/` | 200，972 B，引用 `/assets/index-3xNaq4AC.js`、`/assets/index-CAA3ie_y.css` |
| `/assets/index-3xNaq4AC.js` | 200 `application/javascript`，778,138 B |
| `/assets/index-CAA3ie_y.css` | 200 `text/css`，130,899 B |
| `/favicon.svg` | 200 `image/svg+xml` |
| `/maps/maptiler-light-zh.json` | 200，20,266 B，含 `china-city-boundaries` |
| `/maps/maptiler-dark-zh.json` | 200，20,265 B，含 `china-city-boundaries` |
| `/admin` | 404 |
| `http://<TAILSCALE_IP>:3000/` 与 `/api/health` | 200 / 200 |

## 7. 未覆盖边界

- 未跑 `typecheck` / `test:web` / `test:server` / `test:e2e` / `pnpm schemas`（用户指令）。
- 未做浏览器渲染核验：市界图层的实际显示效果（暗/亮两套皮肤、zoom 9 起）未在浏览器或实体设备上肉眼确认；仅确认样式 JSON 经 HTTP 正确下发。
- 未做瓦片、数据、DB / uploads 内容核验。

## 8. 回滚

将 `WEB_DIST_DIR` / `MAPS_DIR` 指回 `data/releases/20261116-200132/{web,maps}` 后重启 node 即回到本轮之前状态；DB 与 uploads 本轮未变更。
