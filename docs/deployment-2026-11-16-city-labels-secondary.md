# 2026-11-16 城市名兜底层（city-labels-secondary）部署记录

## 1. 授权与范围

- 用户授权「调整后直接部署」；PM 明确本轮范围：只改正式两套样式
  （`apps/web/public/maps/maptiler-light-zh.json`、`maptiler-dark-zh.json`）+ 必要文档。
- 不做新增数据调查、不跑测试 / 浏览器 E2E、不重启 MapTiler、不动 `pre-test-mapcn/`、
  不改道路 / 省界 / 入口缩放、不覆盖他人并行改动、不提交 git。
- 本轮只执行：样式改动 → `pnpm build:web` → 新 release → 精确重启单 Node → 必要 HTTP / bundle 检查。

## 2. 修复的问题

上一轮 `city-labels-major` 用 `class = city AND rank <= 8 AND` 名称后缀排除 区/县/旗/镇/乡/村，
同时把 `city-names` 收窄为 `town/village/hamlet/suburb/neighbourhood`。
`place.rank` 是**重要性**而非行政级别，真实地级市可能 rank 较大（已取样黄冈市、鄂州市 `rank = 11`），
这些城市不再命中任何城市标签层，会被**永久丢名**。

## 3. 样式改动（两套完全一致，仅颜色不同）

图层数组顺序（index）：

```
china-city-boundaries(13) → china-province-boundaries(14)
→ city-labels-secondary(15) → city-labels-major(16) → city-names(17) → china-province-names(18)
```

| 图层 | filter | minzoom | maxzoom | 重叠 | 排序 | 字号 | halo |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `city-labels-major`（主要城市，优先） | `class=city` + `has rank` + `rank<=8` + 名称非 区/县/旗/镇/乡/村（保留「地区」） | 6 | 无 | `false` | `coalesce(rank,20)` | z5 10 → z8 11 → z10 13 → z12 14 → z14 15 | 1.5 |
| `city-labels-secondary`（其他城市，兜底，新增） | `["all", ["==",["get","class"],"city"], ["!", <major 完整 filter>]]` | 8 | 无 | `false` | `coalesce(rank,20)` | z8 9 → z11 10 → z13 11 → z15 12 | 1.3 |
| `city-names`（未改） | `town/village/hamlet/suburb/neighbourhood` | 12 | 无 | 默认 `false` | `coalesce(rank,20)` | 未改 | 1.3 |

- **互斥**：secondary 的 filter 是 major 在 `class=city` 内的**精确补集**，同一城市不会同时命中两层，
  因此不会出现同一城市两个标签。覆盖 `rank>8`、`rank` 缺失、被后缀规则筛掉的 city。
- **优先级**：major 在数组中位于 secondary **之后**（更上层）。MapLibre 符号避让自上而下处理，
  major 先占位、secondary 让位，实现「主要城市优先」。
- **层级**：两层都在市界 / 省界之上、省名之下；`local` 小地名（原 `city-names`）仍 12+。
- **未改**：市界 `admin_level=5`、`minzoom 9`、线宽 z9 `1` / z12 `1.3` / z14 `1.55`、
  opacity light `0.80` / dark `0.82`；省界 `1.8px` / `0.85`；道路 / POI 样式。
- 文档口径：只称「主要城市 / 其他城市」，**不声称**数据能精确区分地级市。

## 4. 部署前状态

| 项 | 值 |
| --- | --- |
| 旧进程 | PID **74964**（ppid 1），`<NODE_BIN> <PROJECT_ROOT>/apps/server/dist/index.js`，cwd 仓库根 |
| 旧 release | `data/releases/20261116-202442/{web,maps}` |
| 配置 | `NODE_ENV=production HOST=0.0.0.0 PORT=3000 MAPTILER_ORIGIN=http://127.0.0.1:3650 COOKIE_SECURE=false DATABASE_PATH=<PROJECT_ROOT>/data/terralens.sqlite STORAGE_DIR=<PROJECT_ROOT>/data/uploads` |
| 上一执行者产物 | `data/releases/20261116-204105`（`index-BEnYCRQ-.js`，未经本轮验证，未启用） |

## 5. 构建

`pnpm build:web`（含 `tsc -b`）通过：

| 产物 | 大小 | sha256 |
| --- | --- | --- |
| `assets/index-By5dFMxF.js` | 792,271 B | `9b2de18e0df6ce2aa23f94a76e7b722d27fcbc1f9f4da4fb55da1d36a8ea17d7` |
| `assets/index-Caz4Xgfm.css` | 133.72 kB | `a024371538fc945e8f18962a3edeaa9c6568ef61ab926a81c2d60d6152dd3863` |
| `assets/maplibre-gl-BJqcOGhp.js` | 未变 | `cb29bda79d48888b5668ccb70b4efb0c1dbe3524649da0ee2f91c0cf4d2976f7` |

bundle 内 `city-labels-secondary` / `city-labels-major` / `china-city-boundaries` 各 2 次（light + dark），
secondary 在 major **之前**出现；`apps/web/dist/maps/*.json` 与 `public/maps/*.json` sha256 一致。

注意：构建取的是当前工作区，包含他人并行未提交的 web 改动（本轮未触碰），因此 CSS hash 与上一 release 不同。

## 6. 新 release

`data/releases/20261116-204459/`：

| 文件 | sha256 |
| --- | --- |
| `maps/maptiler-light-zh.json` | `4c699d327c9ddd44eb056a8e98c8f149a4cab308915803b358c457856af60b2d` |
| `maps/maptiler-dark-zh.json` | `9761dcb1ef1d892b04c21b1f7dd2c15dc52b9df7f31d4383e3101124f070dbf7` |
| `maps/china-provinces.geojson` | `99adfeded5223848bbe37a0a12f8023e11ee12161c7800521c27db42fdeac275`（未变） |
| `web/index.html` | `8e8d3594200106401a7bba5062fd0d1d0796faa68efaa67aa0ff7611deb43757` |
| `web/assets/index-By5dFMxF.js` | 同上表 |
| `web/assets/index-Caz4Xgfm.css` | 同上表 |

## 7. 切换

1. 核对 3000 端口监听者确为 PID 74964 → `kill -INT 74964`，100ms 内正常退出、端口释放（未按端口杀进程、未动 DB / uploads）。
2. 沿用原 node 绝对路径、仓库根 cwd、原配置启动，仅 `WEB_DIST_DIR` / `MAPS_DIR` 指向 `data/releases/20261116-204459`。
3. 新 PID **80907**；启动包装 shell（80905）单独 `kill -TERM` 清理后 node ppid 归 1，与既有拓扑一致（未影响监听与 health）。
4. 日志 `data/deploy-logs/server-20261116-204459.log`；`level:50`（error）计数 0。
5. 重启瞬间有真实房间（`<LAN_IP>` 的 `/api/rooms/<ROOM_CODE>/session`、`/session/results`、`/events`）在活动，
   SSE 客户端在 1–2 秒内自行重连，均 200。

## 8. 部署后必要检查（全部通过）

| 检查 | 结果 |
| --- | --- |
| `/` | 200，引用 `/assets/index-By5dFMxF.js`、`/assets/index-Caz4Xgfm.css` |
| `/assets/index-By5dFMxF.js` | 200，792,271 B，sha256 与 `apps/web/dist` 一致；两层 ×2，secondary < major |
| `/maps/maptiler-light-zh.json` | 200，25,710 B，19 图层，顺序 / minzoom / 重叠 / 字号 / 市界画笔符合 |
| `/maps/maptiler-dark-zh.json` | 200，25,710 B，同上（opacity 0.82） |
| `/api/health` | 回环 200 / LAN `<LAN_IP>:3000` 200 |
| `/admin` | 404 |
| 活动房间接口 | 重启后 200 |

## 9. 未覆盖

- 未做浏览器 / 投影 / 手机端视觉核验：z8+ 兜底小字号的实际可读性、密集区域避让效果仍需现场目视确认。
- 未跑 `test:web` / `test:server` / `test:e2e` / `pnpm schemas`；未做瓦片 / 数据 / DB / uploads 内容核验。
- 后缀规则与 `rank` 仍是近似：secondary 里会含被后缀规则筛掉的 区/县 类 city，不承诺行政级别精度。

## 10. 回滚

将 `WEB_DIST_DIR` / `MAPS_DIR` 指回 `data/releases/20261116-202442/{web,maps}` 后精确重启当前 node；
DB 与 uploads 本轮未变更。
