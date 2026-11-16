# 2026-11-16 房间城市搜索开关：提交与部署记录

## 1. 授权与范围

- 用户在本轮开始前明确授权：**实现修复、`git commit`、部署当前本机正式站点**；PM 只做只读复核。本轮不 `push`。
- 本轮提交 `0c4fb66`（`feat(room): 新增可选城市搜索开关与 297 条离线城市清单`），只含城市搜索迭代文件；仓库中更早的其他窗口未提交改动（地图市界 / 市名、图片预览 / 页面内全屏、共享文档的基线段落）**全部保留在工作区，未被 stage、未被丢弃**。
- 不做业务写入验收、不跑浏览器 / Playwright（`tests/e2e` 已冻结）、不启动或重启 MapTiler、不改 `pre-test-mapcn`。

## 2. 本轮修复项（PM 复核提出）

| # | 问题 | 修复 |
| --- | --- | --- |
| 1 | `CitySearchControl` 的 `keydown` 在中文输入法组词期间会把 Enter 当成“确认选择”、把方向键当成候选列表导航 | `handleKeyDown` 增加 `event.nativeEvent.isComposing \|\| event.nativeEvent.keyCode === 229` 守卫，两条路径都直接放行；新增组词用例，且变异删除守卫后该用例真实失败 |
| 2 | UI 提示示例 `蓉城` 不在最终 297 条清单的 `aliases` 中（虚假示例，且暗示泛地点搜索） | 提示改为“输入城市名称，如“杭州”“盐城”；也可以输入所属省份（如“浙江”）。”，占位符改为“城市名或省份”；测试断言提示含 `杭州` / `盐城` 且**不含** `蓉城` |
| 3 | 城市搜索入口原先嵌在未提交的页面内全屏工具栏里，使本轮提交无法独立 | 在 `LocationPicker` 中把 `CitySearchControl` 渲染为**自有独立绝对定位兄弟层**（当前工作区位于全屏按钮左侧 `right: calc(env(safe-area-inset-right) + 3rem)`，不与之重叠）；提交时的 blob 以 HEAD 为底，只含城市搜索改动，**不引用** `use-map-fullscreen` / `image-lightbox` 等未提交基线 |
| 4 | 缺“已有选点与 marker 时搜索不触发 `onChange`”的回归断言 | 新增用例：已有 `value = 39.9/116.4` + 1 个 marker 时搜索并选中城市后 `onChange` 未被调用、`flyTo` 只 1 次、坐标文本与 marker 标题 / 数量不变 |

面板形态保持不变：`fixed` 视口居中 + `max-h-[calc(100dvh-2rem)]` 限高、内部可滚动、带遮罩；没有退回会被地图 `overflow` 裁掉的 `top-full` 长列表。默认 `false` 与阶段锁定语义未变。

## 3. 验证（真实运行）

| 命令 | 真实 exit | 结果 |
| --- | --- | --- |
| `pnpm test:web` | 0 | **16 files / 86 tests passed**（本轮新增 4 files / 20 例） |
| 定向 `vitest run city-search-control.test.tsx location-picker-city-search.test.tsx` | 0 | 8 例通过 |
| 变异：删除输入法守卫 | 1（预期失败） | 组词用例失败；恢复后 5 例全部通过 |
| `pnpm typecheck` | 0 | contracts + web + server 全通过 |
| `pnpm build` | 0 | contracts → web → server（23:01 生成，server `dist` 与 contracts `dist` 同批） |
| `git diff --check` | 0 | 无空白错误 |
| `pnpm test:server` | 0 | **17 files / 85 tests passed** —— 本轮实现阶段执行；此后只改前端与文档，未重跑 |

以提交内容（HEAD + 本轮 blob）单独验证：把 staged 版 `location-picker.tsx` / `player-question-view.tsx` 换入工作区后 `tsc -b` 与 4 个城市搜索测试文件 20 例全部通过，确认**提交的代码自身可编译、可测**，不依赖未提交的预览 / 全屏模块。

## 4. 提交范围

- 44 个文件：契约 `packages/contracts/src/{common,room}.ts` + 11 个 `json-schema/*.json`；服务端 `routes/rooms.ts`、`services/room.service.ts`、`test/{room-city-search,auth,helpers,question-count-derived}`；前端 `lib/{city-search,city-search-data,api/types,api/http-api}` 与 4 个组件 / 测试、`components/map/{city-search-control,city-search-fly-to}`、`data/city-search-places.json`；`scripts/generate-city-search-places.mjs`；文档 `docs/api.md`、`docs/data-model.md`、`docs/adr/2026-11-16-room-city-search.md`、`docs/data/city-search-places.md`、`docs/{README,acceptance,product-requirements,technical-design}.md`、`AGENTS.md`。
- 共享文档与两个前端文件按 hunk 精确 stage：`location-picker.tsx`、`player-question-view.tsx`、`AGENTS.md`、`docs/{acceptance,product-requirements,technical-design}.md` 以 `git hash-object` + `git update-index --cacheinfo` 写入仅含本轮改动的 blob，工作区保留全部未提交内容。
- 提交内不含地图样式、`index.css`、预览浮层、全屏模块、其他窗口的部署记录；无凭据 / 环境文件 / 数据库 / 构建产物 / 截图 / trace。

## 5. 部署前运行拓扑（实际核实）

| 项 | 值 |
| --- | --- |
| 部署前 PID | **83210**（父 1），`<NODE_BIN> <PROJECT_ROOT>/apps/server/dist/index.js` |
| 部署前 release | `data/releases/20261116-205041/{web,maps}` |
| 服务配置 | `NODE_ENV=production HOST=0.0.0.0 PORT=3000 MAPTILER_ORIGIN=http://127.0.0.1:3650 COOKIE_SECURE=false DATABASE_PATH=<PROJECT_ROOT>/data/terralens.sqlite STORAGE_DIR=<PROJECT_ROOT>/data/uploads` |
| 网络 | LAN `<LAN_IP>:3000`；Tailscale `<TAILSCALE_IP>:3000`（同一 Node 监听 `*:3000`） |

## 6. 新 release

路径 `data/releases/20261116-230144/`（`web/` = `apps/web/dist`，`maps/` = `apps/web/public/maps`；`diff -rq` 双向无差异）：

| 文件 | 大小 | sha256 |
| --- | --- | --- |
| `web/index.html` | — | `e72db89a5972379b1419da161f7e4e6b275352375b8e92b4171a244e04aa5072` |
| `web/assets/index-DhwbFKkW.js` | 858,966 B | `1f9d6b8f8e2bd65358ba9a41d55299601c690a2a24a43ed9e502bb1ac67bddb5` |
| `web/assets/index-C8MXC4l_.css` | 137,064 B | `435b17ea6ad1b2f5079f66c7f0ff3777050111ba1d01029c3090e2d0308f0958` |
| `web/assets/maplibre-gl-BJqcOGhp.js` | 1,105,113 B | `cb29bda79d48888b5668ccb70b4efb0c1dbe3524649da0ee2f91c0cf4d2976f7` |
| `maps/maptiler-light-zh.json` | — | `4c699d327c9ddd44eb056a8e98c8f149a4cab308915803b358c457856af60b2d` |
| `maps/maptiler-dark-zh.json` | — | `9761dcb1ef1d892b04c21b1f7dd2c15dc52b9df7f31d4383e3101124f070dbf7` |
| `maps/china-provinces.geojson` | — | `99adfeded5223848bbe37a0a12f8023e11ee12161c7800521c27db42fdeac275` |

- 三个 `maps/` 文件 sha256 与线上 `20261116-205041` 完全相同 → 已上线的市级边界 / 城市名样式**未回滚**。
- `web/` bundle 同时命中本轮与基线 marker：`搜索城市`、`输入城市名称`、`enableCitySearch`、`盐城市`、`查看大图`、`退出地图全屏`；CSS 命中 `.map-fullscreen`。

## 7. 切换

1. `kill -INT 83210`（先确认 3000 监听者即该 PID）；进程约 250ms 内正常退出，端口释放。未按端口杀进程、未删 DB / uploads、未改动 `data/terralens.sqlite*` 与 `data/uploads`。
2. 首次尝试用 `nohup setsid …` 启动失败：macOS 无 `setsid`（日志 `nohup: setsid: No such file or directory`，未产生进程、未影响端口）。随后改用 `nohup env … node … &` 启动成功。
3. 沿用原 node 绝对路径、仓库根 cwd 与原配置，仅把 `WEB_DIST_DIR` / `MAPS_DIR` 指向 `data/releases/20261116-230144`。
4. 新 PID **10087**；启动包装 shell 已单独 `kill -TERM`（不向子进程转发），node 父进程现为 1，与既有拓扑一致；日志 `data/deploy-logs/server-20261116-230144.log` 无 `level:50`（error）与 `level:40`（warn）。

## 8. 部署后只读检查（全部通过）

| 检查 | 结果 |
| --- | --- |
| `/api/health` 回环 / LAN `<LAN_IP>` / Tailscale `<TAILSCALE_IP>` | 200 / 200 / 200 |
| `/` 三个地址 | 200，均引用 `/assets/index-DhwbFKkW.js` + `/assets/index-C8MXC4l_.css` |
| 线上 `/assets/index-DhwbFKkW.js`、`index-C8MXC4l_.css`、`maplibre-gl-BJqcOGhp.js` | sha256 与 release **逐字节一致**（`1f9d6b8f…` / `435b17ea…` / `cb29bda7…`） |
| 线上 bundle feature marker | `搜索城市` / `输入城市名称` / `enableCitySearch` / `盐城市` / `退出地图全屏` / `查看大图` 均命中 |
| SPA 深链 `/room/123456`、`/join/123456`、`/manage/123456`（`Accept: text/html`） | 200，返回同一 index.html；无 `Accept` 时 404 属既有 notFound 行为 |
| `/maps/{maptiler-light-zh,maptiler-dark-zh}.json`、`china-provinces.geojson` | 200，sha256 与 release 一致 |
| `/admin` | 404 |
| **新后端代码已生效**（只读探针，无写入） | `PATCH /api/rooms/000000/settings` + `{"enableCitySearch":"true"}` → 400 `validation_error`「enableCitySearch 必须是布尔值。」（该消息只存在于本轮代码）；`{}` → 404 `room_not_found`（房间不存在，未创建/未修改任何数据） |

## 9. 未覆盖与回滚

- 未跑浏览器 / Playwright 流程；未做实体手机上放大镜入口、面板滚动、候选触摸滚动、页面内全屏层级的视觉与触摸验收；未做真机中文输入法组词验收（仅 jsdom 断言 `isComposing` / `keyCode 229`）。
- 未做业务写入验收（未建房、未改设置、未提交答案）；未启动 / 重启 MapTiler（仅只读读取 `/maps` 产物）。
- 回滚：把 `WEB_DIST_DIR` / `MAPS_DIR` 指回 `data/releases/20261116-205041/{web,maps}` 并精确重启当前 node（PID 10087）即回到本轮之前状态；本轮 DB 与 uploads 未变更（未新增表、未写业务数据）。
