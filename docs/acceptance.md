# TerraLens MVP 核心验收清单

- 更新：2026-11-14（测试冻结收尾）。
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
| A-01 | 部分通过 | `auth.test.ts` + core E2E 创建房间；六位码/一次性 Key/无全局管理员。未独立注入前导零与并发碰撞场景。 |
| A-02 | 通过（后端） | `auth.test.ts`、E2E Key 换浏览器恢复、QR/URL 不含 Key；同房间 host 禁玩与跨房间玩家由 HTTP 后端测试覆盖；浏览器未单独重演 host 跨房。 |
| A-03 | 通过 | `auth.test.ts` 30 天 Cookie、名单；core E2E 3 个独立玩家 context 加入；中途加入由后端测试。 |
| A-04 | 通过 | `game-flow.test.ts` 单未结束赛次/多赛次；core E2E 再开赛第 2 场与第 1 场历史保留。 |
| A-05 | 通过 | `questions.test.ts` 设置/ready/锁；core E2E 排序、计划 2 题、25 秒配置；开赛后锁定的 UI 点击未重演，后端测试覆盖。 |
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
| F-01 | 通过 | `auth.test.ts`、`pm-image-access`、`game-flow.test.ts`：Key 摘要、服务端鉴权、玩家越权拒绝、排名排除 host。 |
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
