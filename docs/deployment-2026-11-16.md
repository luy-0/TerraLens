# 2026-11-16 生产部署记录

## 1. 决策与授权

- 用户本轮原话要求：**停止额外网络测试并直接部署**。据此本次部署**不含新增测试证据**；第 12 节两个新揭题 E2E 场景仍**未运行**。
- 此前窗口真实执行过的后端 72 项、前端 38 项单测与已通过的 5 个 E2E spec 结果**原样保留**，本次未重跑、未推翻。
- 揭题同步口径沿用 PM 此前裁决（见 `docs/acceptance.md` 第 12 节），用户授权按现状上线：正常可校时网络以 `/api/health` RTT 中点估计为准；极端非对称慢链路存在 `rtt/2` 量级误差（run04 的约 1502ms 迟展示即此类），**不保证全部设备严格同时揭题**。

## 2. 部署前确认

| 项 | 结论 |
| --- | --- |
| PID 29108（本任务测试准备 pi） | 确认是本项目 cwd 的准备会话、无子进程；精确 `kill -INT` 后 2 秒内正常退出 |
| PID 27487（前轮 pi） | 已结束，进程不存在 |
| PID 9457（交互会话） | **未触碰**，仍在运行 |
| 3310 临时测试服务 | 无监听、测试临时 DB 已由 global-setup teardown 清理；未按端口杀任何进程 |
| `git diff --check` | exit 0 |
| 旧生产进程 | PID 79283，`<NODE_BIN> <PROJECT_ROOT>/apps/server/dist/index.js`，cwd `<PROJECT_ROOT>` |

旧进程非敏感白名单配置（从 `ps eww` 过滤，未输出全量环境 / `.env` / Key）：

```
NODE_ENV=production
HOST=0.0.0.0
PORT=3000
MAPS_DIR=<PROJECT_ROOT>/apps/web/public/maps
MAPTILER_ORIGIN=http://127.0.0.1:3650
COOKIE_SECURE=false
WEB_DIST_DIR=<PROJECT_ROOT>/apps/web/dist   # 本次唯一变更项
```

以启动日志 `databasePath=` / `storageDir=` 实际生效值为准：数据库 `<PROJECT_ROOT>/data/terralens.sqlite`、uploads `<PROJECT_ROOT>/data/uploads`。本节不对 `DATABASE_PATH` / `STORAGE_DIR` 等环境变量是否被显式设置作断言；`MAX_IMAGE_PIXELS` / `DEADLINE_TIMER_ENABLED` / `DEADLINE_TICK_MS` / `LOG_LEVEL` 本次未单独核实，不作断言。

## 3. 构建

- 命令：`pnpm build`（contracts → web → server），**exit 0**。
- 原始日志：`data/deploy-logs/build-20261116-164437.log`
- 产物：`apps/web/dist/index.html` 引用 `/assets/index-C1d2TVl-.js`、`/assets/index-CS7aDXVY.css`。

## 4. 数据库一致性备份

- 方式：better-sqlite3 `db.backup()`（在线备份 API），**不是 `cp` 主文件，未删 WAL**；主库数据几乎全在 889,952 B 的 WAL 中。
- 路径：`data/backups/20261116-164518/terralens.sqlite`（155,648 B）
- 校验日志：`data/backups/20261116-164518/verify.log`
  - `quick_check` = ok，`integrity_check` = ok，`foreign_key_check` = 0 行
  - 表计数：`__drizzle_migrations`=2、`admin_sessions`=7、`game_sessions`=2、`idempotency_keys`=5、`image_assets`=3、`player_sessions`=3、`players`=3、`questions`=5、`rooms`=5、`submissions`=4
- 备份可读性在部署后再次验证：`quick_check` = ok，计数一致。
- `uploads` 保持 `<PROJECT_ROOT>/data/uploads` 原路径，未移动、未修改；文件数 3（3 个 `.webp`，1.9 MB）。

## 5. 前端 release

- 路径：`<PROJECT_ROOT>/data/releases/20261116-164518/web`（`data/` 已被 `.gitignore` 忽略）
- 内容：`index.html`、`assets/index-C1d2TVl-.js`、`assets/index-CS7aDXVY.css`、`assets/maplibre-gl-BJqcOGhp.js`、`favicon.svg`、`maps/*.json`、`maps/china-provinces.geojson`
- 核对：与 `apps/web/dist` 逐文件 sha256 完全一致；`index.html` 中的资源引用与实际文件名一致。
- 记录：`data/deploy-logs/deploy-20261116-164518.log`

## 6. 切换与新进程

1. 对已核实的 PID 79283 精确 `kill -INT`，2 秒内正常退出（未杀端口、未删 DB / uploads）。
2. 以原 node 绝对路径、根目录 cwd、原白名单配置 + 新 `WEB_DIST_DIR` 分离式（detached）启动：
   `apps/server/dist/index.js`
3. **新 PID：30676**（已脱离启动壳，父进程为 1，与原部署拓扑一致）。
4. 启动日志：`data/deploy-logs/server-20261116-164518.log`
   - 监听 `127.0.0.1:3000`、`<LAN_IP>:3000`、`<TAILSCALE_IP>:3000`
   - `databasePath=<PROJECT_ROOT>/data/terralens.sqlite`、`storageDir=<PROJECT_ROOT>/data/uploads`
5. 迁移由启动流程自动应用（**未手写生产 SQL、未造测试数据**）：
   - 0002 `rooms_management_key_hash_unique`：上线前已确认 `rooms` 无重复 `management_key_hash`，索引建成。
   - 0003 移除 `settings_json.questionCount`：5 个房间与 2 个赛次的 `settings_json` 现仅剩 `answerDurationSeconds`；`question_ids_json` 与已结算成绩未变。
   - `__drizzle_migrations` 2 → 4；业务表计数保持 rooms 5 / questions 5 / submissions 4 / game_sessions 2 / image_assets 3 / players 3 / players_sessions 3 / admin_sessions 7。

## 7. 部署后只读检查（全部通过）

| 检查 | 结果 |
| --- | --- |
| `http://127.0.0.1:3000/api/health` | 200 `{"status":"ok",...}` |
| `http://127.0.0.1:3000/` | 200，972 B，引用 `/assets/index-C1d2TVl-.js`、`/assets/index-CS7aDXVY.css` |
| `/assets/index-C1d2TVl-.js` | 200 `application/javascript`，651,165 B |
| `/assets/index-CS7aDXVY.css` | 200 `text/css`，129,252 B |
| `/favicon.svg` | 200 `image/svg+xml` |
| `/map-tiles/0/0/0` | 200 `application/x-protobuf`，64,821 B（二进制 MVT，非 HTML） |
| `/admin` | 404 |
| `http://<TAILSCALE_IP>:3000/` | 200 |
| `http://<TAILSCALE_IP>:3000/api/health` | 200 |
| 生产库 `quick_check` / `foreign_key_check` | ok / 0 行 |
| `uploads` 文件数 | 3（未变） |
| 备份可读 | 是（`quick_check` ok） |
| MapTiler | 未启动、未重启，仅经 Node 代理只读访问 `127.0.0.1:3650` |

## 8. 未运行 / 未覆盖边界

- 未运行 `typecheck`、`test:web`、`test:server`、`pnpm test:e2e`、`pnpm schemas`（用户指令：不跑任何测试）。
- 第 12 节两个新揭题 E2E 场景仍未运行，状态保持「未运行 / 待验证」，不写成通过。
- 未做实体手机扫码、现场投影仪、跨设备肉眼校准；揭题同步在极端非对称慢链路仍有 `rtt/2` 量级误差，不保证全部设备严格同时。
- 部署当时**未** `git commit` / `push`；未在生产创建房间或写入任何测试数据。（此后提交状态见第 10 节。）

## 9. 回滚提示

- 前端：把 `WEB_DIST_DIR` 指回 `<PROJECT_ROOT>/apps/web/dist` 或上一个 release 后重启 node。
- 数据：备份 `data/backups/20261116-164518/terralens.sqlite` 为迁移前一致性快照；0002/0003 为结构 / JSON 清理型迁移，业务行数未变。

## 10. 提交状态（部署完成后补记）

- 第 8 节「未 `git commit`」仅描述**部署当时**的状态；部署完成后，按用户要求把本轮改动拆为 3 个**本地**提交，**未 push**。本节不改变第 8 节的历史事实，只补充后续状态。
- 分批：
  1. 后端与契约：`apps/server`、`packages/contracts`（Key 恢复、题数派生规则、统一揭题、迁移与服务端测试）；
  2. 前端：`apps/web`、`pnpm-lock.yaml`（面向用户文案、结果图片布局、校时同步、DOM 与时钟测试及依赖）；
  3. 浏览器回归 / 文档：`tests/e2e`、`docs`、`AGENTS.md`、`README.md`。
- 提交前核对：改动范围与 `git status` / `git diff --stat` 均为本轮授权迭代；逐批 `git add` 后检查暂存清单，无凭据、`.env`、运行数据库 / WAL、`uploads`、`data/`、`releases/`、构建产物、`test-results` / trace / 截图或大型地图数据；未使用 `git add -f`；未做 `reset` 等破坏性操作。
- 本轮提交前进程核对：上一部署 pi 会话 **PID 29829 已不存在**（无需 SIGINT）；生产 Node **PID 30676**、交互会话 **PID 9457**、MapTiler 均**未触碰**。
- 提交后 `git status --short` 应为空；提交 hash 以 `git log --oneline -3` 为准。
