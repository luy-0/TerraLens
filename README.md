# TerraLens（山河图寻）

主要面向中国线下活动的类 GeoGuess 多人挑战 MVP。房主创建房间、准备景区题目并投屏主持；玩家用手机通过房间号加入，查看图片、在地图上选点提交，按距离得分并排名。

## 仓库结构

```text
apps/
  server/          # Fastify 5 API、SSE、SQLite、图片、生产静态资源与地图代理
  web/             # React + Vite + MapLibre 正式前端
packages/
  contracts/       # 共享 TypeScript 契约、JSON Schema、确定性 API_PATHS
docs/
  api.md           # HTTP / SSE 接口说明
  adr/             # 架构与产品实现决策
  product-requirements.md
  data-model.md
  technical-design.md
  acceptance.md
infrastructure/
  maptiler/        # 独立 MapTiler Server 资料与 Compose（不由本服务部署）
pre-test-mapcn/    # 早期地图探索原型（保留，不作为正式应用）
```

## 环境

- Node.js >= 22.12
- pnpm 12（推荐 `corepack enable pnpm`；仓库 `packageManager` 已锁定）
- macOS / Linux；图片能力依赖 sharp / better-sqlite3 预编译包
- MapTiler Server 由 `infrastructure/maptiler` 独立运行；生产 Node 只读取代理

## 安装与开发

```sh
pnpm install
pnpm dev
```

`pnpm dev` 先构建 contracts，再并行启动：

- `apps/server`：`tsx watch`，默认 `http://0.0.0.0:3000`
- `apps/web`：Vite dev，默认 `http://0.0.0.0:5173`，代理 `/api` 与 `/map-tiles`

仅启动后端：

```sh
pnpm dev:server
```

## 构建、启动与测试

```sh
pnpm build       # contracts -> web -> server
pnpm start       # 运行 apps/server/dist，提供 SPA + API + 地图代理

pnpm typecheck   # contracts + web + server
pnpm test        # 根后端验收，等价 test:server
pnpm test:server # 后端完整 suite（含独立状态与图片权限审计）
pnpm test:web    # 前端 Vitest 单测（jsdom；时钟 / 揭题 / ImagePanel 加载状态）
pnpm test:e2e    # 生产构建 + 真实浏览器 E2E（需先安装 Chromium）
```

后端单文件回归：

```sh
cd apps/server
pnpm exec vitest run test/pm-state-audit.test.ts
pnpm exec vitest run test/pm-image-access.test.ts
```

注意：`pnpm --filter @terralens/server test -- --file` 在当前 pnpm/Vitest 组合下可能透传为全量运行；精确单文件请使用上面的 `exec vitest run <file>`。

前端单测位于 `apps/web/src/lib/*.test.ts` 与 `apps/web/src/components/**/*.test.tsx`，使用 Vitest + jsdom（`// @vitest-environment jsdom` 按文件声明），覆盖服务端时钟估计、统一揭题判定与 `ImagePanel` 的缓存完成 / 换源 / 旧事件隔离。精确运行单个前端文件：

```sh
cd apps/web
pnpm exec vitest run src/components/room/image-panel.test.tsx
```

## 真实浏览器 E2E

首次运行：

```sh
pnpm test:e2e:install
pnpm test:e2e
```

- `pnpm test:e2e` 先构建生产 SPA / server，再由 Playwright 启动独立临时 Node；SQLite、uploads、PID 周期管理，teardown 精确清理。
- 默认 `E2E_PORT=3310`，自动选择主机非回环 IPv4；浏览器通过 LAN IP 访问同一 Node，不访问手机自身 localhost 或 3650。
- 不 mock / route.fulfill / localStorage；地图与图片使用真实服务。MapTiler 只做只读预检，不启动、不重启。
- 当前主流程使用 1 个 1920×1080 主持人 + 3 个玩家 context（2 个 390×844 手机视口），覆盖创建房间、上传 GPS/无 GPS 图片、说明/备注分离、排序/时长、二维码/加入、地图选点与修改、刷新恢复、手动结束、结果停留、下一题、倒计时、零分排名、再开赛与历史隔离。
- 截图与失败日志在 ignored 的 `test-results/`；trace 默认 off，避免管理 Key 写入轨迹。手机模拟不等同实体手机扫码 / 现场投屏 / WGS84 目视校准。
- 最新逐项状态与未覆盖边界见 `docs/acceptance.md`；未回归项不得写成通过。

## 工程约定

- 用户原则：GPT 只做 PM 统筹、决策与验收；具体开发、测试、修复由 pi 执行；普通实现决策写 ADR。
- 根工作区与根 lock 唯一；子目录不保留独立 workspace/lock。前后端网络字段先改 `packages/contracts` 与 `docs/api.md`。
- 测试证据必须来自实际运行；后端用 `pnpm test:server`，浏览器流程用 `pnpm test:e2e`，不以 mock 或空跑替代。

## 配置

复制 `.env.example` 为 `.env`（后端启动时自动读取仓库根 `.env`）：

```sh
cp .env.example .env
```

关键项：

- `HOST=0.0.0.0`：局域网手机必须访问主机 IP，不要用手机自身 localhost。
- `COOKIE_SECURE=false`：局域网 HTTP 默认；HTTPS 终止后改 true。
- `MAPTILER_ORIGIN=http://127.0.0.1:3650`：服务端读取 MapTiler；浏览器只访问同源 `/map-tiles`。
- `DATABASE_PATH` / `STORAGE_DIR`：SQLite 与展示图持久化目录；生产建议绝对路径。
- `WEB_DIST_DIR` / `MAPS_DIR`：生产前端产物与 `/maps/` 静态资源目录；生产建议绝对路径。

无凭据、无默认密码；MapTiler 许可证和容器配置由 `infrastructure/maptiler` 管理，不提交。

## 生产部署（单 Node）

```sh
pnpm install
pnpm build
NODE_ENV=production HOST=0.0.0.0 PORT=3000 COOKIE_SECURE=false pnpm start
```

单 Node 提供：

- SPA 构建产物与深链刷新（API / 地图路径不会被 fallback 吞掉）；
- `/api/*` HTTP API 与 `/api/rooms/:code/events` SSE；
- `/maps/*` 样式与 GeoJSON；
- `/map-tiles/:z/:x/:y` → MapTiler `china-2020` 严格代理；
- `/api/images/:id` 受房间 / 赛次进度授权的 WebP 图片。

`/admin` 明确 404，不代理 MapTiler 管理端。若前置 Nginx 等反代，需关闭 SSE 缓冲 / 压缩并保留瓦片二进制响应。

MapTiler 容器启动 / 停止见 [infrastructure/maptiler/README.md](infrastructure/maptiler/README.md)。正式 Node 服务不负责启动、重启或部署 MapTiler。

## 规则与边界

- 默认每题 60 秒，房主可配置 10–1800 秒；题数由有序选题列表长度派生（无默认题数、无 1–100 上限），1 题可开始、0 题不能开始、所选题目须全部 ready。
- 上传 JPEG / PNG / WebP，最大 15 MiB，限制解码像素；服务端提取 EXIF GPS、自动旋转、生成 WebP 并移除 EXIF。
- 玩家身份 30 天，管理会话 7 天；管理 Key 按原值保存并可由该房间管理会话再次查看，MVP 无轮换。
- 恢复主持人只需管理 Key：服务端先按原值查找，旧数据回退摘要验证并补录；Key 不进入 URL、二维码或浏览器存储。
- 管理权限按房间生效；房主不参与排名，同房间管理 Cookie 不能 join / submit，其他房间可作玩家。
- 题目 `description` 是可选地点简介，支持安全 Markdown，仅答案阶段展示；`notes` 仅房主可见。
- 本题结果不自动推进；下一题 / 总成绩只由房主触发。
- 服务器截止时间权威；超时与手动结束共用一次结算，版本 + 幂等键防止重复推进。
- 不建 Guest / Round / 题目内容快照；历史展示题目当前内容，已结算得分不重算。
- 评分 `round(100 × e^(-10 × d_m / 5_650_000))`（`d_m` 为米），0–100 整数，未作答 0 分，同分并列；历史得分不重算。

## 文档

- [接口说明](docs/api.md)
- [架构决策](docs/adr)
- [产品需求](docs/product-requirements.md)
- [数据模型](docs/data-model.md)
- [技术方案](docs/technical-design.md)
- [验收清单](docs/acceptance.md)
- [协作说明](AGENTS.md)
- [后端说明](apps/server/README.md)
- [契约包](packages/contracts/README.md)
