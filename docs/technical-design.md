# TerraLens MVP 技术方案

更新日期：2026-11-14。本文记录已实现的技术方向、默认玩法与关键边界。精确接口见 [HTTP / SSE 接口说明](./api.md)，决策细节见 [ADR](./adr)。

## 工程选型

| 部分 | 选型（已锁定） |
| --- | --- |
| 语言与仓库 | TypeScript 5.9.3、Node.js >= 22.12、pnpm 12 workspace |
| 前端 | React 19、Vite 8、React Router 7 |
| UI | Tailwind CSS 4、shadcn/ui、mapcn / MapLibre GL |
| 地图 | mapcn、MapLibre GL、自建 MapTiler Server（china-2020 矢量瓦片） |
| 后端 | 单实例 Node.js、Fastify 5.12.8、`@fastify/cookie` 11.1.5 |
| 数据库 | SQLite、better-sqlite3 13.1.1、Drizzle ORM 0.45.4、SQL 迁移 |
| 接口与同步 | HTTP + SSE；TypeBox 0.34 契约、JSON Schema、`API_PATHS` |
| 图片 | exifr 7.1.3 提取 GPS，sharp 0.35.5 自动旋转 / 生成 WebP / 移除 EXIF |
| 生产静态 | `@fastify/static` 10.1.11：SPA、`/maps/`、严格 `/map-tiles` 代理 |
| 测试 | Vitest 4.1.12（后端集成 / 状态边界 / 图片权限 / SSE）、Playwright 1.65.1（`tests/e2e` 真实浏览器） |

```text
apps/
  server/              # API、权限、业务、SSE、图片、静态资源、地图代理
  web/                 # 首页、房间准备、主持人、玩家与历史结果
packages/
  contracts/           # 请求/响应/事件类型、JSON Schema、API_PATHS
docs/
  api.md               # 实际接口说明
  adr/                 # 架构与实现决策
```

共享对外契约，不直接暴露数据库行类型；玩家 DTO 不包含正确答案、`notes`、其他玩家坐标。`pre-test-mapcn/` 保留为探索原型，不覆盖或升级为正式应用。

## 模块边界

| 模块 | 职责 |
| --- | --- |
| 玩家 | 浏览器身份、恢复身份、昵称、本人最后提交 |
| 房间 | 六位数字房间号、管理 Key、设置、有序选题、复制房间 |
| 题目与图片 | 上传、GPS 提取、description（可选地点简介，支持 Markdown，仅答案阶段展示）/ notes、内容编辑、empty/draft/ready |
| 赛次与游戏推进 | 创建、加入、开始、截止、结束本题、下一题、恢复运行 |
| 作答与评分 | 提交与修改、本人提交恢复、距离评分、结算 |
| 成绩 | 本题结果、总分、排名、历史查询 |
| 生产入口 | SPA、API、图片、SSE、`/maps/`、`/map-tiles` |

模块在同一进程内协作，不引入微服务、Redis、消息队列、Guest 或 Round。

## 房间、身份与赛次流程

任何人都可从首页创建房间，无全局管理员。系统生成随机六位数字字符串作为房间号（保留前导零、唯一）和不可猜测的管理 Key；二维码只含房间号加入链接，不含 Key。

- 玩家身份：`tl_player` HttpOnly Cookie，30 天；服务端保存 token 摘要，不信任客户端玩家 ID。
- 管理会话：`tl_admin` HttpOnly Cookie，7 天；管理 Key 按原值唯一保存，可在管理页由该房间管理会话再次查看；旧数据仅有摘要时兼容验证并补录原值；MVP 无轮换。
- 管理权限按房间生效：同房间管理 Cookie 不能加入 / 提交或进入排名；同一浏览器在**其他房间**可作为玩家。管理登录会把同浏览器玩家从当前未结束赛次移除。
- 恢复主持人只需管理 Key：`POST /api/admin/session` 先按原值查找，旧数据回退摘要验证，命中后签发该房间管理 Cookie，响应含导航路径；Key 不进入 URL、二维码或浏览器存储。
- 查看管理 Key：`GET /api/rooms/:joinCode/admin/key` 仅允许该房间管理会话，返回 `{ managementKey: string | null }` 且 `Cache-Control: no-store`；旧房间补录前为 `null`，验证一次后显示原值。公开房间信息、SSE、链接与二维码均不含 Key。
- 房主准备题目和设置后，创建等待赛次；一房间同时最多一个未结束赛次（SQLite 部分唯一索引）。再次开赛复用房间号和 Key，新赛次从 0 分开始，历史保留。

| 当前阶段 | 触发 | 下一阶段 |
| --- | --- | --- |
| `waiting` | 房主开始，校验选题列表非空（0 题拒绝）且所选全部 ready；列表长度即题数 | 第一题 `answering` |
| `answering` | 截止时间到，或房主手动结束本题 | `question_result` |
| `question_result`，仍有题目 | 房主点击“下一题” | 下一题 `answering` |
| 最后一题 `question_result` | 房主点击“查看总成绩” | `finished` |

倒计时只存在于答题阶段。本题结果不自动推进，展示正确答案、提交玩家答案 / 距离 / 得分及未作答玩家。等待阶段允许调整设置 / 题序并同步到等待赛次；`answering` / `question_result` 锁定设置、顺序和所用题目。

统一揭题：开始 / 下一题后先进入最长 5 秒的准备期（仍属 `answering`）。服务端把 `questionStartedAt` 写成 `动作时间 + 5000ms`（复用已有列，不新增 Round / 阶段），`deadlineAt = questionStartedAt + 作答时长`。所有客户端依据该绝对时刻与校准后的服务端时间同时揭题；准备期隐藏图片 / 题干 / 地图操作，只显示准备倒计时。揭题前提交与手动结束由服务端拒绝（409 `question_not_started`）；刷新 / 重连 / 晚加入读取同一时刻，不重新等待。客户端在**渲染期**直接读 `serverClock`（不是 effect 里补写状态），激活后的首帧就是校准值，避免本地快钟设备先闪一下“已揭题”。`canEndQuestion` 只看是否已过揭题时刻、与提交人数无关；准备期视图缓存了 `false` 时，大屏到点后重新读取一次完整视图并按绝对时刻本地解禁“结束本题”，提前结束仍由服务端 409 兜底。

默认规则：

- 默认每题 60 秒，房主可配置 10–1800 秒。城市搜索与精确搜索默认关闭；开启城市搜索后玩家答题地图显示放大镜入口，入口只在已揭题且本题未结束时出现。精确搜索必定包含城市搜索，开启后同一面板在本地城市候选之外由浏览器直接查询 Photon。搜索仅 `flyTo` 移动视野并关闭面板，不写回选点 / 标记 / 提交状态。题数由房主保存的有序选题列表长度派生，没有默认题数或 1–100 上限；1 题可开始，0 题返回 409 `no_questions`。
- 开始 / 下一题后统一揭题：`questionStartedAt = now + 5s`，`deadlineAt = questionStartedAt + 时长`；准备期不计入作答时长。
- 客户端用 HTTP 往返中点估计（`serverNow + rtt/2`）校准服务端时钟，并用单调时间推进，避免本地时钟偏差 / 跳变造成揭题不同步。高 RTT 样本保留（冷启动唯一信息），客户端用轻量 `/api/health` 主动低 RTT 重采样；不确定度只作诊断，**不用于提前揭题**。`useServerEstimate` 在渲染期读取估计值，保证激活首帧即校准，不出现“先错误揭题再纠正”。
- 全部链路都很慢时中点估计有 rtt/2 量级误差（网络不对称无法用单次往返消除），不承诺绝对同步；揭题前提交 / 手动结束由服务端 409 `question_not_started` 兜底。
- 玩家选点后点击按钮直接提交，无二次确认弹窗；服务端确认成功后显示「提交成功」Toast，失败时在提交栏显示错误。截止前允许修改，以最后一次成功提交为准；刷新后 `SessionPlayerView.me.submission` 返回本人当前题最后提交。
- 搜索面板分两种模式，共用同一组件与入口：
  - **城市模式**（`enableCitySearch`）：静态清单 `apps/web/src/data/city-search-places.json`（字段 `id`、`code`、`name`、`province`、`provinceCode`、`kind`、`lon`、`lat`、`aliases`）在构建期打包，按城市名 / 省份 / 别名匹配并排序，不请求外部搜索 API。清单覆盖 297 条（293 个地级市 + 4 个直辖市），不含自治州 / 地区 / 盟 / 港澳台。
  - **精确模式**（`enablePreciseSearch`，必定同时开启城市搜索）：保留本地城市候选，并由浏览器直接 `fetch https://photon.komoot.io/api/?q=…&limit=8&lang=default`；不新增服务器代理 / 端点 / 依赖，不部署 Photon。结果映射为 `{ id, name, detail, lon, lat }`，只接受合法 WGS84 `lon` / `lat`，按坐标去重后与本地城市合并展示（远端候选带名称与简短行政区 / 街道地址）。输入防抖约 400ms，单次请求用 `AbortController` 取消并设 6 秒超时；换词、关闭面板、切题（`resetKey`）或关闭精确开关都会取消旧请求，迟到结果按请求代次丢弃；失败 / 超时保留本地城市候选并提示，关闭精确开关时不发任何 Photon 请求。
  - 中文输入法组词期间的 Enter 与方向键不会触发选择；城市结果只 `flyTo` 约 9.6 级、精确地点约 14 级，不经过 `onChange`、不写 marker、不调用提交接口。入口可见性取当前赛次 `settings.enableCitySearch` / `settings.enablePreciseSearch` 与本地“已揭题且未结束”判定，准备 / 等待 / 结果阶段均不渲染。
- 允许中途加入，从当前题参与；错过题目不补答。
- 同一浏览器刷新、重连后恢复身份与进度；SSE 断线后重新拉完整视图。
- 房主默认只主持，不参与排名；房主离线不停止计时，结算后等待房主推进。
- 超时与手动结束共用一次结算；重启只结算当前题并停留在结果。

## 评分

服务端根据标准位置和提交位置计算 WGS84 球面距离（km，Earth radius 6371.0088），评分时换算为米：

```text
d_m = 1000 × d_km
score = round(100 × e ^ (-10 × d_m / 5_650_000))
```

| 距离误差（km） | 0 | 1 | 5 | 10 | 25 | 50 | 100 | 200 | 400 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 得分 | 100 | 100 | 99 | 98 | 96 | 92 | 84 | 70 | 49 |

每题为 0–100 整数分；未作答 0 分；不考虑速度；总分为本赛次各题得分之和，同分并列（competition ranking）。评分规则版本仍为 `distance-v1`，本次为公式更正，版本字面量、API 与数据库 schema 不变；距离与得分在提交 / 修改时写入，结算不重算，新提交 / 修改使用新公式，历史得分不迁移、不重算。详见 [ADR 2026-11-16：distance-v1 米制指数公式更正](./adr/2026-11-16-distance-v1-meter-formula-correction.md)。

## HTTP 与实时同步

精确路径、请求响应、错误码见 [docs/api.md](./api.md)，路径常量见 `packages/contracts/src/paths.ts`。主要范围：

| 接口范围 | 操作 |
| --- | --- |
| 玩家会话 | `GET/PATCH /api/player` |
| 房间管理 | 创建房间、管理登录、设置、题序、复制房间、管理视图 |
| 题目与图片 | 题目 CRUD、上传图片、就绪、顺序；受权图片读取 |
| 赛次 | 创建、加入、当前视图、开始、结束本题、下一题、总成绩 |
| 作答 | 提交 / 修改当前题坐标；本人提交包含在玩家视图 |
| 成绩 | 本题结果、排名、历史列表 / 详情、SSE |

- 所有写操作服务端鉴权；管理操作要求该房间有效管理 Cookie；玩家由 Cookie 确定，不信任客户端 ID。
- 阶段动作要求 `expectedPhaseVersion`；不一致返回 409 `stale_phase_version`。可选 `Idempotency-Key` 防止重复推进 / 重复结算。
- 服务端截止时间权威；提交接口在事务内再次检查截止时间。定时器 / 启动 / 视图读取都会触发超时结算。
- SSE 事件名为 `room-state` / `heartbeat`，只发送阶段、版本、索引、人数 / 提交数等安全摘要；不包含答案、`notes`、昵称或坐标。完整视图通过 HTTP 重新拉取。
- SSE 响应 `Cache-Control: no-cache, no-transform`、`X-Accel-Buffering: no`；API JSON 默认 `Cache-Control: no-store`。

## 图片、地图与访问控制

- 上传原始二进制 JPEG / PNG / WebP，最大 15 MiB，解码像素默认上限 40,000,000。
- exifr 提取 GPS 预填；sharp 按方向旋转、最长边 2048、WebP quality 82、移除 EXIF/GPS/XMP；文件名使用资源 UUID。
- 展示图只通过 `/api/images/:id` 提供，不放在公开 uploads 静态目录。
- 图片按房间与赛次进度授权：管理端可读本房间上传 / 引用的资源；玩家在已加入赛次中读取 finished 全部、answering / question_result 当前及已结算题，未来题拒绝；等待阶段 / 未加入 / 无关房间 404。
- 复制房间共享同一 `image_assets`，不复制文件；对应房间房主均可按题目引用读取。
- 地图沿用 `pre-test-mapcn/` 与 `infrastructure/maptiler/` 验证的 OpenMapTiles 3.11 样式；GPS、选点、答案、距离统一 WGS84。
- 明暗两套样式均含市级（地级市）边界图层 `china-city-boundaries`：取 MapTiler `boundary` 图层的 `admin_level = 5`（OSM 中国地级行政区），`minzoom` 9 起显示，线宽 z9 `1` / z12 `1.3` / z14 `1.55`、透明度 0.80（暗色 0.82），始终弱于省界（1.8px / 0.85）并位于省界图层下方；瓦片 z6–z8 不含该级数据，详见 [ADR](./adr/2026-11-16-city-boundary-layer.md)。
- 城市名称分两层，均在市界 / 省界之上、省名之下：
  - `city-labels-major`（主要城市优先）：`class = city` + `has rank` + `rank <= 8` + 名称后缀排除 区/县/旗/镇/乡/村（保留「地区」），`minzoom` 6、无 `maxzoom`、`text-allow-overlap: false`、`symbol-sort-key = coalesce(rank, 20)`、字号 10→15。
  - `city-labels-secondary`（其他城市兜底）：filter 为 **major 在 `class = city` 内的精确补集**（`["all", ["==", ["get","class"], "city"], ["!", <major filter>]]`），覆盖 `rank > 8`、`rank` 缺失与被后缀规则筛掉的 city，`minzoom` 8、无 `maxzoom`、`text-allow-overlap: false`、`symbol-sort-key = coalesce(rank, 20)`、字号 9→12（更小）、halo 1.3。
  - 互斥与优先级：两层 filter 互为补集，同一城市不会出现两个标签；数组中 `city-labels-secondary` 在 `city-labels-major` **之前**，MapLibre 符号避让由上到下处理，故 major 先占位、secondary 让位。
  - 限制：`place.rank` 是重要性而非行政级别，后缀规则只是近似，因此文档只称「主要城市 / 其他城市」；不使用 `rank` 作硬性级别阈值而丢弃 `rank > 8` 的真实地级市（如黄冈、鄂州），也不声称数据能精确区分地级市。
- 前端样式由 `apps/web/src/lib/map-styles.ts` **静态 import** `apps/web/public/maps/*.json` 后注入 `openmaptiles` 源，运行时不再请求 `/maps/*.json`。因此改样式必须 `pnpm build:web` 重建 bundle 并重新发布 `web/` 与 `maps/` 两个目录；只更新 `/maps` 或只核对 `/maps` 不能证明线上生效。全部地图入口（题目编辑、玩家作答、结果 / 历史）共用 `LocationPicker`，无第二套样式引用。
- 生产 Node 提供同源 `/map-tiles/:z/:x/:y` → `${MAPTILER_ORIGIN}/api/tiles/china-2020/...`，严格只代理 XYZ 瓦片；不代理 `tiles.json`、许可证或 `/admin`。`/maps/` 提供样式与 GeoJSON。

## 部署与配置

单 Node 生产提供：SPA 构建产物与深链 fallback、API、受权图片、SSE、`/maps/`、`/map-tiles`。静态 fallback 不吞 `/api`、`/map-tiles`、`/maps`、`/admin`；`/admin` 明确 404。

关键环境变量：

- `HOST=0.0.0.0`、`PORT=3000`；局域网手机通过主机 IP 访问同源。
- `DATABASE_PATH`、`STORAGE_DIR`：SQLite 与图片持久化。
- `WEB_DIST_DIR`、`MAPS_DIR`：前端产物与 `/maps/` 静态资源。
- `MAPTILER_ORIGIN`：服务端读取 MapTiler 的地址；浏览器不直接访问。
- `COOKIE_SECURE`：局域网 HTTP 默认 false；HTTPS 终止后设 true。
- `MAX_IMAGE_PIXELS`、`DEADLINE_TIMER_ENABLED`、`DEADLINE_TICK_MS`、`LOG_LEVEL`。

根命令：

```sh
pnpm install
pnpm dev
pnpm build
pnpm start
pnpm typecheck
pnpm test:server
```

MapTiler 容器由 `infrastructure/maptiler` 独立管理，本应用只读取；不启动、重启或部署外部服务。

## 验证重点

已覆盖：

- 评分边界、答案修改与超时、手动 / 计时结算竞争、版本 / 幂等键。
- 权限和答案可见性、房间级 host 作用域、跨房间玩家。
- 多赛次隔离、零作答排名、历史当前内容与固化分数。
- 刷新恢复本人提交、SSE 真实连接、重启恢复。
- 图片 GPS / 去 EXIF / 格式 / 大小 / 像素上限与图片授权。
- 生产 SPA 深链、`/maps/`、严格 `/map-tiles`、`/admin` 404、上游失败。
- 配置页 / 玩法端到端由 `pnpm test:e2e` 在真实浏览器运行；不以 mock 测试代替。最新逐项状态见 `docs/acceptance.md`。

## 剩余事项

- Key 轮换、管理登录限流 / 公网防护。
- 房间容量上限、取消等待赛次管理操作。
- 孤儿图片清理、数据保留 / 删除策略。
- 历史中曾以玩家身份参赛的房主是否追溯移除；当前不重写已结束历史。
- 完全自托管 glyphs / 字体；当前样式仍引用远程 CARTO 字体。
- 反代部署时的 SSE 缓冲 / 压缩配置需按实际环境验收。

## 玩家端交互：图片预览与地图页面内全屏（2026-11-16）

本节追加于文末，不改动上文既有内容；决策细节见 [ADR](./adr/2026-11-16-image-preview-and-map-fullscreen.md)。

- **图片预览浮层**：`apps/web/src/components/room/image-lightbox.tsx` 复用既有 Radix Dialog（`components/ui/dialog.tsx`）渲染视口级浮层，不新增依赖、不复用之外的请求（只渲染已授权的 `question.imageUrl`）。入口只在玩家视图 `!preparing` 分支渲染，准备期不存在任何入口，浮层 `open` 同时受 `previewOpen && !preparing` 约束；`question.id` 变化或进入准备期都会关闭浮层，`src` / `open` 变化会重置缩放与平移。缩放 1–4 倍，支持按钮（放大 / 缩小 / 重置 / 关闭）、键盘（`+` / `-` / `0` / 方向键 / Escape）、单指拖动平移、双指 Pointer Events 捏合缩放；平移按 `object-contain` 实际渲染尺寸 clamp。内边距同时归零基础 Dialog 的 `p-5` 与 `sm:p-6`（`p-0 sm:p-0`），工具栏与舞台各自叠加 `env(safe-area-inset-*)`，小屏工具栏 `flex-wrap` 换行。浮层不写入任何业务状态，计时、提交与图片授权规则不变。
- **地图页面内全屏**：`apps/web/src/components/map/use-map-fullscreen.ts` 把 `LocationPicker` 根容器切换为 `.map-fullscreen`（`index.css`：`position: fixed; inset: 0; 100vw × 100dvh; z-index: 90; env(safe-area-inset-*)` 内边距），不调用原生 Fullscreen API（移动端对普通元素的原生全屏支持各不相同，原实现既无特性探测也未处理拒绝，点了没反应）。`<Map>` 不卸载，MapLibre 实例与选点 / 缩放 / 平移状态保留；进入前沿祖先链临时解除会创建 `fixed` 包含块与裁切的属性——`transform`、独立 `translate` / `rotate` / `scale`（Tailwind 4 的 `-translate-x-1/2` 走 `translate` 属性）、`filter`、`perspective`、`contain`、`will-change`、非 `visible` 的 `overflow`——退出时逐条还原；`html` / `body` 加 `overflow: hidden`，iOS 额外用 `position: fixed; top: -scrollY` 锁滚动并在退出时恢复滚动位置；Escape 在 `window` 捕获阶段处理，只退出全屏、不会冒泡关闭外层弹窗；进入（立即 + 0/120/320ms）与退出都会通知 `map.resize()`，`window.resize` / `orientationchange` / `visualViewport.resize` 以 50ms 合并触发。容器内绝对定位叠层（全屏按钮、提示、坐标）自己叠加 `env(safe-area-inset-*)`，不依赖父容器 padding。
- **控件与选点**：全屏按钮位于地图容器内、`Map` 之外（地图未加载也可用），`aria-pressed` 与中文 `aria-label` 随状态变化，`click` 与 `pointerdown` 都 `stopPropagation`；MapLibre 的点击选点监听挂在 canvas 容器上，因此控件点击不会落点。mapcn `MapControls` 的原生全屏按钮在 `LocationPicker` 中不再使用，`components/ui/map.tsx` 保持安装版本不被覆盖。

## 准备页题目测试（仅本地，2026-11-17）

本节追加于文末，不改动上文既有内容；决策细节见 [ADR](./adr/2026-11-17-question-test-dialog.md)。不新增接口、不改契约、不写数据库。

- **入口与可用性**：`apps/web/src/components/room/question-list.tsx` 每题新增文字按钮「测试」（`FlaskConical` + 文本），在 `apps/web/src/routes/manage-page.tsx` 打开 `QuestionTestDialog`。`apps/web/src/lib/question-test.ts` 的 `questionTestBlocker(question)` 是列表与弹窗共用的纯函数：有图片且答案坐标通过 `isValidCoordinates` 即可测试，**不要求 `ready`**；否则返回禁用原因（禁用按钮包在带 `title` 的 `span` 里，禁用态也能看到原因）。测试只读，不受 `answering` / `question_result` 锁定影响。
- **评分镜像**：`apps/web/src/lib/scoring.ts` 复制 `apps/server/src/lib/geo.ts` 的 distance-v1：Haversine 地球半径 6371.0088 km，`scoreForDistanceMeters = clamp(round(100 × e^(−10 × d_m / 5,650,000)), 0, 100)`；`evaluateGuess` 返回 `distanceKm`、`distanceMeters`（= km × 1000，评分实际使用值）与整数 `score`。字段映射显式注明：前端 `lon`、服务端契约 `lng`，都是 WGS84 经度。`scoring.test.ts` 直接 import 服务端 `geo.ts`，对 121 组坐标对与距离表断言距离 / 分数完全相等，公式一改两边测试同时失败。
- **正确答案常显与试玩对照**：管理界面试玩时，弹窗从打开起就显示正确答案的名称、坐标与绿色 `correct` 标记（`locationName` 常显；`description` 简介仍按结果阶段展示；`note` / `tags` 始终不出现）。`LocationPicker` 首次通过 `focus` 聚焦正确答案，便于直观对照，但选点 / 拖动只更新试答点，不自动 `fit`，避免视野反复跳动打断操作；提交后才 `fitMarkers` 一次框住正确答案与测试选点。试答点标记 id 固定为 `selection`，复用 `LocationPicker` 既有的拖动行为（拖动仍走 `onChange`，不新增手势代码）。
- **提交与展示**：本地点击「提交测试选点」调用 `evaluateGuess`，显示 `formatDistance` 距离、`formatScore` 得分，以及 `formatScoreFormula(distanceMeters, score)` 的代入文本（如 `round(100 × e^(−10 × 1,234,560 ÷ 5,650,000)) = 11 分`）。正确答案名称与坐标在选点阶段已可见，提交后补充 `LocationIntro` 简介与得分；地图生成绿色 `correct`（正确答案）与高亮 `pick`（测试选点，id 为 `selection`）两个标记，`fitMarkers` 框住两点；地图仍可平移，但不再接受新的选点（`onChange` 置空）。
- **重置与搜索**：`open` / `question.id` 变化都会清空选点、结果与 `attempt`；「重新测试」同样重置并递增 `attempt`，它也是城市搜索 `resetKey`，会取消进行中的 Photon 请求。重置后地图按 key 重建并再次聚焦正确答案，正确答案信息不消失。`enableCitySearch` / `enablePreciseSearch` 直接取房间设置，测试面板不单独保存开关；搜索仍只 `flyTo`，不写选点。测试无倒计时、无截止时间、无提交次数限制。
- **布局**：复用 `components/ui/dialog.tsx`，内容区 `max-h-[95dvh] overflow-y-auto`、头部与底部操作栏 sticky，`lg:` 以上两栏、以下单栏，手机可整页滚动；图片复用 `ImagePanel`、地图复用 `LocationPicker`，不新增依赖、不改 `components/ui/map.tsx`。


## 可配置评分参数（2026-11-17）

房间设置增加 `scoreDecayMeters`（D，整数米，1–100000000），默认 10000000。复用房间及赛次 settings JSON，无 SQL 迁移；旧值缺失按默认值读取。等待阶段可保存并同步赛次，开赛后锁定；正式提交使用赛次 D，历史分数保持冻结。房间设置包含“基本设置 / 记分测试”子 Tab，共享同一 D 草稿；测试地图选 A、B 两点并实时显示距离、得分和代入公式，修改 D 即时重算，保存后用于比赛。题目测试与结果页使用相应房间 / 赛次 D。
