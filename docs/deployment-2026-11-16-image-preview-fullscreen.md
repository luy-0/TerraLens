# 2026-11-16 图片预览浮层与地图页面内全屏：PM 验收修复 + 部署记录

## 1. 授权与范围

- 用户在本轮开始前明确：**开发完成后直接部署当前本机正式站点**；本轮只做 PM 只读复核提出的三项细节修复 + 定向验证 + 部署。
- 不做业务写入验收、不跑浏览器 / Playwright（`tests/e2e` 已冻结，本轮未改未跑）、不启动或重启 MapTiler、不 `git commit` / `push`。
- 不改 `packages/contracts`、`apps/server`、`docs/api.md`；不覆盖地图样式与其他会话的并行改动（`apps/web/public/maps/*.json` 保持 20:44 的当前状态）。

## 2. PM 复核提出的三项修复（本轮实际改动）

| # | 问题 | 修复 |
| --- | --- | --- |
| 1 | `use-map-fullscreen.ts` 的 `normalizeAncestors` 只处理 `transform`，漏掉 Tailwind 4 的独立 `translate` / `rotate` / `scale`（同样创建 `fixed` 包含块） | 改为声明式中性值表 `ANCESTOR_NEUTRAL_PROPERTIES`（`transform` / `translate` / `rotate` / `scale` / `filter` / `perspective` / `contain` / `will-change` / `overflow`），按 `getComputedStyle().getPropertyValue()` 逐项判定，进入置中性值、退出按保存的内联值与优先级还原；删掉旧的未使用属性清单注释 |
| 2 | 图片浮层 `DialogContent` 基础类含 `p-5 sm:p-6`，原 `p-0` 在桌面断点仍被覆盖；工具栏 / 舞台缺安全区域，小屏可能溢出 | 显式 `p-0 sm:p-0`（`cn()` 的 tailwind-merge 会真正移除冲突的 `p-5` / `sm:p-6`）；工具栏与舞台各自叠加 `env(safe-area-inset-*)`，工具栏加 `flex-wrap` + 标题 `basis-40`，≤320px 时操作栏折成两行 |
| 3 | 地图全屏容器内的全屏按钮、提示、坐标用绝对定位，只靠父 padding 会被刘海 / Home 指示条遮住（绝对定位包含块是 padding box，padding 不平移子元素） | 三处叠层改为 `top/right/bottom/left: calc(env(safe-area-inset-*) + …)` 的真实偏移 |

文档同步：ADR `2026-11-16-image-preview-and-map-fullscreen.md` 去掉“iOS 普通 `div` 全部不支持原生全屏 / 原生全屏必被祖先裁切”的绝对表述，改为“移动端支持情况各异且原实现未做探测与拒绝处理，页面内全屏需要处理祖先包含块”，并把“不新增任何请求”改为“复用已授权 URL、不新增接口”；`docs/technical-design.md` 同步属性清单与安全区域事实。

## 3. 验证（真实运行，日志 `<LOCAL_TEMP_PATH>`）

| 命令 | 日志 / exit 文件 | 真实 exit | 结果 |
| --- | --- | --- | --- |
| `cd apps/web && pnpm exec vitest run src/components/map/use-map-fullscreen.test.tsx` | 终端（定向） | 0 | 5 项通过 |
| `cd apps/web && pnpm exec vitest run src/components/room/image-lightbox.test.tsx` | 终端（定向） | 0 | 7 项通过 |
| `pnpm test:web` | `test-web.log` / `test-web.exit` | 0 | **12 files / 66 tests passed** |
| `pnpm typecheck` | `typecheck.log` / `typecheck.exit` | 0 | contracts + web + server |
| `pnpm build` | `build.log` / `build.exit` | 0 | contracts → web → server |
| `git diff --check` | `diff-check.log` / `diff-check.exit` | 0 | 无空白错误 |
| 变异：删掉 `["translate","none"]` | `mutation-translate.log` / `mutation-translate.exit` | 1（预期失败） | 全屏测试 1 项失败，证明新增断言真实覆盖；恢复后 5 项通过 |

新增 / 变更断言：

- `use-map-fullscreen.test.tsx`：模拟 Tailwind 4 弹窗祖先（同时带 `transform`、`translate`、`rotate`、`scale`、`overflow: hidden`），进入全屏后四类断言分别为 `none` / `none` / `none` / `none`、`overflow` 为 `visible`；Escape 退出后逐项还原为原内联值（`translate(-50%, -50%)`、`-50% -50%`、`1deg`、`1.02`、`hidden`）。
- `image-lightbox.test.tsx`：新增“浮层铺满视口并自带 safe-area 与可换行工具栏”一项，断言 `DialogContent` 类含 `p-0` / `sm:p-0` 且 **不含** `p-5` / `sm:p-6`（证明 tailwind-merge 真的消除了桌面覆盖），`h-[100dvh]` / `w-screen`，工具栏 `flex-wrap` + `env(safe-area-inset-top/left/right)`，舞台含 `env(safe-area-inset-bottom/left/right)`。

产物核对（构建期）：

- `apps/web/dist/assets/index-h_PndJtz.js` 792,710 B，sha256 `4ae1125eb5c41cf84a14199643e4c24b0e08e6d6066b5879943a6def9bdd3758`，含中性值表 `[[`transform`,`none`],[`translate`,`none`]…]`、`env(safe-area-inset-top)_+_0.5rem`、`sm:p-0`、`图片缩放与平移区域`、`退出地图全屏`、`查看大图`。
- `apps/web/dist/assets/index-CL1f8mwq.css` 134,750 B，sha256 `4a901d944ef7412d28a1c51a45e475d3dd818d590c378154d1c0b23bbdd02b35`，含 `.map-fullscreen`、`env(safe-area-inset-bottom)`、`sm\:p-0`。
- `apps/web/dist/maps/*` 与 `apps/web/public/maps/*` 逐文件 sha256 一致（含另一会话的 `city-labels-secondary` 改动，未回滚）。

## 4. 部署前运行拓扑（实际核实）

| 项 | 值 |
| --- | --- |
| 部署前 PID | **80907**（父 1），`<NODE_BIN> <PROJECT_ROOT>/apps/server/dist/index.js`，cwd 仓库根 |
| 部署前 release | `data/releases/20261116-204459/{web,maps}`（另一会话 20:44 部署，已含第一轮浮层 / 全屏代码） |
| 服务配置 | `NODE_ENV=production HOST=0.0.0.0 PORT=3000 MAPTILER_ORIGIN=http://127.0.0.1:3650 COOKIE_SECURE=false DATABASE_PATH=<PROJECT_ROOT>/data/terralens.sqlite STORAGE_DIR=<PROJECT_ROOT>/data/uploads` |
| 网络 | LAN `<LAN_IP>:3000`；Tailscale `<TAILSCALE_IP>:3000`（同一 Node 监听 `*:3000`） |
| 现场状态 | 重启前有真实房间客户端（`<LAN_IP>`）在请求 `/map-tiles` 与 `/api/rooms/<ROOM_CODE>/*`；重启中断数秒，客户端自动重连 |

## 5. 新 release

路径 `data/releases/20261116-205041/`（`web/` = `apps/web/dist`，`maps/` = `apps/web/public/maps`，`diff -r` 双向一致）：

| 文件 | sha256 |
| --- | --- |
| `web/index.html`（引用 `index-h_PndJtz.js` / `index-CL1f8mwq.css`） | `16f2994550fa5b8074ca98554dd600391a81e893c15973d9e6afbbc331691155` |
| `web/assets/index-h_PndJtz.js` | `4ae1125eb5c41cf84a14199643e4c24b0e08e6d6066b5879943a6def9bdd3758` |
| `web/assets/index-CL1f8mwq.css` | `4a901d944ef7412d28a1c51a45e475d3dd818d590c378154d1c0b23bbdd02b35` |
| `web/assets/maplibre-gl-BJqcOGhp.js` | `cb29bda79d48888b5668ccb70b4efb0c1dbe3524649da0ee2f91c0cf4d2976f7` |
| `maps/maptiler-light-zh.json` | `4c699d327c9ddd44eb056a8e98c8f149a4cab308915803b358c457856af60b2d` |
| `maps/maptiler-dark-zh.json` | `9761dcb1ef1d892b04c21b1f7dd2c15dc52b9df7f31d4383e3101124f070dbf7` |
| `maps/china-provinces.geojson` | `99adfeded5223848bbe37a0a12f8023e11ee12161c7800521c27db42fdeac275` |

`data/` 在 `.gitignore` 内，不提交。

## 6. 切换

1. 核对 3000 端口监听者确为 PID 80907，`kill -INT 80907`；进程 200ms 内正常退出，端口释放（未按端口杀进程、未删 DB / uploads、未动 `data/terralens.sqlite*` 与 `data/uploads`）。
2. 沿用原 node 绝对路径、仓库根 cwd 与原配置启动，仅把 `WEB_DIST_DIR` / `MAPS_DIR` 指向 `data/releases/20261116-205041`。
3. 新 PID **83210**；启动包装 shell 已单独清理，node 父进程为 1，与既有拓扑一致。
4. 启动日志 `data/deploy-logs/server-20261116-205041.log`：重启后无 `level:50`（error）与 `level:40`（warn）记录。

## 7. 部署后只读检查（全部通过，日志 `<LOCAL_TEMP_PATH>`）

| 检查 | 结果 |
| --- | --- |
| `/api/health` 回环 / LAN `<LAN_IP>` / Tailscale `<TAILSCALE_IP>` | 200 / 200 / 200 |
| `/` 三个地址 | 200，均引用 `/assets/index-h_PndJtz.js`、`/assets/index-CL1f8mwq.css` |
| `/assets/index-h_PndJtz.js` | 200，792,710 B，sha256 与 `apps/web/dist`、release 一致；含中性值表（`translate` 等）、`env(safe-area-inset-top)_+_0.5rem` / `bottom`、`sm:p-0`、`图片缩放与平移区域`、`退出地图全屏`、`查看大图`、`map-fullscreen-active` |
| `/assets/index-CL1f8mwq.css` | 200，134,750 B，sha256 一致；含 `.map-fullscreen`、`env(safe-area-inset-bottom)`、`sm\:p-0` |
| `/maps/maptiler-light-zh.json` / `dark` / `china-provinces.geojson` | 200 / 200 / 200，sha256 与 release 逐文件一致（另一会话的城市名兜底样式已上线） |
| `/map-tiles/4/13/7`、`8/207/107`、`12/3371/1552` | 200，`application/x-protobuf`（真实瓦片字节数 129,417 / 44,911 / 非空） |
| `/map-tiles/12/3423/1580` | 502 `map_tiles_unavailable`，与上游 MapTiler 直接返回 **204（空内容，该坐标在数据范围外）** 一致；属既有代理语义，非本轮回归 |
| `/admin` | 404 |
| 重启后状态码分布 | 200×97、201×1（现场玩家提交）、403×6（`/api/rooms/<ROOM_CODE>/session`，无该房间管理会话的正常拒绝）、404×2（本轮自查 `/admin`）、502×5（上述空瓦片） |

线上 JS 已包含新的图片预览浮层与页面内全屏实现（上表 marker 均命中），并与 dist 字节一致。

## 8. 未覆盖

- 未做浏览器 / Playwright 回归（`tests/e2e` 冻结）；未做实体手机上的双指缩放、刘海安全区域、地址栏收放与页面内全屏观感核验。
- 未做业务写入验收（未创建房间、未上传图片、未提交答案）；重启期间的真实房间流量只是被观察，未被驱动。
- 未跑 `pnpm test:server`（本轮无 server / contracts 改动）。
- 未操作 MapTiler（仅只读 GET 对比）。

## 9. 回滚

把 `WEB_DIST_DIR` / `MAPS_DIR` 指回 `data/releases/20261116-204459/{web,maps}` 后精确重启当前 node（PID 83210）即回到本轮之前状态；DB 与 uploads 本轮未变更，无需数据回滚。
