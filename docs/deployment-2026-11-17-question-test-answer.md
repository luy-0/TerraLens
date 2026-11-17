# 2026-11-17 准备页题目测试「始终显示正确答案」：提交与正式 Node 部署

## 1. 范围与提交

- 功能提交 **`2cba8c3`**（`feat(room): 管理界面试玩始终显示正确答案`）：
  - `apps/web/src/components/room/question-test-dialog.tsx`、`question-test-dialog.test.tsx`
  - `docs/adr/2026-11-17-question-test-dialog.md`、`docs/product-requirements.md` 本地测试段、`docs/technical-design.md` 文末题目测试小节、`docs/acceptance.md` 第 22 节与 22.5（共享文档只 stage 本功能 hunk）
- 只 `git add` 本功能文件与共享文档本功能 hunk；未 `git add .`、未 reset / stash、未 push。其他窗口的地图样式 / 图片预览 / 全屏 / 可配置评分参数 `scoreDecayMeters` / 本机房间列表等已上线未提交改动原样保留在工作区。
- `question-test-dialog.tsx` 工作区同时含其他窗口的 `scoreDecayMeters` 透传改动，提交的 blob 明确剔除该分支，只保留「始终显示正确答案」；`scoreDecayMeters` 4 处改动仍在工作区未提交。

## 2. 验证（本轮实跑）

| 命令 | 日志 | 真实 exit | 结果 |
| --- | --- | --- | --- |
| `vitest run src/components/room/question-test-dialog.test.tsx` | `<LOCAL_TEMP_PATH>` | 0 | 12 项通过 |
| `pnpm typecheck` | `<LOCAL_TEMP_PATH>` | 0 | contracts + web + server 全通过 |
| `pnpm build` | `<LOCAL_TEMP_PATH>` | 0 | contracts → web → server；`index-Xq4Mz82n.js` 878.63 kB、`index-rH8NSDLN.css` 137.48 kB、`maplibre-gl-BJqcOGhp.js` 1,105.11 kB |
| `git diff --cached --check` | 终端 | 0 | 无空白错误 |

未运行 `pnpm test:web` 全量、`pnpm test:e2e`（按指令冻结未跑）、后端测试；按用户要求不做过度测试。

## 3. 部署前状态

- 正式监听者：PID **80505**，命令 `<NODE_BIN> <PROJECT_ROOT>/apps/server/dist/index.js`，`PPID=1`。
- 白名单读取的实际配置：`NODE_ENV=production`、`HOST=0.0.0.0`、`PORT=3000`、`MAPTILER_ORIGIN=http://127.0.0.1:3650`、`COOKIE_SECURE=false`、`DATABASE_PATH=<PROJECT_ROOT>/data/terralens.sqlite`、`STORAGE_DIR=<PROJECT_ROOT>/data/uploads`、`WEB_DIST_DIR=data/releases/20261117-160007/web`、`MAPS_DIR=data/releases/20261117-160007/maps`。
- 回滚 release：`data/releases/20261117-160007/{web,maps}`。

## 4. 构建与 release

- 新 release `data/releases/20261117-161039/{web,maps}`：`apps/web/dist` → `web`，`apps/web/public/maps` → `maps`。
- 部署产物由工作区构建，因此除本功能提交外还包含**已上线但未提交**的基线（地图样式 / 图片预览 / 地图全屏 / 可配置评分参数 / 本机房间列表等）。本轮 `pnpm build` 同时重建了 `packages/contracts/dist` 与 `apps/server/dist`，新 Node 运行的 server 产物包含工作区的 `scoreDecayMeters` 服务端改动；该部分不属于本次提交。
- 沿用现有 DB（`data/terralens.sqlite`）与 uploads（`data/uploads`），未迁移、未改业务数据；未启动 / 重启 MapTiler（3650 未动）。

## 5. 切换

1. 复核 `lsof -iTCP:3000` 监听者 = 80505 且命令含 `apps/server/dist/index.js`，`kill -INT 80505`；约 200ms 内退出且端口释放（未按端口杀进程）。
2. 以原 node 绝对路径、仓库根 cwd、原配置启动，仅 `WEB_DIST_DIR` / `MAPS_DIR` 指向新 release：

   ```
   nohup env NODE_ENV=production HOST=0.0.0.0 PORT=3000 \
     MAPTILER_ORIGIN=http://127.0.0.1:3650 COOKIE_SECURE=false \
     DATABASE_PATH=<PROJECT_ROOT>/data/terralens.sqlite \
     STORAGE_DIR=<PROJECT_ROOT>/data/uploads \
     WEB_DIST_DIR=<PROJECT_ROOT>/data/releases/20261117-161039/web \
     MAPS_DIR=<PROJECT_ROOT>/data/releases/20261117-161039/maps \
     <NODE_BIN> <PROJECT_ROOT>/apps/server/dist/index.js \
     > data/deploy-logs/server-20261117-161039.log 2>&1 &
   ```

3. 新 PID **85279** 监听 `*:3000`；`nohup … &` 且输出重定向到 `data/deploy-logs/server-20261117-161039.log`，不占终端。日志无 `level":50`（error）/ `level":40`（warn）。

## 6. 部署后只读检查

| 检查 | 结果 |
| --- | --- |
| `/api/health` 回环 `127.0.0.1:3000` | 200 `{"status":"ok",…}` |
| `/api/health` LAN `<LAN_IP>:3000` | 200 |
| `/` | 200，引用 `/assets/index-Xq4Mz82n.js` + `/assets/index-rH8NSDLN.css` |
| 线上 `index-Xq4Mz82n.js` | sha256 前缀 `a23feddfb4c40f8e`，与 release 字节一致 |
| 线上 bundle 新文案 | 命中「管理界面试玩始终显示正确答案」「绿点为正确答案；点击地图放置试答点」 |
| 进程 | 新 PID 85279，`WEB_DIST_DIR` / `MAPS_DIR` 指向 `20261117-161039` |

访问地址：`http://<LAN_IP>:3000/`（本机 `http://127.0.0.1:3000/`）。

## 7. 未覆盖与回滚

- 未跑浏览器 E2E / Playwright，未做实体手机与投屏验收；未建房、未改设置、未提交答案、未写 DB / uploads。
- 未执行 `pnpm schemas`（本轮 contracts 未改）。
- **回滚**：把 `WEB_DIST_DIR` / `MAPS_DIR` 指回 `data/releases/20261117-160007/{web,maps}` 并精确重启当前 node（PID 85279）。注意 `apps/server/dist` 已被本轮构建覆盖为当前工作区版本，回滚 UI 不会回滚 server 产物。
