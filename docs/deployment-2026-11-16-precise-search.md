# 2026-11-16 精确搜索（Photon 联网）：提交与部署记录

## 1. 授权与范围

- 用户在本轮开始前明确授权：**直接实现、测试、`git commit`、部署当前本机正式站点**；PM 只做只读复核。本轮不 `push`。
- 本轮功能提交 **`e82df96`**（`feat(room): 新增可选精确搜索与 Photon 联网视野定位`），只含精确搜索 / 城市搜索迭代文件。
- 仓库中更早窗口未提交的改动（市界 / 市名地图样式、图片预览 / 页面内全屏、共享文档的基线 / 第 17–18 节）**全部保留在工作区，未被 stage、未被丢弃**。
- 会话期间工作区出现另一组未提交的 `roomDisplayName` 契约改动（`packages/contracts/src/{common,session,events,registry}.ts`）。该组改动不属于本轮，**未提交、未部署**；为完成构建曾临时保存并还原，最终按原样留在工作区。
- 不做业务写入验收、不跑浏览器 / Playwright（`tests/e2e` 已冻结）、不启动或重启 MapTiler、不改 `pre-test-mapcn`。

## 2. 提交内容

- 契约：`RoomSettings.enablePreciseSearch`、`UpdateRoomSettingsRequest.enablePreciseSearch`、`DEFAULT_ROOM_SETTINGS`；11 个 `json-schema/*.json` 重新生成（共 55 个）。
- 服务端：`normalizeRoomSettings`（旧数据 `false`、保留已有 city、`precise => city`）、`mergeSettings` 联动（矛盾以 `precise=true` 为准；关 city 且无显式 `precise=true` 时 precise 一并关闭；只关 precise 保留 city）、`validateSettings`、路由原始 JSON 严格布尔校验；无 SQL 迁移。
- 前端：`RoomSettings` / `SessionInfo` 一对一映射；设置卡“允许城市搜索 / 允许精确搜索”联动；`shouldEnablePreciseSearch` 入口条件；`LocationPicker` 透传精确模式与切题重置信号；新增 `lib/photon-search.ts` 与面板精确模式（本地城市 + Photon 合并、400ms 防抖、AbortController + 6 秒超时、迟到隔离、失败保留本地、仅 `flyTo` 9.6 / 14 级）。
- 文档：`docs/adr/2026-11-16-precise-search.md`、`docs/{api,data-model,acceptance,product-requirements,technical-design}.md`、`AGENTS.md`。
- 共享文件（`AGENTS.md`、`docs/{acceptance,product-requirements,technical-design}.md`、`location-picker.tsx`、`player-question-view.tsx`）以 `git hash-object` + `git update-index --cacheinfo` 只写入“HEAD + 本轮 hunks”的 blob；工作区保留全部未提交内容。
- 提交内**不含**地图样式、`index.css`、预览浮层、全屏模块、其他窗口的部署记录；无凭据 / 环境文件 / 数据库 / 构建产物 / 截图 / trace。

## 3. 提交前验证（真实运行，clean 契约源码）

| 命令 | 真实 exit | 结果 |
| --- | --- | --- |
| `pnpm build:contracts` | 0 | contracts 构建通过 |
| `pnpm schemas` | 0 | 55 个 JSON Schema 生成成功 |
| `pnpm typecheck` | 0 | contracts + web + server 全通过 |
| `pnpm test:server` | 0 | **17 files / 87 tests passed** |
| `pnpm test:web` | 0 | **17 files / 102 tests passed** |
| `pnpm build` | 0 | contracts → web → server；`index-BBBc4n_d.js` 864,968 B |
| Photon 一次性只读探针 | 0 | `GET /api/?q=西湖&limit=2&lang=default` HTTP 200、798 B（不参与构建） |

逐项断言见 `docs/acceptance.md` 第 20 节。

## 4. 部署前运行拓扑（实际核实）

| 项 | 值 |
| --- | --- |
| 部署前 PID | **13468**（父 1），`<NODE_BIN> <PROJECT_ROOT>/apps/server/dist/index.js` |
| 部署前 release | `data/releases/20261116-231150/{web,maps}` |
| 服务配置 | `NODE_ENV=production HOST=0.0.0.0 PORT=3000 MAPTILER_ORIGIN=http://127.0.0.1:3650 COOKIE_SECURE=false DATABASE_PATH=<PROJECT_ROOT>/data/terralens.sqlite STORAGE_DIR=<PROJECT_ROOT>/data/uploads` |
| 网络 | LAN `<LAN_IP>:3000`；Tailscale `<TAILSCALE_IP>:3000` |

## 5. 新 release

路径 `data/releases/20261116-233622/`（`web/` = `apps/web/dist`，`diff -rq` 无差异；`maps/` 直接取自已上线 release `20261116-231150`）：

| 文件 | 大小 | sha256 |
| --- | --- | --- |
| `web/index.html` | 972 B | `bca4467f3791abb766afb672b6db57e95843dc7b1d1234b574f74b788363f26e` |
| `web/assets/index-BBBc4n_d.js` | 864,968 B | `a14b7ff741d9e0182204af79c600f20d6c7f4d60453a557594d5a1de9df966e2` |
| `web/assets/index-yke31ntE.css` | 137,150 B | `09a33a0c55552c69f16e2831595e0bafe9cb20ecf84138d6b8aa9115ae5e8893` |
| `web/assets/maplibre-gl-BJqcOGhp.js` | 1,105,113 B | `cb29bda79d48888b5668ccb70b4efb0c1dbe3524649da0ee2f91c0cf4d2976f7` |
| `maps/maptiler-light-zh.json` | — | `4c699d327c9ddd44eb056a8e98c8f149a4cab308915803b358c457856af60b2d` |
| `maps/maptiler-dark-zh.json` | — | `9761dcb1ef1d892b04c21b1f7dd2c15dc52b9df7f31d4383e3101124f070dbf7` |
| `maps/china-provinces.geojson` | — | `99adfeded5223848bbe37a0a12f8023e11ee12161c7800521c27db42fdeac275` |

- 三个 `maps/` 文件 sha256 与线上 `20261116-231150` 完全相同 → 已上线的市界 / 城市名样式**未回滚、未变更**。
- `web/` bundle 同时命中本轮与已上线基线 marker：`enablePreciseSearch`、`photon.komoot.io`、`允许精确搜索`、`允许城市搜索`、`查看大图`、`退出地图全屏`。

## 6. 切换

1. 确认 3000 监听者为 PID 13468 后 `kill -INT 13468`；进程正常退出、端口释放，未按端口杀进程。
2. 沿用原 node 绝对路径、仓库根 cwd 与原配置，仅把 `WEB_DIST_DIR` / `MAPS_DIR` 指向 `data/releases/20261116-233622`。
3. 新 PID **19844**（父进程 1）；日志 `data/deploy-logs/server-20261116-233622.log` 无 `level:40`（warn）/ `level:50`（error）。
4. 未删除 / 未修改 `data/terralens.sqlite`（mtime 仍为部署前 23:13:16）与 `data/uploads`。

## 7. 部署后只读检查（全部通过）

| 检查 | 结果 |
| --- | --- |
| `/api/health` 回环 / LAN `<LAN_IP>` / Tailscale `<TAILSCALE_IP>` | 200 / 200 / 200 |
| `/` 三个地址 | 200，均引用 `/assets/index-BBBc4n_d.js` + `/assets/index-yke31ntE.css` |
| 线上 JS / CSS sha256 | 与 release **逐字节一致**（`a14b7ff7…` / `09a33a0c…`） |
| 线上 bundle feature marker | `enablePreciseSearch` / `photon.komoot.io` / `允许精确搜索` / `允许城市搜索` / `查看大图` / `退出地图全屏` 均命中 |
| `/admin` | 404 |
| **新后端代码已生效**（只读探针，无写入） | `PATCH /api/rooms/000000/settings` + `{"enablePreciseSearch":"true"}` → 400 `validation_error`「enablePreciseSearch 必须是布尔值。」；合法 `{"enablePreciseSearch":true}` 对不存在房间 → 404 `room_not_found`（未创建 / 未修改任何数据） |
| 运行日志 | 无 warn / error |

## 8. 未覆盖与回滚

- 未跑浏览器 / Playwright 流程；未做实体手机上 Photon 跨域、弱网 6 秒超时、面板滚动、输入法组词与页面内全屏层级的视觉 / 触摸验收。
- 未做业务写入验收（未建房、未改设置、未提交答案）；未启动 / 重启 MapTiler；未修改 `pre-test-mapcn`。
- Photon 为公共第三方服务，不保证请求量、可用性或结果准确性；失败路径仅由前端提示并保留本地城市候选。
- 回滚：把 `WEB_DIST_DIR` / `MAPS_DIR` 指回 `data/releases/20261116-231150/{web,maps}` 并精确重启当前 node（PID 19844）即回到本轮之前状态；本轮 DB 与 uploads 未变更。
