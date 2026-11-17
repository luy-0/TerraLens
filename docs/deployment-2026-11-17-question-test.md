# 2026-11-17 准备页题目测试：提交与正式 Node 部署

## 1. 范围

- 本轮只提交并部署「准备页题目测试」功能。提交 `18414a0`（`feat(room): 准备页支持本地测试题目评分`）包含：
  - `apps/web/src/components/room/question-list.tsx`、`question-list.test.tsx`、`question-test-dialog.tsx`、`question-test-dialog.test.tsx`
  - `apps/web/src/lib/question-test.ts`、`question-test.test.ts`、`scoring.ts`、`scoring.test.ts`
  - `apps/web/src/routes/manage-page.tsx`
  - `docs/adr/2026-11-17-question-test-dialog.md`
  - `docs/acceptance.md` 第 22 节、`docs/product-requirements.md` 本地测试段落、`docs/technical-design.md` 文末测试小节（共享文档只 stage 本功能 hunk）
- 未 `git add .`、未 reset、未 stash；其他窗口的地图样式 / 图片预览 / 全屏 / 直接提交等已上线未提交改动原样保留在工作区。
- 未 push（用户未要求）。

## 2. 部署前状态

- 正式监听者：PID **70769**，命令 `<NODE_BIN> <PROJECT_ROOT>/apps/server/dist/index.js`，`PPID=1`，`lsof -iTCP:3000` 命中该 PID。
- 实际配置（白名单读取）：`NODE_ENV=production`、`HOST=0.0.0.0`、`PORT=3000`、`MAPTILER_ORIGIN=http://127.0.0.1:3650`、`COOKIE_SECURE=false`、`DATABASE_PATH=<PROJECT_ROOT>/data/terralens.sqlite`、`STORAGE_DIR=<PROJECT_ROOT>/data/uploads`、`WEB_DIST_DIR=data/releases/20261117-152305/web`、`MAPS_DIR=data/releases/20261117-152305/maps`。
- 回滚 release：`data/releases/20261117-152305/{web,maps}`。

## 3. 构建与 release

- 复用已通过的构建：`pnpm typecheck`、`pnpm test:web`（21 files / 132 tests）、后端评分 7 项、`pnpm build` 全部 exit 0，日志 `<LOCAL_TEMP_PATH>`。
- 新建 ignored release `data/releases/20261117-155306/{web,maps}`：`apps/web/dist` → `web`，`apps/web/public/maps` → `maps`。
- `apps/server/dist` 保持原目录（未备份/未覆盖），新 Node 直接运行该产物。
- release 由工作区构建，因此除本功能提交外，还包含**已上线但未提交**的基线（地图样式、图片预览、地图全屏、直接提交等），不能声称等于纯 git HEAD。

## 4. 切换

1. 复核 `lsof -iTCP:3000` 监听者 = 70769 且命令含 `apps/server/dist/index.js`，`kill -INT 70769`；等待退出且端口释放（未按端口杀进程）。
2. 以原 node 绝对路径、仓库根 cwd、原配置启动，仅把 `WEB_DIST_DIR` / `MAPS_DIR` 指向新 release：

   ```
   nohup env NODE_ENV=production HOST=0.0.0.0 PORT=3000 \
     MAPTILER_ORIGIN=http://127.0.0.1:3650 COOKIE_SECURE=false \
     DATABASE_PATH=<PROJECT_ROOT>/data/terralens.sqlite \
     STORAGE_DIR=<PROJECT_ROOT>/data/uploads \
     WEB_DIST_DIR=<PROJECT_ROOT>/data/releases/20261117-155306/web \
     MAPS_DIR=<PROJECT_ROOT>/data/releases/20261117-155306/maps \
     <NODE_BIN> <PROJECT_ROOT>/apps/server/dist/index.js \
     > data/deploy-logs/server-20261117-155306.log 2>&1 &
   ```

3. 新 PID **78672** 监听 `*:3000`；启动命令为 `nohup … &` 且输出重定向到日志，不占终端。启动时 PPID 78660 是部署 shell 本身，node 不随该 shell 退出。
4. 日志无 `level":50`（error）与 `level":40`（warn）。

## 5. 部署后只读检查

| 检查 | 结果 |
| --- | --- |
| `/api/health` 回环 `127.0.0.1:3000` | 200 `{"status":"ok",…}` |
| `/api/health` LAN `<LAN_IP>:3000` | 200 |
| `/`（回环与 LAN） | 200，引用 `/assets/index-BwC6vSf2.js` + `/assets/index-D28RrE5R.css` |
| 线上 `index-BwC6vSf2.js` | sha256 `9b93e76b48d46e404452827e1eb2b1d5be13e865e47e1421680f8737b49c5f6e`，与 release 逐字节一致 |
| 线上 `index-D28RrE5R.css` | sha256 `bafb92cb098f91f064d40b75637d5f01238bb2f576bca2c1122522a592273f6b`，与 release 逐字节一致 |
| 线上 `maplibre-gl-BJqcOGhp.js` | 200（与 release 一致，sha256 前缀 `cb29bda79d48888b`） |
| 线上 bundle 功能文案 | 命中「测试题目」「提交测试选点」「重新测试」各 1 处 |
| `/maps/maptiler-light-zh.json`、`maptiler-dark-zh.json`、`china-provinces.geojson` | 200，sha256 与 release 一致 |
| `/admin` | 404 |

## 6. 未覆盖与回滚

- 未运行浏览器 E2E（`tests/e2e` 按冻结指令未改未跑）；未做实体手机 / 投屏验收。
- 未建房、未改设置、未提交答案、未修改 DB / uploads；未启动或重启 MapTiler（3650 未动）。
- **回滚**：把 `WEB_DIST_DIR` / `MAPS_DIR` 指回 `data/releases/20261117-152305/{web,maps}`，精确重启当前 node（PID 78672）即回到本轮部署前状态。本轮 DB、uploads 与 `apps/server/dist` 未变更。
