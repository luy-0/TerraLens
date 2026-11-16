# 2026-11-16 评分公式更正（distance-v1 米制指数）：提交与部署记录

## 1. 授权与范围

- 用户本轮明确要求：**提交并更新部署**上一轮已完成的评分公式修正 `Score = round(100 × exp(-10 × d_m / 5650000))`；PM 只做只读验收。用户已授权本轮重启本机正式 Node。本轮不 `push`。
- 仅提交评分相关 9 个文件；仓库中其他窗口**已上线但未提交**的基线改动（地图市界 / 市名、图片预览浮层、地图页面内全屏、城市搜索）**全部保留在工作区，未 stage、未丢弃**，并随本轮构建一并进入线上（见第 5、9 节）。
- 不建生产业务数据、不跑冻结的浏览器 / Playwright（`tests/e2e` 未改未跑）、不启动或重启 MapTiler、不改 `pre-test-mapcn`、不影响其他 pi 进程。

## 2. 本轮提交

- **提交 `bb6399c2e7763593c224f72d31a9d7c3a4c9d36a`**（`fix(scoring): 将 distance-v1 更正为米制指数公式`），9 文件：

| 文件 | 变更 |
| --- | --- |
| `apps/server/src/lib/geo.ts` | 新增 `SCORE_DECAY_METERS = 5_650_000`、`scoreForDistanceMeters`（`100×e^(-10·d_m/5.65e6)`，clamp 0–100 整数）；`scoreForDistanceKm` 内部 `×1000` 后委托，对外 km 单位与字段不变 |
| `apps/server/test/scoring.test.ts` | 独立计算的代表距离期望、km→m 换算、四舍五入、0–100 范围、非法距离（NaN/±∞/负数）双函数覆盖 |
| `apps/server/test/game-flow.test.ts` | 111.195 km → 82 分；编辑题目后旧赛次距离 / 得分 / 排名仍为 82，不重算 |
| `apps/web/src/components/room/result-panel.tsx` | 结果面板文案改为米制指数公式 |
| `README.md`、`apps/server/README.md` | 评分公式说明同步 |
| `docs/adr/2026-11-14-scoring-and-history.md` | 加 2026-11-16 公式更正说明（历史决策保留） |
| `docs/adr/2026-11-16-distance-v1-meter-formula-correction.md` | 新增：公式决策、影响表、验证范围 |
| `docs/technical-design.md` | **仅评分 hunk**（公式、距离表、说明）；地图市界 / 全屏段落未提交 |

- `docs/technical-design.md` 用 `git diff` 抽取第一个（评分）hunk（`@@ -81,17 +81,18 @@`）生成单 hunk 补丁，`git apply --cached` 只把评分 hunk 写入 index；工作区仍保留地图市界（`@@ -121`）与全屏（`@@ -169`）两个 hunk。已核验 `git show HEAD:docs/technical-design.md` 不含 `china-city-boundaries` / `图片预览浮层`，含 `5_650_000`。

评分规则版本字面量仍为 `distance-v1`，API、DB schema、`distanceKm` 单位均不变；历史得分不迁移、不重算。

## 3. 验证（真实运行，未重复全量测试）

上一轮已通过 `pnpm typecheck`、`pnpm test:server`（17 文件 / 87 例）、`pnpm test:web`（16 文件 / 86 例），本轮不重复整批测试，仅做与提交、构建、部署直接相关的核对：

| 项 | 真实结果 |
| --- | --- |
| `git diff --check` | exit 0，无空白错误 |
| 提交内 `technical-design.md` | `git show HEAD:` 不含基线段落、含新公式 |
| `pnpm build` | exit 0，contracts → web → server |
| 构建产物 `apps/server/dist/lib/geo.js` | 含 `Math.exp`（非 `Math.pow`） |
| 编译后 geo 直接计算 | `100km→84`、`565km→37`、`1000km→17`（node 直接 import dist 执行） |
| 新 bundle marker | `5,650,000` / `四舍五入` / `查看大图` / `退出地图全屏` / `搜索城市` / `enableCitySearch` 均命中 |

## 4. 部署前运行拓扑（实际核实，非旧记录）

| 项 | 值 |
| --- | --- |
| 部署前 PID | **10087**（父 1），`<NODE_BIN> <PROJECT_ROOT>/apps/server/dist/index.js` |
| 部署前 release | `data/releases/20261116-230144/{web,maps}` |
| 部署前线上评分 | 前端 `index-DhwbFKkW.js` 文案为旧式 `100 × 2^(−距离公里/50)`，后端 dist 为 `Math.pow` 旧公式 —— **前后端此前均为旧公式** |
| 服务配置（`ps eww` 实测） | `NODE_ENV=production HOST=0.0.0.0 PORT=3000 MAPTILER_ORIGIN=http://127.0.0.1:3650 COOKIE_SECURE=false DATABASE_PATH=<PROJECT_ROOT>/data/terralens.sqlite STORAGE_DIR=<PROJECT_ROOT>/data/uploads` |
| 网络 | LAN `<LAN_IP>:3000`；Tailscale `<TAILSCALE_IP>:3000`（同一 Node 监听 `*:3000`） |

> 注：`geo.ts` 于 23:06 被上一评分轮修改，但 23:01 那次部署未重建后端子进程使用的 dist；因此部署前运行中的后端仍是旧公式。本轮 `pnpm build` 才把新公式编译进 dist。

## 5. 新 release

路径 **`data/releases/20261116-231150/`**（`web/` = `apps/web/dist`，含内嵌 `web/maps/`；`maps/` = `apps/web/public/maps`；`diff -rq` 双向一致）。

| 文件 | 大小 | sha256 |
| --- | --- | --- |
| `web/index.html` | — | `67679d23401b96a3804e687dbadf3d0aed908a0367319c78e8145217cc95a1ad` |
| `web/assets/index-DjhyHaPR.js` | 858,999 B | `7cfaebc1268a9311b2feed313ce0795d66cf9527efc940f12f7d84d3b0f3f4e3` |
| `web/assets/index-C8MXC4l_.css` | 137,064 B | `435b17ea6ad1b2f5079f66c7f0ff3777050111ba1d01029c3090e2d0308f0958` |
| `web/assets/maplibre-gl-BJqcOGhp.js` | 1,105,113 B | `cb29bda79d48888b5668ccb70b4efb0c1dbe3524649da0ee2f91c0cf4d2976f7` |
| `maps/maptiler-light-zh.json` | — | `4c699d327c9ddd44eb056a8e98c8f149a4cab308915803b358c457856af60b2d` |
| `maps/maptiler-dark-zh.json` | — | `9761dcb1ef1d892b04c21b1f7dd2c15dc52b9df7f31d4383e3101124f070dbf7` |
| `maps/china-provinces.geojson` | — | `99adfeded5223848bbe37a0a12f8023e11ee12161c7800521c27db42fdeac275` |

- CSS 与 `maplibre-gl` 的 sha256 与上一 release **完全相同**；`web/index.html` 与 `web/assets/index-DhwbFKkW.js → index-DjhyHaPR.js` 变化仅来自评分文案（`result-panel.tsx`）。
- 三个 `maps/` 文件 sha256 与上一 release `20261116-230144` **逐字节相同**（`diff -rq` 无差异）→ 已上线的市级边界 / 城市名样式**未回退**。
- 新 `web/` bundle 同时命中本轮评分 marker 与基线 marker（`查看大图` / `退出地图全屏` / `搜索城市` / `enableCitySearch`）→ 图片预览、页面内全屏、城市搜索基线随构建保留。

## 6. 后端产物备份（可回滚）

`pnpm build` 会用新公式覆盖 `apps/server/dist`。本轮除 `geo.ts` 外 server 源码与 contracts **无其他差异**，故旧 / 新后端 dist 仅 `lib/geo.js` 不同。

| 备份 | 内容 | 说明 |
| --- | --- | --- |
| `data/backups/20261116-231150-server-dist-new/` | 本轮新 dist（`Math.exp`） | 与当前 `apps/server/dist` 逐文件一致（`diff -rq` 无差异），供重新部署 / 前滚 |
| `data/backups/20261116-231150-server-dist-old/` | 部署前旧 dist（`Math.pow`） | 用 `git show 05779c8:apps/server/src/lib/geo.ts` 临时回退后 `pnpm build:server` 重建所得，构建后已恢复工作区 `geo.ts` 为新公式（`git status` 显示 server 源码干净） |

## 7. 切换

1. 先确认 `lsof -iTCP:3000` 监听者即 **10087**，`kill -INT 10087`；约 500ms 内正常退出，端口释放。未按端口杀进程、未删 DB / uploads。
2. 用原 node 绝对路径、仓库根 cwd、原配置启动，仅把 `WEB_DIST_DIR` / `MAPS_DIR` 指向 `data/releases/20261116-231150`：

   ```
   nohup env NODE_ENV=production HOST=0.0.0.0 PORT=3000 \
     MAPTILER_ORIGIN=http://127.0.0.1:3650 COOKIE_SECURE=false \
     DATABASE_PATH=<PROJECT_ROOT>/data/terralens.sqlite \
     STORAGE_DIR=<PROJECT_ROOT>/data/uploads \
     WEB_DIST_DIR=<PROJECT_ROOT>/data/releases/20261116-231150/web \
     MAPS_DIR=<PROJECT_ROOT>/data/releases/20261116-231150/maps \
     <NODE_BIN> <PROJECT_ROOT>/apps/server/dist/index.js \
     > data/deploy-logs/server-20261116-231150.log 2>&1 &
   ```

3. 新 PID **13468**（父 1，`ps` 实测 `PPID=1`），启动时间 `Nov 16 23:13:23`，晚于 dist 定稿 `23:12:51` → 运行的就是新公式 dist。日志无 `level:50`（error）与 `level:40`（warn）；启动后立即有真实客户端 `<LAN_IP>` 重连房间 `<ROOM_CODE>` 的 SSE（重启后正常重连）。
4. 未改动 `data/terralens.sqlite*` 与 `data/uploads`；未重算任何历史得分。

## 8. 部署后只读检查（全部通过）

| 检查 | 结果 |
| --- | --- |
| `/api/health` 回环 / LAN `<LAN_IP>` / Tailscale `<TAILSCALE_IP>` | 200 / 200 / 200 |
| `/` 引用 | `/assets/index-DjhyHaPR.js` + `/assets/index-C8MXC4l_.css` |
| 线上 `/assets/index-DjhyHaPR.js`、`index-C8MXC4l_.css`、`maplibre-gl-BJqcOGhp.js`、`/index.html` | sha256 与 release **逐字节一致**（`7cfaebc1…` / `435b17ea…` / `cb29bda7…` / `67679d23…`） |
| 线上 bundle 评分文案 | 命中 `5,650,000`、`四舍五入` |
| 线上 bundle 基线 marker | 命中 `查看大图` / `退出地图全屏` / `搜索城市` / `enableCitySearch` |
| 已编译 geo 直接计算（`apps/server/dist/lib/geo.js`，即 PID 13468 运行产物） | `100km→84`、`565km→37`、`1000km→17` |
| SPA 深链 `/room/123456`、`/join/123456`、`/manage/123456`（`Accept: text/html`） | 200 |
| `/maps/{maptiler-light-zh,maptiler-dark-zh}.json`、`china-provinces.geojson` | 200，sha256 与 release 一致 |
| `/admin` | 404 |

## 9. 未覆盖、限制与回滚

- **未做业务写入验收**：未建房、未改设置、未提交答案；新公式对线上历史数据的“不重算”由上一轮 `game-flow.test.ts` 覆盖，本轮不写生产数据复验。评分改动是内部行为，无法用只读 HTTP 明显证明；本节以「PID 13468 运行 `apps/server/dist/lib/geo.js`（`Math.exp`），且该文件 100/565/1000 km 直接算出 84/37/17」作为生效证据。
- **部署内容 ≠ 仅 git HEAD**：本轮 release 由**工作区构建**，除评分提交 `bb6399c` 外，还包含多个**已上线但未提交**的基线改动（地图市界 / 市名 `apps/web/public/maps/*.json`、`location-picker.tsx`、`player-question-view.tsx`、`index.css`、`use-map-fullscreen.*`、`image-lightbox.*`、`docs/technical-design.md` 的地图 / 全屏 hunk、`AGENTS.md`、`docs/{acceptance,product-requirements}.md`、相关 ADR 与部署记录）。这些未进入本轮 commit，但**已在本轮部署中**；不能声称“仅 git HEAD 对应全量部署”。
- **工作区保留**：上述基线改动在提交后仍全部未 stage（`git status` 右列 `M` / `??`），与本轮无关的改动一个未动。
- 未跑浏览器 / Playwright；未做实体手机视觉验收；未启动 / 重启 MapTiler（仅只读读取 `/maps` 产物）。
- **回滚路径**：把 `WEB_DIST_DIR` / `MAPS_DIR` 指回 `data/releases/20261116-230144/{web,maps}`，并把 `data/backups/20261116-231150-server-dist-old/` 覆盖回 `apps/server/dist`，然后精确重启当前 node（PID 13468），即回到本轮部署前状态（旧公式 + 旧 web）。本轮 DB 与 uploads 未变更。
