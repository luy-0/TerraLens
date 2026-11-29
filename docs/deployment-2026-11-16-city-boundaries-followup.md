# 2026-11-16 市界图层跟进修复部署记录（可辨度增强 + 根因归档）

## 1. 授权与范围

- 用户反馈「部署后的市界在页面地图看不到」，要求在全部正式地图入口排查样式引用、线上实际 JS 与 `/maps` 是否一致，
  并直接修复、重建 web、部署到当前正式站点；上一轮「市界调整后部署」授权持续有效。
- 用户明确：**停止额外数据核验**，不得重做瓦片 / 行政级别调查；不跑冻结 E2E / 浏览器自动化；不启动或重启 MapTiler；
  不动 `pre-test-mapcn/`；不写生产业务数据；不提交 git。
- 本轮实际执行：只读代码 / HTTP 检查 → 改两套样式 JSON 的市界画笔 → `pnpm build:web` → 新 release → 精确重启单 Node。
- 未跑 `test:web` / `test:server` / `test:e2e` / `pnpm schemas`；未做浏览器渲染或像素级视觉核对。

## 2. 根因（详见 ADR `2026-11-16-city-boundary-layer.md` 补充节）

| 候选原因 | 结论 |
| --- | --- |
| 某些地图组件没引用市界样式 | **否**。全部 3 处入口（题目编辑 / 玩家作答 / 结果与历史）共用 `LocationPicker` → `styles={localMapStyles}`，单一来源 |
| 线上 JS 是旧 bundle | **否**。样式在构建期内联进 `assets/index-*.js`；原线上 bundle 已含 `china-city-boundaries` ×2（light+dark） |
| `/maps` 与 bundle 不一致 | **否**。两者 sha256 级一致；但 `/maps/*.json` 运行时**不被前端请求**，只看它不能证明生效 |
| 显示条件（缩放） | **是**。图层 `minzoom=9`；玩家作答与题目编辑初始 zoom 4，结果页 `fitBounds` 在多标记分散时也常 ≤8 |
| 线太细 / 太淡 | **是（叠加）**。z9 仅 0.45px、透明度 0.55、颜色贴近底图 |

## 3. 代码与样式改动

- `apps/web/public/maps/maptiler-light-zh.json`、`maptiler-dark-zh.json` 的 `china-city-boundaries`：
  - `line-width`：9→`0.7`、12→`1.0`、14→`1.35`（原 0.45 / 0.7 / 0.9）
  - `line-opacity`：light `0.70`、dark `0.72`（原 0.55）
  - `line-color`：light `#94a9b9`→`#8299ad`；dark `#5d7285`→`#7d93a7`
  - `minzoom` 保持 9、`filter` 保持 `["==","admin_level",5]`、图层顺序仍在省界之前
- 省界未改（`1.8px` / `0.85`），市界在所有级别仍更细更淡，层级保持弱于省界。
- 文档：`docs/technical-design.md` 同步数值与「样式内联进 bundle」说明；ADR 追加补充节。
- 无 server / contracts / 依赖 / DB / 测试改动。

## 4. 部署前状态（实际运行拓扑）

| 项 | 值 |
| --- | --- |
| 旧进程 | PID **72489**（父 1），`<NODE_BIN> <PROJECT_ROOT>/apps/server/dist/index.js`，cwd 仓库根 |
| 旧 release | `data/releases/20261116-201312/{web,maps}` |
| 服务配置 | `NODE_ENV=production HOST=0.0.0.0 PORT=3000 MAPTILER_ORIGIN=http://127.0.0.1:3650 COOKIE_SECURE=false DATABASE_PATH=<PROJECT_ROOT>/data/terralens.sqlite STORAGE_DIR=<PROJECT_ROOT>/data/uploads` |
| 现场状态 | 重启期间有真实房间在活动（`<LAN_IP>` 的 `/api/rooms/<ROOM_CODE>/*` 与 SSE 请求），中断约 3 秒后客户端自行重连 |

## 5. 构建

- `pnpm build:web`（含 `tsc -b`）通过，产物：`index-CAA3ie_y.css`（未变）、`index-DHs6Wv7M.js`（778,137 B，新 hash）、
  `maplibre-gl-BJqcOGhp.js`（未变）。
- 新 bundle 内 `china-city-boundaries` 出现 2 次，`line-opacity` 为 `.7` / `.72`，线宽 `9→.7 / 12→1 / 14→1.35`。
- `apps/web/dist/maps/*.json` 与 `apps/web/public/maps/*.json` sha256 一致。

## 6. 新 release

路径 `data/releases/20261116-202442/`：

| 文件 | sha256 |
| --- | --- |
| `web/index.html`（引用 `/assets/index-DHs6Wv7M.js`、`/assets/index-CAA3ie_y.css`） | — |
| `web/assets/index-DHs6Wv7M.js` | `e2b07af6c2f830077367c10e2b21f33453c6f6e6bd5df8a4be8d30ffd074ef09` |
| `web/assets/index-CAA3ie_y.css` | `5758353127091af8989755805cceb029993ec5757bcc0ccc814fd92600aacb0b` |
| `web/assets/maplibre-gl-BJqcOGhp.js` | `cb29bda79d48888b5668ccb70b4efb0c1dbe3524649da0ee2f91c0cf4d2976f7` |
| `maps/maptiler-light-zh.json` | `e67f5985fb2f5c1ae1ab465c2dff76b6687d19bb9d2b21b897df1f983e96517d` |
| `maps/maptiler-dark-zh.json` | `c2fee99b21ce6fe04fea0d7a84dfc3b4345b5fb91b6af2568e4a31a2b6155427` |
| `maps/china-provinces.geojson` | `99adfeded5223848bbe37a0a12f8023e11ee12161c7800521c27db42fdeac275` |

`web/` 与 `apps/web/dist`、`maps/` 与 `apps/web/public/maps` 逐文件 sha256 全部一致；`data/` 在 `.gitignore` 内。

## 7. 切换

1. 核对 3000 端口监听者确为 PID 72489，`kill -INT 72489`，进程正常退出、端口释放（未按端口杀进程、未删 DB / uploads）。
2. 沿用原 node 绝对路径、仓库根 cwd、原配置启动，仅将 `WEB_DIST_DIR` / `MAPS_DIR` 指向 `data/releases/20261116-202442`。
3. 新 PID **74964**；启动包装 shell（74962，经核实是本次 `bash -c` 包装器）已单独清理，node 父进程为 1，与既有拓扑一致。
4. 启动日志：`data/deploy-logs/server-20261116-202442.log`；无 error 级别记录（唯一 404 是本轮自查 `/admin`）。

## 8. 部署后必要检查（全部通过）

| 检查 | 结果 |
| --- | --- |
| `/` | 200，引用 `/assets/index-DHs6Wv7M.js`、`/assets/index-CAA3ie_y.css` |
| `/assets/index-DHs6Wv7M.js` | 200，778,137 B，sha256 与 `apps/web/dist` 一致，含 `china-city-boundaries` ×2、新线宽 / 透明度 |
| `/maps/maptiler-light-zh.json` | 200，含市界图层新画笔（`#8299ad`、0.7/1.0/1.35、opacity 0.70） |
| `/maps/maptiler-dark-zh.json` | 200，20,263 B（`#7d93a7`、opacity 0.72） |
| `/api/health`（回环 + LAN `<LAN_IP>:3000`） | 200 / 200 |
| `/admin` | 404 |
| 活动房间接口 | 重启后 `/api/rooms/<ROOM_CODE>/session`、`/session/results`、`/events` 均 200 |

## 9. 可见条件（对用户的明确说明）

- 市界**只在 z9 及以上**渲染；瓦片 z6–z8 不含 `admin_level=5`，任何样式都无法让它在更低缩放出现，也不承诺。
- 题目编辑：初始 z4 无市界；读取照片位置 / 点选后自动 `flyTo` 到 z≥11.5，**有**市界。
- 玩家作答：初始 z4 无市界；需把地图放大到 z9+ 才出现（本轮未改入口初始缩放）。
- 本题结果 / 历史：单标记自动 z10 **有**市界；多标记按提交点范围 `fitBounds`，点分散到全国时仍在 z4–8，**无**市界。
- 本轮只提高了 z9+ 的可辨度（线宽 +55%、透明度 0.55→0.70、对比度提升），省界仍明显更强。

## 10. 未覆盖边界

- 未做浏览器 / 实体设备肉眼核验：z9+ 的实际观感（明暗两套皮肤、投影仪、手机屏）仍需现场确认。
- 未跑任何测试套件、未做瓦片 / 数据 / DB / uploads 内容核验。
- 若需要 z6–z8 就显示市界，只能新增低缩放静态 GeoJSON 源或重建瓦片，属于需要用户决策的数据方案（见 ADR「若需要 z6 起显示市界的可行数据方案」）。

## 11. 回滚

将 `WEB_DIST_DIR` / `MAPS_DIR` 指回 `data/releases/20261116-201312/{web,maps}` 后精确重启当前 node 即回到本轮之前状态；
DB 与 uploads 本轮未变更。
