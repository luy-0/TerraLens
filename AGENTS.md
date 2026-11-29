# TerraLens 项目协作说明

## 项目背景

TerraLens（山河图寻）是主要面向中国场景的类 GeoGuess 挑战项目。当前目标是支撑线下活动的 MVP。以 [产品需求](docs/product-requirements.md)、[数据模型](docs/data-model.md)、[技术方案](docs/technical-design.md)、[接口说明](docs/api.md)、[ADR](docs/adr) 和用户后续明确决定为准。

持有房间管理 Key 的人可进入主持人视角，其他人进入玩家视角。主持人通过浏览器投屏展示题目，玩家手机同步查看图片与地图并选点提交。每题一张图片，通过 EXIF GPS 提取或手动设置地点。房间设置包含作答时长（默认 60 秒，可配置）、城市搜索开关（`enableCitySearch`，默认关闭）与精确搜索开关（`enablePreciseSearch`，默认关闭；精确必定包含城市）；题数不设固定配置，由房主保存的有序选题列表长度派生（选几道就是几题，1 题可开始，0 题不能开始，所选题目须 ready），等待阶段可调整并同步，进行中锁定。开启城市搜索后，玩家仅在可作答状态看到放大镜入口；开启精确搜索后同一面板在本地 297 条城市之外由浏览器直连 Photon 查询精确地点。搜索只移动地图视野，不选择 / 修改坐标、不提交答案。倒计时或手动结束本题后展示结果，只由房主手动进入下一题或总成绩。评分按距离计算，同分并列。

正式技术方向为 TypeScript、React、Node.js 单体仓库，SQLite 存储结构化数据，图片存储于服务器持久化目录。不设账号注册体系、Guest 或 Round 实体；以轻量玩家表记录浏览器身份，一个房间可开展多个 GameSession 赛次，作答关联赛次、题目与玩家。不保存题目内容快照；历史展示题目当前内容，已结算得分不重算。

## 仓库结构

- `apps/server/`：Fastify 5 后端、SQLite/Drizzle、HTTP API、SSE、图片处理、生产静态资源与 `/map-tiles` 代理。
- `apps/web/`：React + Vite + MapLibre 正式前端。
- `packages/contracts/`：共享 TypeScript 契约、JSON Schema、`API_PATHS`。
- `tests/e2e/`：Playwright 真实浏览器流程、fixture 与服务生命周期。
- `docs/`：产品、数据、技术、接口、验收与 ADR。
- `pre-test-mapcn/`：地图探索原型；保留，不作为正式应用，不自动升级。
- `infrastructure/maptiler/`：独立 MapTiler Server 资料、Compose 与辅助脚本；操作前阅读其 `README.md`。
- `.agents/skills/mapcn/`：地图组件技能说明。
- `note`：已有地图服务参考笔记。

## 工作约定

- 默认使用中文沟通和编写产品文档，代码标识符遵循现有代码习惯。
- **用户原则：GPT 只做 PM 统筹、决策与验收；具体开发、测试、修复由 pi 执行；普通实现决策写 ADR，重大产品决策由 PM / 用户确认。**
- 前后端共享 `packages/contracts`；网络字段与路径先改契约与 `docs/api.md`，UI 内部映射必须在 API 边界显式一对一。
- 根工作区与根 `pnpm-lock.yaml` 是唯一依赖配置；子目录不应保留独立 `pnpm-workspace.yaml` / lock。发现时由对应负责人清理，不靠忽略警告。
- 产品决定变更时同步更新 `docs/` 与实现；验收状态以实际证据为准，不把未运行写成通过。
- 依据任务范围修改代码，不覆盖无关改动；房间权限、题目同步和计时规则必须有服务端校验与集成测试。
- 不提交凭据、环境文件、大型地图数据、运行数据库、构建产物、trace 或测试截图；沿用 `.gitignore`。
- MapTiler 容器由基础设施目录独立管理；本应用不启动、重启或部署外部服务。

## 开发与验证

根目录统一使用 pnpm workspace。Node.js >= 22.12，pnpm 12（`corepack enable pnpm`）。

```sh
pnpm install
pnpm dev            # contracts 构建 + server/web 并行 dev
pnpm build          # contracts -> web -> server
pnpm start          # 运行 server/dist，需先 build
pnpm typecheck      # contracts + web + server
```

测试入口含义：

- `pnpm test`：根后端验收，等价 `pnpm test:server`。
- `pnpm test:server`：后端完整 Vitest suite，含独立状态 / 图片权限审计。
- `pnpm test:web`：前端 Vitest 单测（jsdom 按文件声明）。覆盖 `serverClock` 估计、统一揭题判定、`ImagePanel` 缓存完成 / 快速换源 / 旧事件隔离、图片预览浮层（缩放 / 平移 / 换图重置 / Escape）、地图页面内全屏（滚动锁定 / 祖先裁切解除 / resize）、准备页题目测试弹窗（本地评分与服务端 `geo.ts` 对照 / 出题重置 / 搜索跟随开关 / 提交前不泄露答案）；新增前端测试需真实断言，不以空跑算通过。
- 首次安装 Chromium：`pnpm test:e2e:install`（等价 `pnpm exec playwright install chromium`）。
- `pnpm test:e2e`：生产构建 + Playwright 真实浏览器测试；使用临时 SQLite / uploads、主机局域网 IP、独立 PID 生命周期；要求 MapTiler 只读可用，不 mock / route.fulfill / localStorage。

仅后端：

```sh
pnpm dev:server
pnpm build:server
cd apps/server && pnpm exec vitest run
```

精确运行单个测试文件：

```sh
cd apps/server
pnpm exec vitest run test/pm-state-audit.test.ts
pnpm exec vitest run test/pm-image-access.test.ts
```

注意：`pnpm --filter @terralens/server test -- <file>` 在当前 pnpm/Vitest 组合下可能透传为全量；单文件使用 `exec vitest run <file>`。

数据库迁移：

```sh
pnpm db:generate    # 修改 apps/server/src/db/schema.ts 后生成 SQL
pnpm db:check
```

后端启动时自动执行 `apps/server/drizzle` 迁移。环境变量示例见根 `.env.example`；后端自动读取仓库根 `.env`，生产路径建议使用绝对路径。局域网 HTTP 保持 `COOKIE_SECURE=false`，HTTPS 终止后再开启。

JSON Schema：

```sh
pnpm schemas
```

修改 contracts 后必须重新构建、生成 schema、运行 typecheck 与后端测试，并同步 `docs/api.md`。

## E2E 与验收

- `pnpm test:e2e` 默认使用 `E2E_PORT=3310`、自动选择主机非回环 IPv4（可用 `E2E_HOST` 覆盖）；浏览器通过 LAN IP 访问生产 Node。
- 测试运行时 Node 绑定 `0.0.0.0`，浏览器只请求同源 `/map-tiles`，不直接访问 3650；MapTiler 仅只读预检。
- 临时 DB / uploads 与 Node PID 由 `tests/e2e/global-setup.ts` 创建并在 teardown 精确清理；不按端口杀进程，不影响 3100 / 5175 / MapTiler / 原型。
- 截图与日志写入 ignored 的 `test-results/`；trace 默认 off，避免 Key 进入轨迹。
- 浏览器手机视口是工程验证，不等同实体手机扫码、现场投影仪或 WGS84 地标肉眼校准；这些是现场复核建议，不是 MVP 阻塞项。
- 验收逐项状态与证据见 `docs/acceptance.md`；未覆盖项必须标“部分通过 / 未覆盖”，不得写成通过。
- 本轮浏览器 E2E 由用户授权测试负责人执行；测试已冻结，后续回归由授权执行者统一安排。

地图与生产验证：

- 生产单 Node 提供 SPA、`/api`、`/maps/`、`/map-tiles`、图片与 SSE。
- `/map-tiles` 只代理 MapTiler `china-2020` XYZ 瓦片；`/admin` 明确 404。
- 局域网手机通过主机 IP 访问同一 Node，不使用手机自身 `localhost`。
- 不启动或重启 MapTiler；只按 `infrastructure/maptiler/README.md` 读取现有服务信息。
