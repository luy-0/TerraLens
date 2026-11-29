# TerraLens MVP 核心验收清单

- 更新：2026-11-16（追加第 16 节；第 1–15 节为历史记录，保持原样）。
- 状态口径：**通过（自动化）**、**部分通过**、**未覆盖（现场建议）**。不以“未执行”笼统代替边界说明。
- 用户停止测试后的冻结状态：E2E 代码完整保留；最新前端复制弹窗与实时同步可靠性修复**已落盘但本轮未回归**，不写成通过，也不写成当前确定仍存在。

## 1. 范围与口径

- 只验收已确认 MVP：创建房间、题目/图片、主持与玩家加入、同步答题、地图选点、提交/修改、手动/超时结算、结果、下一题/总分、多赛次与历史、刷新/重连/重启、房间级权限、单 Node 生产与同源地图。
- 非范围：账号/密码/邮箱、Guest、Round、视觉识别、完全离线、速度评分、额外视角、全局管理员、房主参赛排名。
- PM 本轮裁决：浏览器 1920×1080 主持 + 至少 3 玩家独立 context（其中 2 个 390×844 手机视口）+ 主机 LAN IP + 真实 MapTiler 只读，足以作为工程验证；**实体手机扫码、现场投影仪、WGS84 地标肉眼校准是现场复核建议，不是 MVP 阻塞项**。见 `docs/adr/2026-11-14-e2e-acceptance-scope.md`。

## 2. 证据源

- 后端：`pnpm test` / `pnpm test:server` 12 files / 54 tests passed（含 `pm-state-audit` 11/11、`pm-image-access` 4/4）。
- 浏览器：`tests/e2e/core-game.spec.ts` 在 LAN 3 玩家 + 2 手机视口的最新运行 **1 passed（35.1s）**；启动独立生产 Node、临时 SQLite/uploads、真实 MapTiler 只读。
- 管理/复制：`tests/e2e/admin-share-copy.spec.ts` 在修复前版本可复现复制弹窗跨路由不关闭；前端修复已落盘、本轮停止测试未回归。断言保留，不写成通过。
- 构建/类型：此前 `pnpm typecheck`、`pnpm build` 通过；最新前端修复后未重新 build/typecheck（冻结指令）。
- 截图/日志：测试代码写入 ignored 的 `test-results/e2e-artifacts/`、`test-results/e2e-server.log`；trace 默认 off，避免 Key 写入轨迹。冻结清理后仅保留不含 Key 的 `admin-share-qr.png`，其余截图需下一次正式运行时重新生成。

## 3. 30 项状态

| ID | 状态 | 证据 / 未覆盖边界 |
| --- | --- | --- |
| A-01 | 部分通过 | `auth.test.ts` + core E2E 创建房间；六位码、Key 原值可在管理页再次查看、无全局管理员。未独立注入前导零与并发碰撞场景。 |
| A-02 | 通过（后端） | `auth.test.ts`、`admin-key-recovery.test.ts`、E2E `admin-key-recovery.spec.ts` 仅 Key 恢复 + Key 换浏览器恢复、QR/URL/存储不含 Key；同房间 host 禁玩与跨房间玩家由 HTTP 后端测试覆盖；浏览器未单独重演 host 跨房。 |
| A-03 | 通过 | `auth.test.ts` 30 天 Cookie、名单；core E2E 3 个独立玩家 context 加入；中途加入由后端测试。 |
| A-04 | 通过 | `game-flow.test.ts` 单未结束赛次/多赛次；core E2E 再开赛第 2 场与第 1 场历史保留。 |
| A-05 | 通过 | `questions.test.ts` 设置/ready/锁；`question-count-derived.test.ts` 题数派生（0/1/101 题、列表同步、旧存储兼容、历史不变、权限与锁定）；core E2E 排序、2 道已选题目、25 秒配置；开赛后锁定的 UI 点击未重演，后端测试覆盖。 |
| B-01 | 通过 | `images.test.ts` JPEG/PNG/WebP、15 MiB、像素上限；core E2E 上传 GPS/无 GPS JPEG。 |
| B-02 | 通过 | `pm-state-audit` + core E2E：公开 description、内部 notes 分离，GPS 预填与无 GPS 手输，ready 校验。 |
| B-03 | 部分通过 | 后端验证去 EXIF/GPS、WebP、资源 ID URL；未用带 Orientation 的独立样本在浏览器做目视方向核验。 |
| B-04 | 通过 | 后端审计 + `pm-image-access` + core E2E：当前题 description 可见、notes 不泄露、未来题图片拒绝。 |
| B-05 | 通过 | `questions.test.ts` 状态转换、内容变更回 draft、跨房间引用、进行中锁定。 |
| C-01 | 通过 | `game-flow.test.ts` + core E2E 阶段、deadline、服务端时间。 |
| C-02 | 通过 | `pm-state-audit` 手动/超时只结算一次、截止后提交拒绝。 |
| C-03 | 通过 | core E2E 手动结束 Q1 后结果停留；Q2 不点击自动超时；展示答案/提交/未作答。 |
| C-04 | 通过 | `game-flow.test.ts` 版本/幂等；core E2E 下一题与最后一题结束。 |
| C-05 | 部分通过 | `restart.test.ts` 重启只结算当前题；core E2E 玩家断网/恢复；主持人离线跨截止未在浏览器重演。 |
| D-01 | 通过 | `game-flow.test.ts` + core E2E 地图选点、提交、修改、刷新恢复最后坐标。 |
| D-02 | 通过 | `scoring.test.ts` 0/1/5/10/25/50/100/200/400 km 与 0–100 整数。 |
| D-03 | 通过 | `game-flow.test.ts` + core E2E：P1 2 题、P2 1 题、P3 0 题；零作答 0 分在榜；host 不在榜。 |
| D-04 | 通过 | `game-flow.test.ts` 赛次隔离；core E2E 新赛次与历史第 1 场保留。 |
| D-05 | 通过 | `game-flow.test.ts` 当前内容/固化分数；core E2E 历史详情弹窗与提示；赛后编辑内容由后端测试。 |
| E-01 | 通过（工程验证） | core E2E：1920×1080 host + 3 players（2×390×844 手机视口）经 LAN IP 看同题；真实瓦片/图片 200。实体设备同步未覆盖。 |
| E-02 | 部分通过 | 后端审计/图片授权 + E2E notes 不可见、本人提交可恢复；未在浏览器完整搜索 localStorage/所有网络响应中的他人坐标。 |
| E-03 | 部分通过 | core E2E 提交 A→修改→刷新得到新坐标；offline/online 恢复第 2 题；多标签、时钟偏移、断网跨截止未浏览器重演。 |
| E-04 | 部分通过 | core E2E 经 LAN IP、真实 `/map-tiles` 200、无 3650 直连、地图 canvas 可见并截图；实体手机与 WGS84 地标目视校准为现场建议。 |
| E-05 | 部分通过 | core E2E 2 个手机视口 + 1920 主持、QR SVG 可见、旁边分享链接与房间号一致且不含 Key；未真实解码 QR，实体手机扫码/现场投影未覆盖；复制弹窗未回归。 |
| F-01 | 通过 | `auth.test.ts`、`admin-key-recovery.test.ts`、`pm-image-access`、`game-flow.test.ts`：Key 原值 / 旧摘要兼容、服务端鉴权、玩家越权拒绝、排名排除 host。 |
| F-02 | 部分通过 | 后端 no-store/图片授权；E2E Key 不进入 URL/QR；未自动 grep 全量运行日志、未系统检查浏览器存储。 |
| F-03 | 通过 | `production-static.test.ts` + core E2E 生产构建/深链/API 404/图片/SSE。 |
| F-04 | 部分通过 | `production-static.test.ts` + `sse.test.ts` + core E2E 真实瓦片；反向代理 SSE 缓冲未在本轮验证。 |
| F-05 | 部分通过 | contracts/typecheck/API 路径与 DTO 白名单；未用自动扫描证明不存在 Guest/Round/临时别名，依赖代码/文档审查。 |

## 4. 五个剧本实际执行

1. 完整一场：core E2E 执行了 25 秒配置（非默认 60）、手动结束 Q1、Q2 超时、P1 修改并恢复、P2 只答 Q1、P3 全程零作答、排名/再开赛/历史。**部分通过**；默认 60 秒由后端测试，未在浏览器重演。
2. 图片/泄密审计：后端图片与权限测试 + E2E GPS/无 GPS 上传、description/notes、当前题图；PNG/WebP/15 MiB/伪装格式/EXIF Orientation 未在浏览器重演。**部分通过**。
3. 刷新/断网/重启：E2E 刷新恢复与 offline/online 恢复；后端重启测试；主持离线、多标签、时钟偏移未浏览器重演。**部分通过**。
4. 赛次隔离/历史：后端完整覆盖 + E2E 新赛次与第 1 场历史；赛后编辑内容/固化分数由后端测试，浏览器只验证历史弹窗。**部分通过**。
5. 地图/手机/二维码/权限：E2E LAN、2 手机视口、1920 主持、真实瓦片、QR 链接、Key 换浏览器；实体手机扫码、现场投影、WGS84 目视校准、host 同房浏览器重演未覆盖。**部分通过**。

## 5. 已知未回归 / 现场复核

- **复制弹窗关闭**：修复前可复现“点击进入新房间后 modal 保留并显示 Key”；前端修复已落盘，但用户停止测试，本轮未回归。`tests/e2e/admin-share-copy.spec.ts` 保留关闭断言；不得写成通过。临时 reload 绕过测试已按要求删除。
- **实体手机扫码、现场投影仪、WGS84 地标肉眼校准**：未覆盖；属于现场复核建议，不是本轮 MVP 阻塞。
- **完整 `pnpm test:e2e` 最新通过**：未覆盖；只记录 core 单项通过与管理/复制未回归。最新前端修复后未重新 build/typecheck。
- **`pnpm test:web`**：当前无前端单测文件；直接运行会明确失败，不空跑算通过。前端新增测试后按实际结果更新。

## 6. 未覆盖与后续

- 实体设备、真实扫码、投屏视觉、WGS84/GCJ-02 目视校准、反向代理 SSE 缓冲、多标签/时钟偏移。
- 管理 Key 轮换、管理登录限流、房间容量、取消等待赛次、孤儿图片清理。
- 用户已停止本轮测试；最新复制弹窗与实时同步修复未回归，后续若恢复测试再验证。

## 7. 2026-11-16 本轮迭代：文案清理与玩家结果布局

- 口径：本节为 2026-11-16 本轮前端迭代的独立追加记录，与第 1–6 节 2026-11-14 冻结历史并列；不回写、不改写旧结论。
- 两项结论均为**实现完成、编译/构建通过**，属**部分通过**，**不等于全量验收通过，也不等于已上线**。

### 7.1 前端用户文案清理

- ADR：`docs/adr/2026-11-16-user-facing-copy.md`
- 状态：**部分通过（实现完成，编译与构建通过；E2E 未执行）**。
- 证据：pi 实际运行 `pnpm --filter @terralens/web exec tsc -b --force --pretty false` 通过（0 error）；`pnpm --filter @terralens/web build` 通过。E2E 中对应可见文本断言已同步：`tests/e2e/utils.ts` 的 `已读取照片位置信息，请核对` / `照片未包含位置信息，请手动选点`，`tests/e2e/core-game.spec.ts` 的 `/已同步|正在重连/`；仅替换可见文本，未改测试流程、时序与选择器结构。
- 未覆盖：本轮**未执行 E2E**，断言同步未在浏览器中验证；未做真实手机 / 桌面浏览器视觉回归；未更新运行中的 3000 服务；未做正式部署。
- 边界：仅文案、错误提示与 E2E 可见文本，未改业务逻辑、API 契约与样式系统；MapTiler / OpenStreetMap 法定署名与 `WGS84 纬度/经度` 占位符按 ADR 保留。

### 7.2 玩家本题结果布局：图片在上、答案在下

- ADR：`docs/adr/2026-11-16-player-result-layout.md`
- 状态：**部分通过（代码已落盘，编译与构建通过；浏览器视觉未回归）**。
- 证据：改动 `apps/web/src/components/room/result-panel.tsx`、`apps/web/src/routes/player-room-page.tsx`；ADR 记录 `pnpm --filter @terralens/web exec tsc -b --pretty false` 与 `pnpm --filter @terralens/web build` 通过。静态审查确认：玩家分支题目图片卡位于答案网格之前且只有一张题目图片（答案卡内图片渲染受 `!isPlayer` 保护）；答案区顺序为地图 → 标准答案与本人提交文字 → 已提交玩家列表 → 最后一题提示；“我的提交”明确显示本人坐标与距正确答案距离；无本人提交时显示“本题未作答，按 0 分计入本场总分。”且不伪造坐标、不增加地图标记；主持人 / 历史视图仍走默认布局，结算阶段权限与阶段逻辑未改。
- 未覆盖：未在真实手机 / 桌面浏览器核验图片置顶与地图、答案同屏；未运行完整 E2E；未更新运行中的 3000 服务；未做正式部署。

### 7.3 本轮共同边界

- 两项均未进行真实手机 / 桌面浏览器视觉回归，未运行完整 `pnpm test:e2e`，未更新运行中的 3000 端口服务。
- 本轮最终联合 build 与正式部署由主代理协调并另行记录；在补做浏览器回归与联合验收前，**不得宣称已上线**。
- 第 1–6 节为 2026-11-14 冻结历史，保持原样；本节只追加新证据，不回填旧结论。

## 8. 2026-11-16 Key-only 恢复迭代实际结果

- 实现：新增 `POST /api/admin/session`（请求体只有管理 Key），复用统一签发逻辑，返回 `room`、`adminSessionExpiresAt` 与 `navigation`；旧按房间登录保留兼容。契约新增 `AdminKeyRecoveryRequest/Response/Navigation` 与 `API_PATHS.adminSession`，前端网络层直接引用该常量。
- 后端证据：`apps/server/test/admin-key-recovery.test.ts` 5/5 通过（仅 Key 命中所属房间、安全 Cookie 不含 Secure 且不回显 Key、错误 Key 401 无 Cookie、跨房间 403、切换 Key 只授权新房间、先玩后恢复移除当前赛次名单）。全量 `pnpm test:server` 14 files / 67 tests 通过。
- 浏览器证据：`tests/e2e/admin-key-recovery.spec.ts` 1 passed（首页仅 Key 恢复、错误 Key 停留并提示、刷新保持权限、从别的 manage 页输入 Key 导航到所属房间、Key 不入 URL/localStorage/sessionStorage）；真实浏览器、真实生产 Node，无 mock。
- 构建：`pnpm typecheck`、`pnpm build`、`pnpm schemas`（54 JSON Schema）通过。
- 2026-11-16 收尾复跑（当前工作区实际执行，未重启 3000、未动 MapTiler）：`pnpm typecheck` exit 0；`pnpm test:server` 14 files / 67 tests passed exit 0；`pnpm build` exit 0；`pnpm exec playwright test tests/e2e/admin-key-recovery.spec.ts` 1 passed exit 0。该轮额外在 spec 首步补充断言：旧首页 `#manage-code` 房间号输入框计数为 0，恢复表单内仅 1 个输入框（`#manage-key`）。
- 未覆盖：限流、Key 轮换、多标签并发恢复、公网反代场景。
- 注：本轮同时存在其他 agent 的题数派生 / 产品文案改动，以上结果基于当前工作区合并后状态运行；若契约继续变动需重跑。

## 9. 2026-11-16 等待赛次编辑窗口修复

- 实现：`apps/web/src/routes/manage-page.tsx` 的锁定判断改为仅 `answering` / `question_result`；`waiting` 赛次下作答时长、题序和题目内容仍可编辑。`room-settings-card.tsx`、`start-session-card.tsx`、`question-list.tsx` 删除“创建本场后锁定”等错误提示，改为“等待阶段可调整，开赛后锁定”。
- 后端：本轮未改服务端。既有 `apps/server/test/question-count-derived.test.ts` 覆盖等待阶段设置 / 题序同步到等待赛次，以及开始后设置 / 题序修改返回 409 `room_locked`。
- 浏览器：新增 `tests/e2e/session-lock-edit-window.spec.ts`，真实创建房间与等待赛次后修改 45 秒、调整题序，开始后验证控件禁用，并直接请求 API 断言 409 `room_locked`。**测试已落盘，本轮未运行**；不写成通过。
- 边界：本轮未重新 build / typecheck，未运行完整 E2E，未更新运行中的 3000 服务，未动 MapTiler。

## 10. 2026-11-16 统一揭题与冷启动时钟采样修复

- 口径：本节为 2026-11-16 独立追加记录，与第 1–6 节冻结历史并列；不回写旧结论。
- 状态：**部分通过（单测 + typecheck 实际通过；build / E2E / 部署未执行）**，**不等于最终验收通过，也不等于已上线**。

### 10.1 实现范围（已落盘）

- 契约：`QUESTION_REVEAL_DELAY_MS = 5000`；`questionStartedAt` 语义为“统一揭题时刻”，`deadlineAt = questionStartedAt + 作答时长`；新增错误码 `question_not_started`。复用既有 `question_started_at` 列，不新增 Round / 阶段 / 迁移。
- 后端：`start` / `next-question` 写入 `now + 5000`；揭题前提交与手动结束返回 409 `question_not_started`；`canEndQuestion` 在准备期为 `false`；SSE 摘要保持安全摘要；结果 / 幂等 / 超时 / 重启规则不变。
- 前端：`serverClock` 往返中点估计 + 单调时间推进 + 保留高 RTT 样本 + 不确定度仅作诊断；`GET /api/health` 轻量校准与冷启动主动低 RTT 重采样；`useCountdown` / `useQuestionReveal` 共用同一校准；host / player 准备期隐藏图片、题干与地图操作，只显示最长 5 秒准备倒计时；完整视图提前下发图片 / 题干供预加载；`revealAt` 在 API 边界一对一映射。
- 文档：`docs/adr/2026-11-16-unified-question-reveal.md`、`docs/api.md`、`docs/technical-design.md`、`docs/product-requirements.md`。

### 10.2 首轮中间态（已修复，不得当作通过）

首轮实现存在两个被否决 / 修复的点：

1. `ServerClock` 只接受 RTT ≤ 4 秒的样本，高 RTT 响应被拒绝后退回 `noteFallback`，把响应的 `serverNow` 锚到**收到响应的本地时刻**。冷启动 / 刷新遇到 6–10 秒慢响应时，锚点比真实服务端时间旧一个下行时长，会重新等接近完整 5 秒，违反“晚到不重新等”。
2. 曾尝试“`remaining <= uncertainty` 立即揭题”的退化策略。上行 6 秒、服务端收到请求时才开题、回包很快时，真实揭题时刻仍在未来 5 秒，该策略会提前展示，主动破坏多端同步；PM 已明确否决。

上面两点均**未进入 build / E2E 验收**，仅作为中间态记录；当前工作区代码已不含这两种行为。

### 10.3 冷启动修复后的实际运行结果（本轮真实执行）

- `pnpm typecheck` → **exit 0**（contracts + web + server，包含测试 tsconfig）；日志 `<LOCAL_TEMP_PATH>`。
- `apps/server pnpm exec vitest run` → **15 files / 71 tests passed**（既有 67 个 + 新增 4 个统一揭题集成测试）；日志 `<LOCAL_TEMP_PATH>`。
- `apps/web pnpm exec vitest run` → **2 files / 20 tests passed**；日志 `<LOCAL_TEMP_PATH>`。
- 单测覆盖（真实结果，不是计划）：
  - `server-clock.test.ts`：往返中点估计；本地墙上时钟偏快 45 秒与 ±跳变不影响估计；唯一初始 6 秒 / 10 秒高 RTT 样本被接受且**不**把旧 `serverNow` 硬锚到收到时刻；随后 40ms health 样本立即替换慢锚点；RTT 相同取新样本、窗口轮换；新 clock 实例（刷新 / 冷启动）不继承旧锚点；无样本时 `calibrated=false` 并标记不确定；顶层与 `session.serverNow` 样本解析。
  - `question-reveal.test.ts`：准备期最多 5 秒；到点 / 晚到立即揭题；**唯一 6 秒慢样本只等约 2 秒**（不重等 5 秒、不立即揭题）；**唯一 10 秒慢样本中点已到揭题时刻立即展示**；**大不确定度不提前**（remaining 4s > uncertainty 3s 仍显示准备期）；**6 秒旧题响应 + 快速 health 采样立即展示且不重等**；**单上行长延迟场景 health 校正后等待真实未来时刻**；刷新 / 新实例不硬锚。
  - `apps/server/test/question-reveal.test.ts`：`questionStartedAt = now + 5000`、`deadlineAt = 揭题 + 时长`；准备期视图下发图片 / 题干但无答案；揭题前提交 / 手动结束 409；揭题前 1ms 与恰好时刻边界；截止边界；刷新 / 晚加入 / 重启保持同一绝对时刻；幂等重放不重置；SSE 摘要不含题目内容；准备期定时结算不提前结束本题。
  - 既有 67 个后端测试在时钟 helper 适配后全部通过（未删除断言）。

### 10.4 显式未覆盖 / 待统一窗口

- 本轮**未执行** `pnpm build`、`pnpm schemas`（契约 JSON Schema 生成待统一窗口）、`pnpm test:e2e`，未部署，未操作 MapTiler，未重启 3000。
- `tests/e2e/question-reveal.spec.ts` 已落盘但**未运行**（copy agent 持统一构建窗口）。该 spec 使用 Chromium CDP 网络延迟与设备时钟偏差，真实请求发往生产 Node，无 `route.fulfill`、无 localStorage 业务注入、无 mock；运行结果需在统一窗口补记。
- 未做实体手机扫码、现场投影仪与跨设备肉眼校准；网络上下行不对称时中点估计仍有 rtt/2 量级误差，本轮**不承诺绝对同步**，仅保证不因迟到响应重新等完整 5 秒、且不因不确定度主动提前。
- 契约 schema 与统一 build 产物需在下一个窗口重新生成 / 构建后才能作为最终验收证据。

## 11. 2026-11-16 交付窗口 run03：HTTP 采样边界、请求代次、零提交与揭题时序（真实执行）

- 口径：本节为独立追加记录，不回写第 1–10 节历史结论。日志目录 `<LOCAL_TEMP_PATH>`，每条命令独立原始日志与真实 exit。
- 状态：**部分通过**。`typecheck` / `test:web` / `build` / `session-lock-edit-window` 通过；`question-reveal.spec.ts` **失败**，失败证据与根因见 11.4。未部署、未操作 MapTiler、未提交。

### 11.1 本轮实现（已落盘）

- `apps/web/src/lib/api/http-api.ts`：`receivedMonoMs` 改为 **`await response.text()` 完整 body 返回之后** 记录；204 直接返回、不读 body、不产生样本。`/api/health` 与 session 因此共用同一“完整 body”完成边界；猜测式“高 RTT 样本被忽略”注释改为“全部有限 RTT 样本保留（只在 uncertainty 上体现，作诊断，不用于提前揭题）”。
- `apps/web/src/lib/live-order.ts` + `apps/web/src/hooks/use-room-live.ts`：同一代次的读都允许应用（顺序由 `shouldApplyView` 保证不回退），成功分支用 `isLive`；**catch 与 finally 只认严格 `isCurrent`**，旧 401 / 网络错误既不能清空更新成功的视图，也不能改最新读的 loading；`invalidate()`（权威写入）提升代次，作废所有在读 GET。
- 前端单测新增：`src/hooks/use-countdown.test.tsx`（首个 active render 立即读校准快照，旧实现变异可复现失败）、`src/hooks/use-room-live.test.tsx`（重叠读应用 / 不回退 / 写入作废 / 旧失败不覆盖新成功）、`src/lib/live-order.test.ts`（代次与排序）、`src/lib/api/http-api.test.ts`（时间样本必须在完整 body 之后；204 不采样）、`src/components/room/image-panel.test.tsx`（缓存完成 / 快速换源 / 旧事件隔离）。
- E2E：`tests/e2e/session-lock-edit-window.spec.ts` 追加“无人提交时揭题后结束本题可用 → 真实点击 → 结果页 + 服务端 `question_result`”；`tests/e2e/question-reveal.spec.ts` 重写为“精确 session GET：`clone().json()` 成功后取真实时间；按目标 `phase === 'answering'` + `currentQuestion.id` + 顶层 `questionStartedAt` 挑首条 body；MutationObserver 检测真实题图；CDP 延迟与 `Date.now` 偏差断言保留；展示预算 < 1000ms”。

### 11.2 逐命令真实结果

| 命令 | 日志 | 真实 exit | 结果 |
| --- | --- | --- | --- |
| `pnpm typecheck` | `01/02/03-typecheck.log` | 0 | contracts + web + server 全通过 |
| `pnpm test:web` | `04-test-web.log` | 0 | **7 files / 38 tests passed** |
| `pnpm build` | `06-build.log` | 0 | contracts → web → server |
| `pnpm exec playwright test tests/e2e/session-lock-edit-window.spec.ts` | `07-e2e-session-lock.log` | 0 | 1 passed（6.8s，含零提交点击结束） |
| `pnpm exec playwright test tests/e2e/question-reveal.spec.ts` | `08/09/10-*.log` | 1 | 1 failed（见 11.4） |

变异验证（证明单测有真实覆盖，不是空跑）：

- `03` 之前的旧 `useServerEstimate` 实现 → `05-hook-test-old-impl-mutation.log` exit 1（`expected false to be true`）。
- 把 `receivedMonoMs` 改回响应头时刻 → `05-mutation-http-boundary.log` exit 1（`expected 100 to be 800`）。

### 11.3 零提交 UI 解禁（真实浏览器）

`session-lock-edit-window.spec.ts` 全程无玩家加入、无任何提交：开赛准备期后“结束本题”按钮在超时内变为 enabled，真实点击 + 确认后进入“本题已结算”，并通过 `GET /api/rooms/:code/session` 断言服务端 `phase === 'question_result'`、`currentIndex === 0`。证明准备期缓存的 `canEndQuestion=false` 会在揭题后安全恢复（刷新 + 本地按绝对时刻解禁），且服务端仍是最终裁决者。

### 11.4 question-reveal 失败：证据与根因（未放宽阈值）

最新一次（`10-e2e-question-reveal-candidates.log`）每端证据：

| 端 | 首个当前题完整 body | 揭题时刻 | 首次可见 | 展示延迟（相对 `max(body, 揭题)`） | body 的 RTT 中点误差 |
| --- | --- | --- | --- | --- | --- |
| 主持大屏 | 早于揭题 | — | +29ms | 29ms | ~0 |
| 快网玩家（CDP 300ms，`Date.now` 慢 20s） | 早于揭题 | — | +208ms | 208ms | ~-151ms |
| 晚加入玩家 | 早于揭题 | — | +74ms | 74ms | ~0 |
| 慢网玩家（CDP 3s，`Date.now` 快 45s） | 早于揭题 331ms | — | +1575ms | **1575ms** | ~-6ms |

同一份日志里的诊断（只读）：

- `SLOW_CANDIDATES`：慢网页面同时存在 **`rttMs ≈ 3013`（两条 waiting 视图）与 `rttMs ≈ 5875 / 6007`（answering 视图）** 的样本。
- `SLOW_LONG_TASKS`：揭题窗口 4 秒内最长主线程任务仅 **99ms**；页面内 100ms 定时器实测间隔稳定在 94–106ms（无节流）。
- 首个 answering body 自身的中点估计误差约 −6ms，说明该响应可用的时间信息是正确的。

**根因**：`ServerClock` 按最小 RTT 选样本；CDP 的 3 秒延迟对不同请求表现为「单向 3s」与「往返各 3s」两种形态，于是存在 `rtt≈3013ms` 的样本。中点假设下这类样本把服务端时间估早 `rtt_asymmetry ≈ 1.5s`，估计值因此比真实时间落后约 1.5 秒，揭题在真实时间上恰好晚 1.5 秒。这与 ADR 已写明的“单次往返无法消除不对称误差、可能有 `rtt/2` 量级偏差、不承诺绝对同步”一致，**不是重复等待 5 秒，也不是 `LiveRequestGate` 饥饿或渲染阻塞**（本轮已修正二者：完整 body 到手即应用、`receivedMonoMs` 取完整 body 之后）。

> 状态更新（2026-11-16，见第 13 节）：`rtt/2` 边界的处理属 PM 此前裁决（见第 12 节：接受该边界、不放宽正常网络严格预算、不写成严格同时）；用户本轮只要求**停止额外网络测试并直接部署**，即按现状上线。以下原文保持历史原样。

待 PM 裁决的方向（本轮未擅自改产品规则或放宽 <1s 预算）：是否接受“3s 单向链路 + 中点估计”下 `rtt/2` 固有滞后，或改为对样本做上下界交叉校验（例如只用同形态样本、或对 min-RTT 样本的 `serverNow` 做保守下界），以及在真实手机（非 CDP）链路上的实际分布。

### 11.5 未覆盖

- 本轮未执行 `schemas`、`test:server` 全量与其余 5 个 E2E（PM 指令：失败即交回评估）。
- 未部署、未更新运行中的 3000 服务、未操作 MapTiler、未提交 / push。

## 12. 2026-11-16 揭题 E2E 场景拆分（PM 裁决后，仅落盘 / 待验证）

- 口径：本节是独立追加记录，不回写第 1–11 节历史结论（含 11.4 的 run03 失败证据与 run04 失败日志，均保持原样未改）。
- PM 裁决：产品继续使用“RTT 中点 + 主动 `/api/health`”，**不加入 uncertainty 提前揭题**；全慢非对称链路的约 1502ms 迟展示属于所测 `rtt/2` 误差边界，**不得混成严格 `<1000ms` 通过**；正常网络断言不放宽。
- 状态：**待验证（未运行）**。本轮按指令只落盘源码 / 文档补丁，未执行任何构建、测试或重试，因此没有任何新的通过证据。

### 12.1 实现（已落盘）

- `tests/e2e/question-reveal.spec.ts` 拆成两个独立命名 test，复用同一流程函数 `runRevealScenario()`：
  - **场景一「分 URL 网络规则」**：慢网玩家用 CDP `Network.emulateNetworkConditionsByRule`，`<origin>/api/health` 低延迟 / 不限速，`urlPattern: ''` 全局兜底规则把其余请求（session / SSE / 静态资源）设为 3 秒；四端全部执行严格 `< 1000ms` 展示预算。
  - **场景二「全慢链路」**：慢网玩家用 `Network.emulateNetworkConditions` 统一 3 秒（含 `/api/health`，即 run04 的 1502ms 场景）；主持 / 快网 / 晚加入仍严格 `< 1000ms`，慢端改为断言迟展示 `<=` 首次可见瞬间所选样本 `rtt/2` + 500ms 渲染预算，且 `< 5000ms`，明确不宣称严格同步。
- 两个场景均保留：`clone().json()` 完成后取时刻、首个（非最新）本题 answering + 本题 id + 顶层 `questionStartedAt` 的完整 body 基准；准备期隐藏、揭题前 409 `question_not_started`、准备期刷新 / 晚加入不重等、不得早于服务端揭题时刻、内部备注不外泄、不直连 MapTiler 3650、无未处理异常的断言；`Date.now()` 快钟 +45s / 慢钟 -20s 偏差与 `/api/health` 采样行为。
- 规则生效自证（防止 CDP 规则不生效时静默变“全快链路”偷着通过，也不允许 skip / mock）：分 URL 场景要求慢端 `/api/health` 最小 RTT ≤ 500ms、非 health `/api/` 最小 RTT ≥ 1000ms；全慢场景要求 `/api/health` 最小 RTT ≥ 1000ms。
- 清理临时诊断副作用：移除 `longtask` 观察器与 `SLOW_LONG_TASKS` / `SLOW_VISIBLE` 输出；保留 `PAGE_EVIDENCE` / `SLOW_CANDIDATES` / `SLOW_RTT_HALF_BOUND` / `REVEAL_EVIDENCE`，附件保留 `reveal-notes` 与新增 `reveal-clock-diagnostic`（首次可见时点的 `revealClock` 重建 + 纯时钟样本，不含 Key / 昵称 / 业务 body）。
- 未改产品代码（`apps/web` / `apps/server` / `packages/contracts` 本轮零改动），不放宽正常网络严格预算。

### 12.2 待验证项

| 项 | 状态 | 说明 |
| --- | --- | --- |
> 状态更新（2026-11-16，见第 13 节）：用户已停止额外验收门槛并授权直接部署；本表两个新场景**仍未运行**，状态保持「未运行 / 待验证」，不得写成通过。

| 场景一：分 URL 规则下四端严格 `<1000ms` | 未运行 | 需真实 Chromium 支持 `Network.emulateNetworkConditionsByRule`（`playwright-core@1.65.1` 类型定义中存在）；不支持时应报告而不是 skip / mock |
| 场景二：全慢链路慢端 `rtt/2` + 渲染预算上界 | 未运行 | 需确认实际迟展示落在上界内，且未重新等满准备期 |
| 原有安全 / 刷新 / 未提前 / 内容断言（两个场景） | 未运行 | 与时间断言独立，未删减 |
| 前端 38 个单测（API 时钟与 gate 修复后） | 已通过（历史记录，见第 11 节） | 本轮未重跑 |

### 12.3 未覆盖

- 本轮未运行 `typecheck` / `build` / `test:web` / `test:server` / Playwright，也未部署或操作 MapTiler；结果与证据需由 PM 统一安排的执行窗口补记后再更新本节状态。（2026-11-16 后续：用户停止额外验收并授权直接部署，实际部署见第 13 节；本节两个场景仍未运行。）
- run04 失败日志 `terralens-delivery-20261116-run04-diag/` 保持原样，未修改、未覆盖。

## 13. 2026-11-16 用户停止额外验收并授权直接部署（实际部署已完成）

- 口径：独立追加记录，不回写第 1–12 节历史结论；第 11.4 的 run03 失败证据、run04 失败日志与第 12 节待验证项**全部保持原样**。
- 决策：用户本轮原话要求是**停止额外网络测试并直接部署**，授权按现状上线。据此，第 12 节「场景一 / 场景二」两个新揭题场景**仍未运行**，不得写成通过；`rtt/2` 边界的处理沿用 PM 此前裁决（见第 12 节，非用户本轮裁决）：正常可校时网络下以 `/api/health` 中点估计揭题为准，极端非对称慢链路的 `rtt/2` 量级误差属于已知边界，**不承诺全部设备严格同时揭题**。
- 状态：**已部署上线（证据见下）**；但**不等于本轮跑过完整验收**。此前窗口真实执行过的后端 72 项、前端 38 项单测与 5 个 E2E spec 结果**原样保留**，本轮未重跑、也未推翻。

### 13.1 本轮实际执行（含真实退出码）

| 步骤 | 结果 | 证据 |
| --- | --- | --- |
| `git diff --check` | exit 0（无空白错误） | 终端 |
| `pnpm build` | **exit 0**（contracts → web → server） | `data/deploy-logs/build-20261116-164437.log` |
| DB 一致性备份（better-sqlite3 `backup` API，非 `cp`） | 成功 | `data/backups/20261116-164518/terralens.sqlite`（155,648 B） |
| 备份校验 `quick_check` / `integrity_check` / `foreign_key_check` | ok / ok / 0 行 | `data/backups/20261116-164518/verify.log` |
| 备份业务表计数 | rooms 5、questions 5、game_sessions 2、submissions 4、image_assets 3、players 3 … 与主库一致 | 同上 |
| release 复制与哈希核对 | `index.html` 引用 `/assets/index-C1d2TVl-.js`、`/assets/index-CS7aDXVY.css`，与 `apps/web/dist` sha256 全部一致 | `data/deploy-logs/deploy-20261116-164518.log` |
| 旧服务（PID 79283）精确 SIGINT | 2 秒内正常退出，DB / uploads 未删 | 终端 |
| 新服务启动 | PID **30676**，`NODE_ENV=production`、`HOST=0.0.0.0`、`PORT=3000`、DB `data/terralens.sqlite`、uploads `data/uploads`、`MAPS_DIR=apps/web/public/maps`、`MAPTILER_ORIGIN=http://127.0.0.1:3650`、`COOKIE_SECURE=false`，仅 `WEB_DIST_DIR` 换为 release | `data/deploy-logs/server-20261116-164518.log` |
| 迁移 0002 / 0003 | 启动时自动应用（`__drizzle_migrations` 2 → 4；`rooms_management_key_hash_unique` 已建；`settings_json.questionCount` 已移除；业务表计数不变） | 直接查询生产库 |
| 部署后健康检查 | `/api/health` 200、`/` 200 且引用新哈希资源、两个资源 200、`/map-tiles/0/0/0` 200 `application/x-protobuf` 64821B、`/admin` 404、`http://<TAILSCALE_IP>:3000/` 与 `/api/health` 均 200 | 终端，详见部署记录 |
| MapTiler | **未启动、未重启**，只读访问 127.0.0.1:3650 | — |

### 13.2 明确的未运行边界

- 未运行 `typecheck`、`test:web`、`test:server`、`pnpm test:e2e`、`pnpm schemas`（用户指令：不跑任何测试）。
- 第 12 节两个揭题 E2E 场景**仍未运行**，其「待验证」状态不变。
- 未做实体手机扫码、现场投影仪与跨设备肉眼校准。
- 揭题同步口径（PM 此前裁决，见第 12 节）：正常可校时网络下按 RTT 中点估计；极端非对称慢链路存在 `rtt/2` 量级误差（run04 的约 1502ms 迟展示即此类），**不保证全部设备严格同时揭题**，本节不把该场景写成通过。
- 部署当时**未** `git commit` / `push`；未在生产创建房间或写入测试数据。部署完成后按用户要求补做了 3 个**本地**提交（未 push），见 13.3。

### 13.3 部署后本地提交（未 push）

- 用户要求在部署完成后把本轮改动分批**本地**提交，不 push、不重跑测试、不重新构建。
- 分 3 批：① 后端与契约（`apps/server`、`packages/contracts`，含 Key 恢复、题数派生、统一揭题、迁移与服务端测试）；② 前端（`apps/web`、`pnpm-lock.yaml`，含文案、结果图片布局、校时同步、DOM 与时钟测试及依赖）；③ 浏览器回归 / 文档（`tests/e2e`、`docs`、`AGENTS.md`、`README.md`）。
- 提交前核对 `git status` / `git diff --stat` 均属本轮授权迭代；暂存清单不含凭据、`.env`、运行数据库 / WAL、`uploads`、`data/`、`releases/`、构建产物、`test-results` / trace / 截图或大型地图数据；未使用 `git add -f`。
- 具体 hash 以 `git log --oneline -3` 为准；本批提交**未 push**。

## 14. 本轮地点简介 Markdown 收口

- 范围：`description` 统一为“可选地点简介，支持 Markdown，仅答案阶段展示”；准备/答题阶段玩家视图为空，结果/历史含简介，`notes` 始终不泄露；前端安全 Markdown 增加 h1–h6 与 `defaultUrlTransform` + 协议白名单。
- 规则：地点名称必填；地点简介可选。作答 / 准备阶段的服务器输出与玩家视图均为空简介，只有结果 / 历史阶段与地点名称一起渲染 Markdown。

### 14.1 本轮实际执行（含真实退出码）

| 步骤 | 结果 | 证据 |
| --- | --- | --- |
| `pnpm build:contracts` | **exit 0** | `<LOCAL_TEMP_PATH>` |
| `pnpm schemas` | **exit 0**（JSON Schema 重新生成） | `20261116-171242-pnpm-schemas.log` |
| `pnpm typecheck` | **exit 0**（contracts + web + server） | `20261116-171242-pnpm-typecheck.log` |
| `pnpm test:server` | **exit 0**；Test Files 15 passed (15)，Tests 72 passed (72) | `test-server.log`、`test-server.exit` |
| `pnpm test:web` | **exit 0**；Test Files 8 passed (8)，Tests 42 passed (42)（含新增 `location-intro.test.tsx`） | `test-web.log`、`test-web.exit` |
| `pnpm build` | **exit 0**（contracts → web → server） | `build.log`、`build.exit` |
| `git diff --check` | **exit 0**（无空白错误） | `git-diff-check.log`、`git-diff-check.exit` |

- 旧 `integration-contract` 中“公开阶段返回简介”的断言已按新规则改为公开阶段简介为空、结果 / 历史阶段返回简介，随后后端 suite 才达到 15 files / 72 tests 全通过。
- 覆盖点：简介在作答 / 准备阶段服务器输出为空；结果 / 历史与名称一起渲染 Markdown；简介可选而地点名称必填；`notes` 不泄露。

### 14.2 明确的未运行边界

- 未运行 `pnpm test:e2e`（`core-game`、`player-result-layout`、`question-reveal` 未在本轮窗口重跑）；E2E 结果不得视为已通过。
- 未做实体手机扫码、现场投影仪与跨设备肉眼校准。
- 第 1–13 节历史结论（含第 13 节部署记录与第 12 节待验证项）保持原样，不回写。

### 14.3 本迭代生产部署记录（2026-11-16 17:17）

| 项目 | 实际值 |
| --- | --- |
| 代码提交 | `33130d1` feat: 将地点简介改为答案阶段展示并支持Markdown（本地，未 push） |
| 旧服务 | PID 30676（`node apps/server/dist/index.js`，cwd 仓库根）已按只读核实后精确 SIGINT，约 1s 内正常退出 |
| 新服务 | PID **38567**，`NODE_ENV=production`、`HOST=0.0.0.0`、`PORT=3000`、`COOKIE_SECURE=false`、`DATABASE_PATH=<PROJECT_ROOT>/data/terralens.sqlite`、`STORAGE_DIR=<PROJECT_ROOT>/data/uploads`、`MAPS_DIR=<PROJECT_ROOT>/apps/web/public/maps`、`MAPTILER_ORIGIN=http://127.0.0.1:3650`，仅 `WEB_DIST_DIR` 换为新 release；PPID=1，已脱离 shell |
| DB 一致性备份 | `data/backups/20261116-171726/terralens.sqlite`（better-sqlite3 `backup` API，非 `cp` 主文件 / WAL） |
| 备份校验 | `quick_check` ok、`integrity_check` ok、`foreign_key_check` 0 行；业务计数 rooms 6、questions 6、game_sessions 3、submissions 4、image_assets 4、players 4、admin_sessions 8、`__drizzle_migrations` 4，与主库一致（`verify.log`） |
| 新 Web release | `data/releases/20261116-171726/web`（复制自 `apps/web/dist`，8 个文件 diff 与 sha256 逐文件一致；入口 `/assets/index-btR1hR3Z.js`、`/assets/index-DVnfN_Uz.css`） |
| 迁移 | 本迭代未新增迁移；启动后 `__drizzle_migrations` 仍为 4 |
| 日志 | `data/deploy-logs/server-20261116-171726.log`（ignored） |
| 基本访问 | `/api/health` 200 `{"status":"ok"}`、`/` 200、新 JS 200、新 CSS 200、`/map-tiles/0/0/0` 200 `application/x-protobuf` 64821B、`/admin` 404、`http://<TAILSCALE_IP>:3000/` 200、`http://<TAILSCALE_IP>:3000/api/health` 200 |
| 数据写入 | 部署前后业务表计数不变；未在生产创建房间或写入测试数据 |
| MapTiler | 未启动、未重启，仅只读访问 `127.0.0.1:3650` |

- 本次部署**未运行完整 E2E**，也未重跑功能测试；上线验证仅限上述只读健康 / 静态资源 / 瓦片 / 局域网与 Tailscale 访问检查。
- 首次启动后父 shell（PID 38565）已是 PPID=1 的独立 shell；为确保彻底脱离 shell，对其发 SIGTERM，Node（nohup，忽略 SIGHUP）由 PID 1 接管并继续监听，随后复验全部访问项仍通过。
- 部署记录提交为本地 docs 提交，未 push。

## 15. 地点简介文本级格式补丁（2026-11-16）

- 范围：仅收敛已落盘的 `apps/web/src/components/room/location-intro-format.ts` 局部 remark AST 插件与对应 web 单测；不新增格式、不改契约、不改服务端、不重写 micromark。
- 语义（只此三项）：`_文字_` 与 `*文字*` → `em`（下划线允许中文/标点紧邻，ASCII 字母数字紧邻的 `snake_case` 保留字面量）；`==文字==` → `mark`；正文单个换行 → `br`。
- 安全边界不变：`skipHtml` 保留 raw HTML 不渲染，链接继续走 `defaultUrlTransform` + 本项目协议白名单，不使用 `innerHTML` / `dangerouslySetInnerHTML`；`inlineCode` / `code` 与 URL 字段不进入文本扫描。

### 15.1 本轮实际执行（含真实退出码）

| 步骤 | 结果 | 证据 |
| --- | --- | --- |
| `pnpm exec vitest run src/components/room/location-intro.test.tsx`（apps/web） | **exit 0**；Test Files 1 passed (1)，Tests 11 passed (11) | `<LOCAL_TEMP_PATH>`（首次运行 `vitest-run1.log` 为 exit 1，测试断言口径修正后复跑通过） |
| `pnpm typecheck` | **exit 0**（contracts + web + server） | `typecheck-after.log`（修复前 `typecheck-before.log` 为 exit 1，3 处 `openCell.char` 可能为 null 的 TS 报错） |
| `pnpm build` | **exit 0**（contracts → web → server） | `build.log` |
| `git diff --check` | **exit 0**（无空白错误） | `diff-check.log` |

- 新增覆盖点：独立 `_斜体_` 与 `*斜体*` 为 `em`；中文紧邻“这里是_斜体_说明”；`==高亮==` 为 `mark`；正文单换行为 `br`；中文三项组合；`snake_case_value`、行内代码与代码块中的 `_` / `==` 保持字面量；链接 href 与裸 URL 中的 `_` / `==` 不被改写；原 raw HTML 与危险 URL 断言保持通过。
- 修复内容仅为 `splitAround` 的位置类型收敛（`char: number | null` → 先判空再参与切片运算，`char === 0` 边界不再被真值判断吞掉）。`BARE_URL_PATTERN` 经字节核对为单层转义（`:\/\/`），未做改动。

### 15.2 明确的未运行边界与已知限制

- 未运行 `pnpm test:server`、后端 suite、`pnpm test:e2e` 或任何网络测试；本轮不产生后端 / E2E 结论。
- 上述格式验证阶段尚未提交部署；最终部署状态见 15.3。MapTiler 未改动。
- 已知限制（不属于本补丁范围）：裸 URL 中形如 `/…/_a_` 的下划线短语会被 micromark 在插件之前解析为 `em`，插件自身不会在 URL 区间内新建标记；`_a_` 两侧为字母数字（如 `snake_case_value`）时保持字面量。

### 15.3 最终部署状态

用户授权执行本次生产部署；部署后仅做只读访问验证，未运行新的后端 / 前端 / E2E 测试。

| 项目 | 状态 |
| --- | --- |
| 代码 commit | `39fa4b0` |
| 生产 Node PID | `60056`（稳定运行，非临时 PID 59087；此前 pi1308 已停止） |
| release 目录 | `data/releases/20261116-192251/web` |
| 数据库备份 | `data/backups/20261116-192251/terralens.sqlite`（已备份；未在已生成日志中证实校验结果，故不记校验通过） |
| 数据库迁移 | 无新迁移（启动自动执行既有 drizzle 迁移） |
| 保留数据 | 原 DB、uploads、配置均保留 |
| `/api/health`、`/` | 200 |
| 新静态资源 | `/assets/index-DS0EKK5J.js`、`/assets/index-CNbwGYaI.css` 均 200 |
| Tailscale 访问 | `http://<TAILSCALE_IP>:3000/` 与 `/api/health` 均 200 |
| 同源瓦片 | `GET /map-tiles/0/0/0` → 200，`application/x-protobuf`，64821 bytes |
| `/admin` | 404（预期） |
| MapTiler | 未启动、未重启、未改动 |
| 未运行 | 新后端 suite、`pnpm test:e2e` 及任何新增测试 |

## 16. 2026-11-16 管理 Key 原值查看 + 首页 chips 删除：PM 窄审查修复与最终验证

- 口径：本节为独立追加记录，不回写第 1–15 节历史结论（含历史部署记录）；本记录随 feature commit 提交，未 push。
- 状态：**部分通过（本轮自动化验证全部通过；E2E 未运行）**，部署与生产只读核验结果见 16.4。

### 16.1 本轮修复与要求确认

- PM 指出的弹窗异步竞态已修复：`apps/web/src/components/room/management-key-dialog.tsx` 增加当前 open / code / 加载代次与验证请求代次，关闭、换房、重试或卸载都会失效在途结果；`verifyKey` / `loadKey` 的 await 之后及 `catch` / `finally` 只接受当前代次，旧房间的延迟回包不会写回旧 Key 或覆盖新房间标签。复制成功反馈的 timer 在关闭、换房、重试、卸载和再次复制时清理。
- 新增 `management-key-dialog.test.tsx`：验证挂起时切换房间，旧验证回包不得污染当前房间；定向把 submit 代际判断移除后该测试失败（`loadsForOldRoom` 期望 1 实得 2，exit 1），恢复后 4/4 通过。
- 其余最终要求已落盘并核查：
  - 创建 / 复制房间写入 `management_key` 原值、`management_key_hash = ''`。
  - 旧摘要房间的两条登录路径（全局 `POST /api/admin/session` 与按房间 `POST /api/rooms/:joinCode/admin/session`）在原 Key 验证成功后补录原值并清空 legacy 摘要；错误 Key 401 且字段不变。
  - `GET /api/rooms/:joinCode/admin/key` 仅本房间管理会话可读、`Cache-Control: no-store`；匿名 / 玩家 401、其他房间管理会话 403、旧房间未补录时返回 `managementKey: null`。
  - 新房间原值唯一；旧摘要唯一索引改为 `WHERE management_key_hash <> ''` 的部分索引；玩家 / 管理会话 token 仍只保存 SHA-256 摘要，未改动。
  - 管理页“房主”按钮可打开 Key 弹窗，支持展示 / 显隐 / 复制 / 旧房间补录；首页四个 FeatureChip 及失效 import / helper 已删除，创建 / 复制文案不再声称 Key 只显示一次。
  - 产品、数据模型、技术设计、API、ADR 与 JSON Schema 已同步用户“原值保存、旧摘要一次性兼容”的决定；本轮清理了验收表中残留的“一次性 Key”表述，并修正身份 ADR 中仅适用于旧实现的 SHA-256 说明。
- 迁移证据：`migration-management-key.test.ts` 使用 0000–0003 构造真实旧 schema，插入 rooms / players / player_sessions / admin_sessions / image_assets / questions / game_sessions / submissions / idempotency_keys 关联行后执行 0004；逐表计数不变、`PRAGMA foreign_key_check` 为空、旧行原值仍为 `NULL` 且摘要保留、两个新房间可并存空摘要。不是空库迁移。

### 16.2 本轮命令真实结果

日志目录：`<LOCAL_TEMP_PATH>`。

| 命令 | 真实 exit | 结果 |
| --- | --- | --- |
| `pnpm build:contracts` | 0 | contracts 构建通过（`01-build-contracts.log`） |
| `pnpm schemas` | 0 | 生成 55 个 JSON Schema，含新增 `AdminManagementKeyResponse.json`（`02-schemas.log`） |
| `pnpm typecheck` | 0 | contracts + web + server（含测试 tsconfig）通过（`13-typecheck-final.log`） |
| `pnpm test:server` | 0 | **16 files / 77 tests passed**，含迁移与 legacy null 断言（`08-test-server-final.log`） |
| `pnpm test:web` | 0 | **10 files / 54 tests passed**，含 Key 弹窗 4 项与首页 chips 删除（`12-test-web-final.log`） |
| `pnpm db:check` | 0 | `Everything's fine`（`06-db-check.log`） |
| `pnpm build` | 0 | contracts → web → server 生产构建通过（`14-build-final.log`） |
| `git diff --check` | 0 | 无空白错误（提交前终端结果） |
| 定向竞态变异 | 1（预期失败） | 去掉 submit 代际判断后新测试失败（`09a-race-mutation.log`） |
| 恢复后定向 web 测试 | 0 | 4/4 passed（`10-dialog-final.log`） |

### 16.3 未运行边界

- 本轮**未运行** `pnpm test:e2e` / 任何 Playwright 浏览器流程；弹窗关闭 / 换房、旧房间补录、复制与显隐的浏览器真实交互未在本轮回归，只有 jsdom 单测与后端集成测试。
- 上述验证阶段未部署，最终状态见 16.4。
- MapTiler / 部署基础设施未启动、未重启、未改动；未 push，未创建生产房间或测试数据。
- 实体手机扫码、现场投影仪与跨设备肉眼校准仍未覆盖，不因本轮自动化通过而改变。

### 16.4 最终部署状态（2026-11-16 20:01 部署，20:06–20:07 只读核验）

- 部署对象：feature commit `ec674e2046465bfdb21160fdde270073cf8c6eb2`（已提交，未 push；HEAD 即该 commit，无其他新提交）。
- 生产进程：PID `69727`（`<PROJECT_ROOT>/apps/server/dist/index.js`），监听 `*:3000`；上一轮部署 pi25601 已精确结束，本轮未再次重启。
- 发布目录：`data/releases/20261116-200132/{web,maps}`；发布前备份 `data/backups/20261116-200202/terralens.sqlite`（通过 SQLite backup API，脚本 `<LOCAL_TEMP_PATH>`）。
- 部署后只读核验（全部为 HTTP GET / 只读 SQLite 查询，无写入、无 test 房间数据、日志不含 Key）：

| 项目 | 实测结果 |
| --- | --- |
| `GET /api/health` | 200，`{"status":"ok","serverNow":"2026-11-16T12:06:19.181Z","version":"0.1.0"}` |
| `GET /` | 200 `text/html` 972 B；与 `release/web/index.html` 逐字节相同（sha256 前缀 `67bed597cd66c8c8`） |
| `GET /assets/index-3xNaq4AC.js` | 200 `application/javascript` 778138 B |
| `GET /assets/index-CAA3ie_y.css` | 200 `text/css` 130899 B |
| `GET /admin` | 404（按设计不暴露） |
| `GET /maps/maptiler-light-zh.json` | 200 `application/json` |
| 同源瓦片 `/map-tiles/0/0/0`、`/6/52/24`、`/4/13/6` | 200 `application/x-protobuf`，64821 / 129231 / 216020 B（真实矢量瓦片字节） |
| Tailscale 访问 `http://<TAILSCALE_IP>:3000` 的 `/api/health`、`/`、`/map-tiles/6/52/24` | 200 / 200 / 200 `application/x-protobuf` |

- 数据保留核验（`sqlite3 -readonly`，备份库与主库对比）：rooms 8、players 5、player_sessions 5、admin_sessions 10、image_assets 5、questions 8、game_sessions 6、submissions 5、idempotency_keys 13，**两库逐表计数完全一致**；`PRAGMA foreign_key_check` 两库均为空；迁移数备份 4 → 主库 5，新增为 0004（`15a30853cffc854c…`，管理 Key 原值列），即部署时应用且未丢失业务数据；主库 8 个既有房间 `management_key` 仍为 NULL（legacy 摘要保留），符合旧房间一次性兼容设计。
- 地图：`ec674e2` 固定提交中的 maps 已导出到 `release/maps`，且 `release/web/maps` 与之完全相同（`diff -rq` 无差异）；两份样式文件内容等于 HEAD 提交版本（sha256 前缀 dark `e42239d6`、light `1698e741`）。工作区当前未提交的市界相关地图改动**未发布**。
- 未运行：本轮未运行 `pnpm test:e2e` / Playwright 浏览器流程，未对生产功能做任何写入型测试；MapTiler 未启动、未重启、未变动；未 push。因此 16.3 的浏览器交互未覆盖结论不变，本节只证明部署与只读可达性。

## 17. 2026-11-16 玩家图片预览浮层与地图页面内全屏

- 口径：本节为独立追加记录，不回写第 1–16 节历史结论（含部署记录）。日志目录 `<LOCAL_TEMP_PATH>`，每条命令独立原始日志与真实 exit。
- 状态：**部分通过**。前端单测、`typecheck`、`build` 实际通过；**未运行**浏览器 E2E（按冻结指令未改未跑 `tests/e2e`），**未做**真实手机 / 浏览器视觉与手势验收，未部署、未操作 MapTiler、未提交。
- ADR：`docs/adr/2026-11-16-image-preview-and-map-fullscreen.md`。

### 17.1 实现范围（已落盘）

- 新增 `apps/web/src/components/room/image-lightbox.tsx`：复用既有 Radix Dialog 的视口级图片浮层，支持放大 / 缩小 / 重置 / 关闭按钮（中文 `aria-label`）、键盘 `+` / `-` / `0` / 方向键、Escape 关闭、单指拖动平移、双指 Pointer Events 捏合缩放；按 `object-contain` 实际渲染尺寸 clamp 平移；`open` / `src` 变化重置缩放，关闭时卸载内容。不新增依赖、不新增图片请求。
- 修改 `apps/web/src/components/room/player-question-view.tsx`：仅在 `!preparing` 分支渲染“查看大图”触发按钮；浮层 `open = previewOpen && !preparing`；`question.id` 变化与进入准备期都关闭浮层。计时、提交、选点逻辑未改。
- 新增 `apps/web/src/components/map/use-map-fullscreen.ts`：页面内全屏（**不调用** 原生 Fullscreen API），进入时加 `.map-fullscreen`、锁页面滚动（`html`/`body` overflow + iOS `position: fixed; top: -scrollY`）、临时解除祖先 `transform` / `filter` / `perspective` / `contain` / `overflow`，`window` 捕获阶段处理 Escape（只退出全屏，不关闭外层弹窗），进入（立即 + 0/120/320ms）与退出后通知 `map.resize()`，`resize` / `orientationchange` / `visualViewport.resize` 50ms 合并触发；退出时逐条还原样式与滚动位置。
- 修改 `apps/web/src/components/map/location-picker.tsx`：根容器挂 `rootRef` 与全屏类；`<Map ref>` 用于 `resize()`；移除 mapcn 原生 `showFullscreen` 用法，改为地图容器内、`Map` 之外的自有全屏按钮（`aria-pressed` + 状态化中文标签，`click` / `pointerdown` 均 `stopPropagation`），不覆盖 `components/ui/map.tsx`。
- 修改 `apps/web/src/index.css`：新增 `.map-fullscreen`（`fixed inset-0`、`100vw × 100dvh`、`z-index: 90`、`env(safe-area-inset-*)` 内边距、无圆角边框）与 `body.map-fullscreen-active`。
- 文档：新增 ADR；`docs/product-requirements.md` 玩家视角补充预览 / 全屏行为；`docs/technical-design.md` 文末追加实现说明；`AGENTS.md` 更新 `pnpm test:web` 覆盖说明。未改 `docs/api.md`、`packages/contracts`、`apps/server`。

### 17.2 逐命令真实结果

| 命令 | 日志 | 真实 exit | 结果 |
| --- | --- | --- | --- |
| `pnpm test:web` | `test-web-final.log` | 0 | **12 files / 65 tests passed**（新增 2 files / 11 tests） |
| `pnpm typecheck` | `typecheck-final.log` | 0 | contracts + web + server 全通过 |
| `pnpm build` | `build-final.log` | 0 | contracts → web → server |
| `git diff --check` | 终端 | 0 | 无空白错误 |
| 定向变异（2 处） | `mutation.log` / `mutation.exit` | 1（预期失败） | 见 17.3 |
| 恢复后定向单测 | 终端 | 0 | 2 files / 11 tests passed |

### 17.3 新增测试断言（真实结果，不是计划）

- `apps/web/src/components/room/image-lightbox.test.tsx`（jsdom，6 项，全部真实断言 DOM）：
  1. 打开后图片 `src` / `alt`、标题与 100% 缩放、`transform` 归零，1 倍时“缩小”“重置”按钮 `disabled`；
  2. 放大到 160% → 256%，缩小回 160%，重置回 100% 且“重置”重新 `disabled`；
  3. 键盘 `+`（160%）、`-`（100%）、`=` + `ArrowRight` 平移 `-48px`、`0` 归零，`Escape` 关闭并卸载浮层；
  4. “关闭图片预览”按钮关闭后浮层与图片节点都不在 DOM 中；
  5. 换图（`src` 变化）后显示新图片且缩放重置回 100%（不残留上一题放大）；
  6. 双指捏合（Pointer Events）到 200%、单指拖动平移叠加到 `200px, 50px`、越界被 clamp 到 `400px, 300px`（按 800×600 舞台与 2 倍计算的上限）、重置回中。
- `apps/web/src/components/map/use-map-fullscreen.test.tsx`（jsdom，5 项）：
  1. 进入全屏后容器带 `map-fullscreen` 类、`body` 固定定位与 `overflow: hidden`、`html` `overflow: hidden`、`body.map-fullscreen-active`、祖先 `transform` → `none` 与 `overflow` → `visible`、`onResize` 被调用；
  2. `Escape` 退出后所有内联样式、类与祖先样式还原，且退出后再次通知 `onResize`；
  3. `Escape` 在捕获阶段被吞掉：`document` 上的外层监听未收到（等价于不会关闭外层 Radix 弹窗）；
  4. `window` `resize` 事件后 80ms 内再次通知 `onResize`；
  5. 进入 / 退出后地图容器与画布是同一 DOM 节点（证明不卸载地图，选点与缩放得以保留）。
- 变异验证（证明测试有真实覆盖，不是空跑）：
  - 去掉图片浮层 `useEffect` 依赖中的 `src` → `换图后重置缩放` 失败（`mutation.log` exit 1）。
  - 让 `normalizeAncestors` 直接返回空数组 → `进入全屏：…解除祖先裁切…` 失败。
  - 恢复源码后两文件 11 项全部通过。

### 17.4 明确的未覆盖 / 现场复核项

- **未运行** `pnpm test:e2e` / 任何 Playwright 浏览器流程；按指令未修改、未执行 `tests/e2e`。因此真实浏览器中的图片浮层点击、双指手势、地图全屏视觉均未回归。
- **未做实体手机验证**：iOS Safari / Android Chrome 上的双指缩放、刘海与 Home 指示条安全区域、地址栏收放导致的 `100dvh` 变化、页面内全屏是否被系统手势打断，都属现场复核项。
- 未在真实浏览器确认：编辑弹窗内地图全屏的层级与退出后弹窗布局还原；玩家页固定底栏在全屏下被覆盖；`map.resize()` 后瓦片是否立即重绘。
- 未部署、未重启 3000 端口服务、未启动或重启 MapTiler、未提交 / push。上文第 1–16 节结论（含历史部署与 E2E 状态）保持原样。

## 18. 2026-11-16 PM 复核修复与正式站点部署（图片浮层 / 地图全屏）

- 口径：独立追加，不回写第 1–17 节历史结论。第 17 节「未部署、只处理 `transform`」的表述以本节为准：三项细节已修复并已部署到本机正式站点。
- 状态：**部分通过**。定向单测、`pnpm test:web`、`typecheck`、`build`、`git diff --check` 与部署后只读 HTTP 检查实际通过；**未运行**浏览器 E2E（`tests/e2e` 冻结未改未跑）、**未做**实体手机与视觉验收、**未做**业务写入验收。
- 部署记录：`docs/deployment-2026-11-16-image-preview-fullscreen.md`；日志目录 `<LOCAL_TEMP_PATH>`。

### 18.1 修复内容（真实落盘）

- `apps/web/src/components/map/use-map-fullscreen.ts`：祖先归一化改为声明式中性值表 `ANCESTOR_NEUTRAL_PROPERTIES`，覆盖 `transform` + 独立 `translate` / `rotate` / `scale`（Tailwind 4 的 `-translate-x-1/2` 走独立属性）+ `filter` / `perspective` / `contain` / `will-change` / `overflow`，退出逐条还原；删除旧的未使用属性清单注释。
- `apps/web/src/components/room/image-lightbox.tsx`：`p-0` → `p-0 sm:p-0`（tailwind-merge 移除基础 `p-5` / `sm:p-6`）；工具栏与舞台各自叠加 `env(safe-area-inset-*)`，工具栏 `flex-wrap` + 标题 `basis-40`，≤320px 折两行。
- `apps/web/src/components/map/location-picker.tsx`：全屏按钮、提示、坐标三处绝对定位叠层改为 `calc(env(safe-area-inset-*) + …)` 真实偏移，不再依赖父容器 padding。
- 文档：ADR `2026-11-16-image-preview-and-map-fullscreen.md` 修正绝对化描述（移动端原生全屏支持各异、原实现缺探测与拒绝处理、页面内全屏需处理祖先包含块；“不新增任何请求”→“复用已授权 URL、不新增接口”）；`docs/technical-design.md` 同步。

### 18.2 逐命令真实结果

| 命令 | 日志 / exit | 真实 exit | 结果 |
| --- | --- | --- | --- |
| 定向 `vitest run src/components/map/use-map-fullscreen.test.tsx` | 终端 | 0 | 5 项通过 |
| 定向 `vitest run src/components/room/image-lightbox.test.tsx` | 终端 | 0 | 7 项通过 |
| `pnpm test:web` | `test-web.log` / `test-web.exit` | 0 | **12 files / 66 tests passed** |
| `pnpm typecheck` | `typecheck.log` / `typecheck.exit` | 0 | contracts + web + server |
| `pnpm build` | `build.log` / `build.exit` | 0 | contracts → web → server |
| `git diff --check` | `diff-check.log` / `diff-check.exit` | 0 | 无空白错误 |
| 变异：删 `["translate","none"]` | `mutation-translate.log` / `mutation-translate.exit` | 1（预期失败） | 全屏测试 1 项失败；恢复后通过 |

新增断言（真实结果）：

- 全屏：带 `transform` + `translate` + `rotate` + `scale` + `overflow: hidden` 的 Tailwind 4 式弹窗祖先，进入后四项均为 `none`、`overflow` 为 `visible`；Escape 退出后还原为 `translate(-50%, -50%)` / `-50% -50%` / `1deg` / `1.02` / `hidden`。
- 浮层：`DialogContent` 含 `p-0` 与 `sm:p-0` 且不含 `p-5` / `sm:p-6`；`h-[100dvh]` / `w-screen`；工具栏 `flex-wrap` + `env(safe-area-inset-top/left/right)`；舞台含 `env(safe-area-inset-bottom/left/right)`。

### 18.3 部署与线上证据

- 部署前 PID 80907 / release `20261116-204459`；`kill -INT` 正常退出、端口释放后按原 node 绝对路径与配置启动，新 PID **83210**，父进程 1，release `data/releases/20261116-205041`。
- 线上新产物：`/assets/index-h_PndJtz.js` 792,710 B sha256 `4ae1125e…b3dd3758`、`/assets/index-CL1f8mwq.css` 134,750 B sha256 `4a901d94…bbdd02b35`，与 `apps/web/dist` 及 release 字节一致。
- 线上 JS 命中新实现 marker：中性值表（含 `translate`）、`env(safe-area-inset-top)_+_0.5rem`、`env(safe-area-inset-bottom)_+_0.625rem`、`sm:p-0`、`图片缩放与平移区域`、`退出地图全屏`、`查看大图`、`map-fullscreen-active`；CSS 命中 `.map-fullscreen`、`env(safe-area-inset-bottom)`、`sm\:p-0`。
- 健康与静态只读检查：`/api/health` 回环 / LAN `<LAN_IP>` / Tailscale `<TAILSCALE_IP>` 均 200；`/` 三地址 200 且引用新 bundle；`/maps/*` 三文件 200 且 sha256 与 release 一致；`/map-tiles` 4/8/12 级真实瓦片 200 `application/x-protobuf`；`/admin` 404。
- 空瓦片语义：`/map-tiles/12/3423/1580` 502 `map_tiles_unavailable`，与 MapTiler 上游对该坐标返回 204（数据范围外）一致，属既有代理行为，非本轮回归。
- 重启后无 error / warn 级日志；状态码分布 200×97、201×1（现场玩家）、403×6（无该房间管理会话的正常拒绝）、404×2（自查 `/admin`）、502×5（上述空瓦片）。

### 18.4 未覆盖与现场复核

- 未跑浏览器 / Playwright 流程；未做实体手机上双指缩放、刘海与 Home 指示条安全区域、地址栏收放、页面内全屏观感核验。
- 未做业务写入验收（未建房、未上传、未提交）；重启期间观察到的真实房间流量未被驱动。
- 未跑 `pnpm test:server`（本轮无 server / contracts 改动）；未操作 MapTiler（仅只读对比）。
- 第 17.4 节列出的真实浏览器 / 实体设备复核项继续有效。

### 18.5 回滚

`WEB_DIST_DIR` / `MAPS_DIR` 指回 `data/releases/20261116-204459/{web,maps}` 后精确重启当前 node（PID 83210）即回到本轮之前状态；DB 与 uploads 本轮未变更。

## 19. 2026-11-16 房间城市搜索开关（离线城市清单 / 玩家视野辅助）

- 口径：独立追加，不回写第 1–18 节历史结论。第 17–18 节属并行的图片预览 / 地图全屏迭代记录（本文件在其后按迭代继续编号）。
- 状态：**部分通过**。后端 / 前端单测、`typecheck`、`schemas`、`build`、`git diff --check` 与部署后只读 HTTP 检查实际通过；**未运行**浏览器 E2E（`tests/e2e` 冻结未改未跑）、**未做**实体手机视觉与输入法真机验收。
- ADR：`docs/adr/2026-11-16-room-city-search.md`；数据口径：`docs/data/city-search-places.md`；部署记录：`docs/deployment-2026-11-16-room-city-search.md`。

### 19.1 实现范围（已落盘）

- 契约：`RoomSettings.enableCitySearch: boolean`（默认 `false`），`UpdateRoomSettingsRequest.enableCitySearch` 可选，`CreateRoomRequest.settings` 可覆盖；`json-schema/` 重新生成。
- 服务端：设置仍存 JSON、无 SQL 迁移；`normalizeRoomSettings` 只在显式 `true` 时开启（缺失 / `null` / 非布尔的旧数据规范化为 `false`）；PATCH 至少提供 `answerDurationSeconds` / `enableCitySearch` 之一，原始 JSON 类型严格校验（字符串 `"true"` 400）；权限与阶段锁定沿用既有规则（非本房间管理会话 401/403，`answering` / `question_result` 改设置 409 `room_locked`），等待赛次同步并推进 `phaseVersion`，复制房间保留开关。
- 前端：`RoomSettings.enableCitySearch` / `SessionInfo.enableCitySearch` 与契约一对一映射；房主设置卡开关；玩家入口 `shouldEnableCitySearch(赛次开关, canPick)`，只在已揭题且本题未结束时渲染；`CitySearchControl` + `CitySearchFlyTo` 选中只 `map.flyTo(zoom 9.6)`，不经过 `onChange` / marker / 提交接口；`scripts/generate-city-search-places.mjs` 生成 `apps/web/src/data/city-search-places.json`（297 条 = 293 地级市 + 4 直辖市），前端只读。

### 19.2 逐命令真实结果

| 命令 | 真实 exit | 结果 |
| --- | --- | --- |
| `pnpm test:server` | 0 | **17 files / 85 tests passed**（含新增 `test/room-city-search.test.ts` 8 例）——本轮实现阶段执行，之后只改前端与文档，未重跑 |
| `pnpm test:web` | 0 | **16 files / 86 tests passed**（本轮新增 4 files / 20 例） |
| `pnpm typecheck` | 0 | contracts + web + server 全通过 |
| `pnpm schemas` | 0 | 55 个 JSON Schema 生成成功 |
| `pnpm build` / `pnpm build:web` | 0 | contracts → web → server；`dist/assets/index-DhwbFKkW.js` 858.96 kB |
| `git diff --check` | 0 | 无空白错误 |

### 19.3 新增测试断言（真实结果，不是计划）

- 后端 `apps/server/test/room-city-search.test.ts`（8 例）：新房间默认关闭 / 创建时可显式开启；只提交开关时保留时长并持久化；非法类型与空 PATCH 400（含字符串 `"true"`）；匿名 401 / 玩家 401 / 跨房间 403；等待赛次同步开关并推进版本、玩家使用当前赛次设置；进行中改开关 409 且状态不变；复制房间保留开关；旧房间 / 旧赛次缺少字段规范化为关闭。
- 前端 `apps/web/src/lib/city-search.test.ts`（8 例）：空查询 / 空白查询、名称精确与前缀与包含、省份、`aliases`、`limit`、脏数据规范化与 `id` 去重、非数组输入、入口 gate 真值表。
- 前端 `apps/web/src/components/map/city-search-control.test.tsx`（5 例）：打开与选中只回传城市、面板 `fixed` + `max-h-[calc(100dvh-2rem)]` + `w-[calc(100vw-1.5rem)]` + 遮罩、键盘上下 / Enter / Escape 焦点回归、空结果与取消、**中文输入法组词期间 `isComposing` 与 `keyCode 229` 两条路径的 Enter / ArrowDown 都不选中且面板保持打开（组词结束后的 Enter 才确认）**、输入提示只含清单内真实示例（`杭州` / `盐城`，不含 `蓉城`）。
- 前端 `apps/web/src/components/map/location-picker-city-search.test.tsx`（3 例）：选中城市只 `flyTo` 且不调 `onChange`、无新标记；**已有 `value` 坐标与 marker 时搜索后 `onChange` 不触发，坐标文本 `39.90000, 116.40000` 与 marker 数量 / 标题原样保留**；未开启 / `disabled` 时不渲染入口。
- 前端 `apps/web/src/components/room/room-settings-card.test.tsx`（4 例）：默认关闭、切换后保存请求带 `enableCitySearch`、锁定态不可改、外部设置同步。
- 变异验证（证明断言非空跑）：删除 `city-search-control.tsx` 中输入法守卫后，组词用例失败（1 failed），恢复后 5 例全部通过。
- 构建产物核验：`apps/web/dist/assets/index-DhwbFKkW.js` 中 `搜索城市` / `杭州市` / `盐城市` / `enableCitySearch` / `输入城市名称` 均命中，且清单 **297 / 297** 个城市名全部出现在 bundle 中。

### 19.4 明确的未覆盖 / 现场复核项

- **未运行** `pnpm test:e2e` / 任何 Playwright 浏览器流程（`tests/e2e` 本轮冻结）。放大镜入口在真实手机上的点击、面板滚动、页面内全屏下的层级、候选列表触摸滚动均未做浏览器回归。
- **未做真机输入法验收**：iOS / Android 中文输入法组词时 Enter 与方向键行为只在 jsdom 中按 `isComposing` / `keyCode 229` 断言，真机输入法差异属现场复核项。
- 未做业务写入验收（未建房、未改设置、未提交答案）；未在浏览器确认房主开关与玩家入口的端到端联动。
- 未启动 / 重启 MapTiler，未修改 `pre-test-mapcn`，未跑地图数据核验。

## 20. 2026-11-16 精确搜索（Photon 联网扩展）

- 口径：独立追加，不回写第 1–19 节历史结论。第 17–18 节为并行未提交的图片预览 / 地图全屏记录，不属于本轮提交范围。
- 状态：**部分通过**。`build:contracts`、`schemas`、`typecheck`、后端完整 suite、前端完整 suite、`build` 与一次 Photon 只读探针实际通过；**未运行**浏览器 E2E（`tests/e2e` 冻结）、**未做**实体手机验收。部署记录见 `docs/deployment-2026-11-16-precise-search.md`（单独 docs 提交）。
- ADR：`docs/adr/2026-11-16-precise-search.md`。

### 20.1 实现范围（已落盘）

- 契约：`RoomSettings.enablePreciseSearch: boolean`（默认 `false`）、`UpdateRoomSettingsRequest.enablePreciseSearch` 可选；`DEFAULT_ROOM_SETTINGS` 同步；`json-schema/` 重新生成 55 个文件。
- 服务端：设置仍存 JSON、无 SQL 迁移。`normalizeRoomSettings` 只在显式 `true` 时开启，旧数据缺少时 `false`、已有 `enableCitySearch` 保留，且 `enablePreciseSearch=true` 强制 `enableCitySearch=true`。`mergeSettings` 联动：开精确带城市；矛盾 `city=false + precise=true` 以精确为准；关城市且无显式 `precise=true` 时精确一并关闭；只关精确保留城市。路由 `preValidation` 对两个开关做原始 JSON 严格布尔校验（字符串 / 数字 / `null` 400）。权限、等待同步、进行中锁定、复制沿用既有规则。
- 前端：`RoomSettings` / `SessionInfo` 与契约同名字段一对一映射；设置卡两个开关“允许城市搜索”“允许精确搜索”按同一联动规则；玩家入口 `shouldEnablePreciseSearch(city, precise, canPick)`；`LocationPicker` 透传精确模式与切题重置信号，选中目标自带 zoom（城市 9.6 / 精确 14）。
- 搜索：新增 `apps/web/src/lib/photon-search.ts`，浏览器直接请求 `https://photon.komoot.io/api/?q=…&limit=8&lang=default`，不新增代理 / 端点 / 依赖；结果映射名称与简短行政区地址，严格校验合法 WGS84 `lon` / `lat`，按坐标去重、最多 8 条。面板保留本地 297 条城市候选，精确模式下与远端结果合并；输入防抖 400ms，`AbortController` 取消 + 6 秒超时，换词 / 关闭 / 切题 / 关闭精确开关都取消旧请求，迟到结果按代次丢弃；失败 / 超时提示并保留本地候选；关闭精确开关不发任何 Photon 请求；保留输入法 composition 守卫与固定限高面板。

### 20.2 逐命令真实结果

| 命令 | 真实 exit | 结果 |
| --- | --- | --- |
| `pnpm build:contracts` | 0 | contracts 构建通过 |
| `pnpm schemas` | 0 | 55 个 JSON Schema 生成成功 |
| `pnpm typecheck` | 0 | contracts + web + server 全通过 |
| `pnpm test:server` | 0 | **17 files / 87 tests passed**（`room-city-search.test.ts` 8 例） |
| `pnpm test:web` | 0 | **17 files / 102 tests passed**（本轮新增 / 更新 5 files） |
| `pnpm build` | 0 | contracts → web → server；`dist/assets/index-BBBc4n_d.js` 864,968 B |
| Photon 只读探针 | 0 | `GET /api/?q=西湖&limit=2&lang=default` HTTP 200、798 B（一次性，不参与构建） |

### 20.3 新增测试断言（真实结果，不是计划）

- 后端 `apps/server/test/room-city-search.test.ts`（8 例）：默认两个开关 `false`；创建时 `precise=true` 强制 `city=true`；PATCH 联动矩阵（开精确带城市、只关精确保留城市、关城市一并关精确、矛盾 patch 以精确为准、只开城市不重开精确）；两个字段的字符串 / 数字 / `null` 400 且非法值不落库、空 PATCH 400；匿名 401 / 玩家 401 / 跨房间 403；等待赛次同步两个开关并推进 `phaseVersion`、玩家与开始后读取当前赛次值；进行中改开关 409 `room_locked`；复制房间保留两个开关；旧数据缺少字段规范化、`precise=true` 强制城市为 `true`。
- 前端 `apps/web/src/components/room/room-settings-card.test.tsx`（8 例）：默认关闭、保存请求带两个字段；开精确自动开城市；关城市自动关精确；只关精确保留城市；锁定态两个开关不可改。
- 前端 `apps/web/src/lib/photon-search.test.ts`（4 例）：名称 / 行政区地址映射、非法与越界坐标丢弃、非数组输入、同坐标去重与 8 条上限、名称回退。
- 前端 `apps/web/src/components/map/city-search-control.test.tsx`（10 例）：原有本地交互与输入法守卫；**未开启精确时 3 倍防抖时间内 `fetch` 调用次数为 0**；精确模式合并本地城市与 Photon（URL 含 `photon.komoot.io`、`limit=8`，候选展示名称 + `西湖区 · 杭州市 · 浙江省 · 中国`，选中回传 zoom 14）；联网失败提示且本地城市仍可选；换词后旧请求迟到不显示；关闭面板后迟到结果不闪回；切题 `resetKey` 变化取消旧请求。
- 前端 `apps/web/src/components/map/location-picker-city-search.test.tsx`（4 例）：城市选中 zoom 9.6；**精确地点选中只 `flyTo` zoom 14，已有坐标 `39.90000, 116.40000`、marker 保留且 `onChange` 不触发**；未开启 / `disabled` 不渲染入口。
- 前端 `apps/web/src/lib/city-search.test.ts`：新增 `shouldEnablePreciseSearch` 真值表（必须 city && precise && canPick）。
- 未运行变异测试；上述断言均为真实 DOM / 请求 / 数据库行为，不是空跑。

### 20.4 明确的未覆盖 / 现场复核项

- **未运行** `pnpm test:e2e` / Playwright；真实浏览器中的 Photon 跨域响应、移动端面板滚动、输入法与网络切换未做回归。
- **未做实体手机验收**：4G / 弱网下的 6 秒超时体验、公共 Photon 限流或不可用时的提示、面板在全屏地图中的层级属现场复核。
- Photon 是公共服务，**不保证请求量、可用性或结果准确性**；精确搜索名称只是视野辅助选项，不承诺是准确答案。
- 未修改 `pre-test-mapcn`、未启动 / 重启 MapTiler、未新增服务器代理或外部服务；未做业务写入验收（未建房 / 未改设置 / 未提交答案）。

### 20.5 本轮部署（2026-11-16 23:36，实际运行）

- 提交 `e82df96`；release `data/releases/20261116-233622`；部署前 PID 13468 → 新 PID **19844**（父 1），日志 `data/deploy-logs/server-20261116-233622.log` 无 warn / error。部署记录见 `docs/deployment-2026-11-16-precise-search.md`。
- 服务配置与网络沿用：`HOST=0.0.0.0 PORT=3000`、LAN `<LAN_IP>:3000`、Tailscale `<TAILSCALE_IP>:3000`；`DATABASE_PATH` / `STORAGE_DIR` 未变，DB mtime 仍为部署前 23:13:16，uploads 未改动。
- `maps/` 三个文件 sha256 与已上线 `20261116-231150` 完全一致（dark `9761dcb1…`、light `4c699d32…`、provinces `99adfede…`），市界 / 城市名样式未回滚。
- 只读检查：`/api/health` 回环 / LAN / Tailscale 均 200；`/` 三地址 200 且引用 `/assets/index-BBBc4n_d.js` + `/assets/index-yke31ntE.css`；线上 JS / CSS sha256 与 release 逐字节一致（`a14b7ff7…` / `09a33a0c…`）；bundle 命中 `enablePreciseSearch` / `photon.komoot.io` / `允许精确搜索` / `允许城市搜索` / `查看大图` / `退出地图全屏`；`/admin` 404。
- 新后端代码探针（无写入）：`PATCH /api/rooms/000000/settings` + `{"enablePreciseSearch":"true"}` → 400 `validation_error`；合法 `{"enablePreciseSearch":true}` 对不存在房间 → 404 `room_not_found`。
- 未做业务写入验收、未跑浏览器 E2E、未做真机 / 弱网 / Photon 限流验收；未启动或重启 MapTiler。回滚到 `20261116-231150/{web,maps}` 并精确重启 PID 19844 即可。

## 21. 2026-11-17 房间展示名称

- 口径：独立追加，不回写第 1–20 节历史结论；其他窗口的地图 / 图片预览 / 全屏与共享文档改动保留。
- 状态：**自动化验证通过并已提交**；未运行浏览器 E2E，未做实体手机 / 投屏验收。部署记录见 `docs/deployment-2026-11-17-room-display-name.md`（随后单独提交）。
- ADR：`docs/adr/2026-11-17-room-display-name.md`。
- 迁移：`apps/server/drizzle/0005_broad_namora.sql`，`rooms.display_name TEXT NOT NULL DEFAULT ''`。

### 21.1 实现范围（已落盘）

- 契约：新增 `RoomDisplayNameSchema`、`MAX_ROOM_DISPLAY_NAME_LENGTH=60`；`PublicRoomInfo` / `RoomAdminView` 增加 `displayName`；`SessionBase` 增加 `roomDisplayName`；SSE `RoomStateEvent` 增加 `roomDisplayName`；`UpdateRoomSettingsRequest.displayName` 可选。
- 服务端：`rooms.display_name` 独立列；新房间默认 `''`、迁移旧房间补 `''`；服务端 trim 后按 Unicode 码点校验 ≤60；PATCH 支持仅传 `displayName`，不写入 `settings_json`；等待阶段同步、进行中 `409 room_locked`；复制房间继承名称；公开信息、SSE、赛次管理 / 玩家视图传递当前名称。名称变更在等待阶段触发 SSE 安全摘要推送。
- 前端：`Room` / `RoomPublicInfo` / 实时视图映射新增字段；设置卡新增“房间展示名称”输入、字符计数、超限提示与 trim 保存；房主页顶部优先显示名称（空串回退房间号），玩家顶部标题优先显示名称并允许长名称换行；`document.title` 同样回退原标题。
- 文档：`docs/api.md`、`docs/data-model.md`、`docs/product-requirements.md`、本 ADR 已同步。

### 21.2 逐命令真实结果

| 命令 | 真实 exit | 结果 |
| --- | --- | --- |
| `pnpm --filter @terralens/contracts build` | 0 | contracts 构建通过 |
| `pnpm schemas` | 0 | 56 个 JSON Schema 生成成功（新增 `RoomDisplayName`） |
| `pnpm db:generate` | 0 | 生成 `0005_broad_namora.sql` |
| `pnpm db:check` | 0 | `Everything's fine` |
| `pnpm typecheck` | 0 | contracts + web + server 全通过 |
| `pnpm test:server` | 0 | **18 files / 95 tests passed**（新增 `test/room-display-name.test.ts` 8 例；`sse.test.ts` 增加名称断言） |
| `pnpm test:web` | 0 | **17 files / 105 tests passed**（`room-settings-card.test.tsx` 新增 3 例） |
| `pnpm build` | 0 | contracts → web → server；`dist/assets/index-CAAmM0ir.js` 867.10 kB、`index-D28RrE5R.css` 137.18 kB（工作区完整构建） |

日志保存在 `<LOCAL_TEMP_PATH>`（`schemas.log`、`db-check.log`、`typecheck.log`、`test-server.log`、`test-web.log`、`build.log` 及定向测试日志）。

### 21.3 新增测试断言（真实结果，不是计划）

- 后端 `apps/server/test/room-display-name.test.ts`（8 例）：新房间默认空串且公开 / 管理视图为空串；PATCH 仅改名称并 trim、`settingsJson` 不含 `displayName`、空串可清除；60 个 emoji 码点接受、61 个拒绝且不落库、数字 / `null` / 布尔 / 数组 400；等待阶段修改不推进 `phaseVersion` 且管理 / 玩家 / 公开视图同步；进行中 409 `room_locked` 且房间与赛次保持原值；复制房间继承名称；无本房间管理会话的玩家返回 401、其他房间房主返回 403（均 `admin_required`）且名称保持原值；创建时可直接命名；不带 `display_name` 的旧式插入由列默认值补空串。
- 后端 `apps/server/test/sse.test.ts`：初始 `room-state.roomDisplayName` 为空串；PATCH 名称后收到新的 `room-state`，`roomDisplayName` 为 trim 后名称且 `session.phase` 保持 waiting；安全摘要序列化仍不含答案 / 坐标 / 昵称。
- 前端 `apps/web/src/components/room/room-settings-card.test.tsx`（新增 3 例）：保存时 trim；61 个 emoji 码点提示并禁用保存，60 个允许保存；锁定态输入框 disabled 且无保存按钮。原有 4 组城市 / 精确搜索用例同步加入 `displayName: \"\"`。

### 21.4 明确的未覆盖 / 现场复核项

- **未运行** `pnpm test:e2e` / 任何 Playwright 浏览器流程（`tests/e2e` 按本轮要求冻结）。
- **未做实体手机 / 投屏验收**：长名称在手机顶部的换行、投屏大屏视觉、超长中文与 emoji 混排在真实浏览器的效果属现场复核。
- 未做业务写入验收（未建房、未改设置、未提交答案）；未启动 / 重启 MapTiler，未改动 `pre-test-mapcn`。
- 名称不是唯一键，不做敏感词 / 重复检查；历史赛次只显示房间当前名称，不保留旧名称快照，符合本轮“不做快照”的范围。

## 22. 2026-11-17 准备页题目「测试」（仅本地计算）

- 口径：独立追加，不回写第 1–21 节历史结论；其他窗口的地图 / 图片预览 / 全屏 / 房间名称与共享文档改动原样保留。
- 状态：**部分通过（最终收尾 + 2026-11-17 本轮追加调整）**。管理界面试玩改为**始终显示正确答案**（详见 22.5）；本轮 `pnpm test:web` **21 files / 133 tests passed**、`pnpm typecheck`、`pnpm build`、`git diff --check` 重跑全部通过；初版前端全量单测 132 项与后端评分回归 7 项见 22.2。**未运行**浏览器 E2E（`tests/e2e` 按冻结指令未改未跑），**未做**实体手机滚动 / 地图全屏 / 投屏视觉验收；未提交、未部署；未操作 MapTiler。
- ADR：`docs/adr/2026-11-17-question-test-dialog.md`。
- 初版最终日志（每命令独立原始日志 + 真实 exit，均在 `/tmp`，不入库）：`terralens-question-test-final-build.log`、`terralens-question-test-final-typecheck.log`、`terralens-question-test-final-test-web.log`、`terralens-question-test-final-diff-check.log`；**本轮追加调整的最新日志见 22.5**，本节其余“提交前隐藏答案”的描述以 22.5 为准。
- 历史目录 `<LOCAL_TEMP_PATH>` 含中途开发期的失败 / 中间态日志，**不得**引用为本轮最新通过证据；其结论已被本节最终日志取代。

### 22.1 实现范围（已落盘）

- 新增 `apps/web/src/lib/scoring.ts`：`apps/server/src/lib/geo.ts` 的前端镜像（Haversine 6371.0088 km、`round(100 × e^(−10 × d_m / 5,650,000))`、clamp 0–100），`evaluateGuess` 返回 `distanceKm` / `distanceMeters` / `score`，`formatScoreFormula` 生成代入本次数值的公式文本；注释与测试显式处理「前端 lon / 服务端 lng」。
- 新增 `apps/web/src/lib/question-test.ts`：`questionTestBlocker(question)` 纯函数，有图片 + 合法答案即可测试（**不要求 ready**），否则返回禁用原因。
- 新增 `apps/web/src/components/room/question-test-dialog.tsx`：复用 Radix Dialog、`ImagePanel`、`LocationPicker`（含全屏与城市 / 精确搜索）；**选点阶段即显示正确答案名称 / 坐标 / 绿色 `correct` 标记**，`description` 简介在提交后补充、内部备注始终不显示；首次 `focus` 正确答案，选点 / 拖动不自动 `fit`，提交后 `fitMarkers` 框住两点；试答点 id 为 `selection`（可拖动）；提交后显示距离、得分与代入公式；「重新测试」清空试答与结果但保留正确答案；`open` / `question.id` 变化重置；搜索开关取房间设置；无倒计时。
- 收尾修复（本轮已落盘并被测试锁定）：
  - **重新测试 / 关闭重开 / 换题会重建地图**：`LocationPicker` 以 `key`（含 `attempt`）强制卸载重建，新挂载地图回到 `INITIAL_VIEW` 中国初始视野，不停留在答案或上次选点附近；重建后地图重新接入选点。
  - **结果锁定地图**：提交后注销地图 `click` 监听并隐藏搜索入口（放大镜「搜索地点」不再出现），结果态无法改点或改视野；「重新测试」后恢复可点、搜索入口按房间开关回归。
  - **搜索入口隐藏 / 透传**：结果态隐藏搜索入口；作答态按 `enableCitySearch` 显示入口，`enablePreciseSearch` 在同一面板给出 Photon 联网提示。
- 修改 `apps/web/src/components/room/question-list.tsx`：每题新增文字按钮「测试」（禁用时 `span title` 说明原因，且不受本场锁定影响）。修改 `apps/web/src/routes/manage-page.tsx`：保存测试题目状态并渲染弹窗，切换房间时关闭。
- 未改 `packages/contracts`、`apps/server`、`docs/api.md`、DB / 迁移 / SSE、`tests/e2e`、`components/ui/map.tsx`；无新依赖、无新 API、无 DB 写入。

### 22.2 逐命令真实结果

| 命令 | 日志 / exit | 真实 exit | 结果 |
| --- | --- | --- | --- |
| `pnpm typecheck` | `terralens-question-test-final-typecheck.log` | 0 | contracts + web + server（含测试 tsconfig）全通过 |
| `pnpm test:web` | `terralens-question-test-final-test-web.log` | 0 | **21 files / 132 tests passed**（最终重跑） |
| `cd apps/server && pnpm exec vitest run test/scoring.test.ts` | `terralens-question-test-20261117/server-scoring.log` | 0 | **1 file / 7 tests passed**（后端评分回归；本轮未再跑后端，指令明确无需） |
| `pnpm build` | `terralens-question-test-final-build.log` | 0 | contracts → web → server；`index-BwC6vSf2.js` 873.32 kB、`maplibre-gl-BJqcOGhp.js` 1,105.11 kB、`index-D28RrE5R.css` 137.18 kB |
| `git diff --check` | `terralens-question-test-final-diff-check.log` | 0 | 无空白错误 |
| 新增 4 个测试文件（合计） | 同上 `test-web.log` | 0 | **4 files / 27 tests passed**（scoring 8 + question-test 5 + question-list 3 + dialog 11） |

### 22.3 新增测试断言（真实结果，不是计划）

- `apps/web/src/lib/scoring.test.ts`（8 项）：直接 import 服务端 `apps/server/src/lib/geo.ts`，对 11 个中国坐标的 121 组坐标对断言 `haversineKm` **完全相等**、`evaluateAnswer` 与 `evaluateGuess` 的距离 / 分数 **完全相等**；距离表 0/0.1/1/5/10/25/50/100/200/400/565/1000/1500/2000/2500/3000/4000/10000 km 与 0–100 整数分；lon/lat 写反会被距离断言测出；非法坐标与负距离两边同样拒绝；公式文本精确等于 `round(100 × e^(−10 × 1,234,560 ÷ 5,650,000)) = 11 分`，小数米数最多两位。
- `apps/web/src/components/room/question-test-dialog.test.tsx`（**12 项**）：**选点前即显示正确答案名称 / 坐标 / 标记，简介与内部备注不提前出现，首次 `flyTo` 答案，未选点时提交禁用**；**选点后正确答案与 `selection` 试答点同时存在，试答点 `draggable=true`，真实 `onDragEnd` 拖动更新坐标并用于提交评分，选点 / 拖动全程不调用 `fitBounds`**；缺图时弹窗内给出原因；地图点击（真实 `map.on("click")` 处理器）后提交，得分文本等于 `formatScore(evaluateGuess(...).score)`、距离等于 `formatDistance(...)`、公式 `textContent` 等于 `formatScoreFormula(...)`（含本次分数与 `5,650,000`），并出现「正确答案」「测试选点」两个标题标记且调用 `fitBounds`；满分附近与远距离使用同一公式且 `score < 50`；**提交后锁定地图：点击监听注销、搜索入口消失，「重新测试」后恢复可点与搜索入口**；**「重新测试」/ 关闭重开清空试答与结果、保留正确答案、重建地图重新聚焦答案且重新接入选点**；换题后结果清空、新题答案立即展示、图片 `src` 指向新题；内容区边距归零且可滚动、头部与操作栏吸附；房间关闭城市搜索时无搜索入口，开启后入口出现，开启精确搜索时面板出现 Photon 联网提示。
- `apps/web/src/lib/question-test.test.ts`（5 项）与 `apps/web/src/components/room/question-list.test.tsx`（3 项）：`draft` 与 `ready` 都可测试；缺图 / 缺答案 / `NaN` / 越界答案的禁用原因；按钮文本为「测试」并回传题目对象；本场锁定时「测试」仍可用，而「删除」禁用。
- 后端 `apps/server/test/scoring.test.ts` 未修改，7 项全部通过，证明前端镜像的对照基准仍是当前服务端实现。

### 22.4 明确的未覆盖 / 现场复核项

- **未运行** `pnpm test:e2e` / 任何 Playwright 浏览器流程；`tests/e2e` 按冻结指令未修改、未执行。真实浏览器中的弹窗滚动、地图点击选点、弹窗内全屏与搜索面板层级未回归。
- **未做实体手机 / 投屏验收**：手机软键盘、横屏、矮屏下的 sticky 操作栏、地图全屏在弹窗内的表现属现场复核。
- 测试结果只存在于内存，关闭即丢；不写库、不进入历史 / 验收证据，符合本次范围。
- 未启动 / 重启 MapTiler、未改动 `pre-test-mapcn`；第 1–21 节结论保持原样。

### 22.5 2026-11-17 本轮追加调整：试玩始终显示正确答案（取代 22.1–22.3 中关于“提交前隐藏答案”的旧口径）

- 需求：管理界面试玩时选点阶段就要看到正确答案；正式玩家界面与后端不变。
- 实现：`question-test-dialog.tsx` 在选点阶段渲染正确答案卡片（名称 + 坐标，简介仍提交后）与绿色 `correct` 标记；试答点 id 由 `guess` 改为 `selection`，使 `LocationPicker` 保留拖动；`focus=answer` 仅首次聚焦，选点 / 拖动不自动 `fit`，提交后 `fitMarkers` 框两点；重试 / 关闭重开 / 换题只清试答与结果，不再隐藏正确答案；结果锁定、隐藏搜索、搜索开关透传规则不变。未改正式玩家答题界面、后端、契约与 `tests/e2e`。
- 本轮真实命令（每命令独立原始日志 + 真实 exit，均在 `/tmp`，不入库）：`terralens-question-test-answer-test-web.log`、`terralens-question-test-answer-typecheck.log`、`terralens-question-test-answer-build.log`、`terralens-question-test-answer-diff-check.log`。

| 命令 | 日志 / exit | 真实 exit | 结果 |
| --- | --- | --- | --- |
| `pnpm test:web` | `terralens-question-test-answer-test-web.log` | 0 | **21 files / 133 tests passed**（dialog 12 项） |
| `pnpm typecheck` | `terralens-question-test-answer-typecheck.log` | 0 | contracts + web + server（含测试 tsconfig）全通过 |
| `pnpm build` | `terralens-question-test-answer-build.log` | 0 | contracts → web → server；`index-CJmyEnqa.js` 874.27 kB、`maplibre-gl-BJqcOGhp.js` 1,105.11 kB、`index-CynPafCq.css` 137.45 kB |
| `git diff --check` | `terralens-question-test-answer-diff-check.log` | 0 | 无空白错误 |

- 本轮断言：选点前「西湖断桥」与答案坐标可见、`正确答案` 标记存在且不可拖动、`flyTo` 中心为答案、简介「白堤」与结果区仍不出现；点击地图后正确答案与「测试选点」并存，试答点 `draggable=true`，真实 `onDragEnd` 拖动后坐标与标记位置更新、提交公式等于拖动后 `evaluateGuess`、全程 `fitBounds` 未被调用；提交后仍调用 `fitBounds`；重新测试 / 关闭重开 / 换题保留正确答案并清空试答与结果。
- 未覆盖：浏览器 E2E（`tests/e2e` 冻结）、实体手机拖动 / 投屏对照；未改业务数据、未重启 MapTiler。
- 提交 **`2cba8c3`**，已部署到本机正式 Node（新 PID 85279，release `data/releases/20261117-161039`）；本轮只跑定向 Vitest 12 项 + `typecheck` + `build`，未跑全量 / E2E，详见 `docs/deployment-2026-11-17-question-test-answer.md`。


## 房间 D 与记分测试验收（2026-11-17）

状态：部分通过。Schema 生成、类型检查、生产构建通过；后端 19 files / 97 tests，前端相关 2 files / 20 tests 通过。覆盖 D 输入校验、管理权限、等待同步、进行中锁定、正式评分与前后端评分对照；浏览器地图两点交互及手机视觉未覆盖。线上主资源与验证构建一致，健康接口正常。详情见 `docs/deployment-2026-11-17-room-score-decay.md`。
