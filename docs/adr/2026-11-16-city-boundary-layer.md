# 正式地图增加地级市（市级）边界图层

- 状态：已采纳
- 日期：2026-11-16
- 范围：`apps/web/public/maps/maptiler-light-zh.json`、`apps/web/public/maps/maptiler-dark-zh.json`
- 关联：`infrastructure/maptiler/README.md`（MapTiler `china-2020`，OpenMapTiles 3.11）、`docs/technical-design.md`

## 背景

用户要求在正式应用地图上增加市级边界，视觉上必须比现有省界更轻。PM 的实现方向是：先只读核对自建 `china-2020`
瓦片的 `boundary` 图层实际包含哪些 `admin_level`、对应中国哪一级行政区，不猜测不存在的数据；若瓦片没有合适的
市级边界，先报告证据与可行数据方案，不使用县界冒充市界。不增加市名标签、不改省界、不动 `pre-test-mapcn/`、
不重启或部署 MapTiler。

## 数据证据（只读预检）

对象：本机既有 MapTiler Server 的 `china-2020`（OpenStreetMap 2020-02-10 / OpenMapTiles 3.11），只读取
`tiles.json` 与 `/api/tiles/china-2020/{z}/{x}/{y}`，未改动、未重启外部服务。

### 1. 图层字段

`tiles.json` 声明 `boundary` 图层字段为 `admin_level`、`disputed`、`disputed_name`、`maritime`、
`claimed_by`，`minzoom` 0 / `maxzoom` 14，与当前样式 `national-boundary`（`admin_level == 2`）的用法一致。

### 2. 各级 `admin_level` 的实际出现缩放级别

33 个城市中心（含港澳台）各取 3×3 瓦片采样，统计出现过的 `admin_level`（数字为该级要素出现的瓦片数）：

| 地图缩放 | 出现的 admin_level |
| --- | --- |
| z6 | 2、3、4 |
| z7 | 2、3、4 |
| z8 | 2、3、4 |
| z9 | 2、3、4、**5**、**6** |
| z10 | 2、3、4、5、6 |
| z11 | 3、4、5、6、7、8 |

即：z6–z8 的瓦片只含国家级（2）、部分争议/历史线（3）、省级（4），**没有任何市级边界**；`admin_level = 5`
从 z9 才开始出现。

### 3. 哪一级对应「地级市」

按 OpenStreetMap 中国行政区标注规范（OSM Wiki `China` 页面）：省级 `admin_level = 4`，
**地级行政区/地级市 `admin_level = 5`**，县级 `admin_level = 6`，国家级新区 7，乡级 8。

几何验证与之一致：在成都范围内，县级行政区的多边形内部（锦江区、青羊区、武侯区）在 z13 / z14 抽样中
**不含** `admin_level = 5` 的线条（只有 6、7、8、9），而紧邻地级边界的都江堰市、简阳市会出现 `admin_level = 5`
线条。若 5 是县级、6 是市级，则中心城区内部必然被 5 切割，实际并未出现。

覆盖检查（z9，33 个省级区域中心城市 / 特别行政区各取 3×3 瓦片）：33/33 都存在 `admin_level = 5`，
即市级边界在大陆各地级市、直辖市周边均有数据，不存在整片缺失。

结论：本数据集中市界应取 `admin_level = 5`；`admin_level = 6` 是县界，不能用来冒充市界。

### 4. 缩放级别限制（与建议的差异）

PM 建议「zoom 6 起显示」。瓦片在 z6–z8 不提供 `admin_level = 5`，因此本轮只能从 z9 起显示。另已核对
MapLibre GL 的 `coveringTiles` 实现（`apps/web/node_modules/maplibre-gl/dist/maplibre-gl-dev.mjs`）：
矢量源的 `minzoom` 会把低于该值的瓦片直接跳过（`if (it.zoom < minZoom) continue;`），**不做 underzoom**，
所以无法用 z9 的瓦片在 z6 显示市界。

## 决策

在两套正式样式中各新增一个线条图层 `china-city-boundaries`：

- `source: openmaptiles`、`source-layer: boundary`、`filter: ["==", "admin_level", 5]`。
- `minzoom: 9`（数据实际最早可用级别）。
- 层级：紧接在 `china-province-boundaries` **之前**（样式数组 index 14，省界为 15），即市界画在省界下方，与省界同组。
- 线宽（`line-width`，zoom 插值）：z9 `0.45`、z12 `0.7`、z14 `0.9`，z14 以上取 0.9；省界在同级别为 1.8，
  因此市界始终更细。
- 透明度 `line-opacity: 0.55`（省界 0.85），确保始终比省界轻。
- 颜色：明色 `#94a9b9`（省界 `#71899c` 的更浅同色调），暗色 `#5d7285`（省界 `#8da9bd` 的更暗沉版本），
  避免市界抢走省界与标注的视觉层次。
- 不新增 `symbol` 图层，不显示市名；不改动 `china-provinces` / `china-province-labels` 源与省界图层；
  不改 `pre-test-mapcn/`；不重新安装 mapcn；不触碰 MapTiler 服务。

## 已知限制

1. **z6–z8 没有市界**：瓦片缺该级数据，本轮不显示，也不做近似的低精度替代。
2. 市级边界随 OSM 数据更新与瓦片简化：z9 的几何有约数公里的化简误差，缩放越大越精确；瓦片最高 z14，
   z15–z18 由 MapLibre overzoom 复用 z14 几何。
3. 市级只按 `admin_level = 5` 取线，未做人工筛选；瓦片可能存在个别该级的历史/特殊线要素。
4. 港澳台沿用当地 OSM 分级习惯，与本图层语义不完全一致：z13 台北市中心采样中 `admin_level = 5` 线条
   明显密集（162 条，北京同尺度仅 13 条），说明该级在台湾对应更细的划分；香港中环 17 条、澳门半岛 10 条。
   这三地会出现比大陆更密的市界观感，本轮不做地区拆分，样式层无法按地理位置过滤。

## 若需要 z6 起显示市界的可行数据方案（本轮未实施）

本轮未新增任何数据文件，因为需要 PM / 用户决策：

1. **新增静态 GeoJSON 市级边界源**：与现有 `china-provinces.geojson` 同源（阿里云 DataV `areas_v3` 地级市
   边界，需要按省级 `{adcode}_full.json` 聚合），作为独立 GeoJSON source 并以 `minzoom: 6` 渲染，可与瓦片
   市界在 z9 以上二选一。代价：新增数 MB 静态资源与抓取 / 简化流程；本轮只读对比显示 DataV 与 OSM 的省界
   顶点存在约 14 km 量级的中位偏差，叠加使用会出现两套边界错位的观感，需要先确定以哪套为准。
2. **重建瓦片**：在低缩放保留 `admin_level = 5`（需要重新提取 OpenMapTiles 数据或自定义瓦片），属于外部地图
   服务变更，不在本应用范围内，也需要单独排期。

## 后果

- 玩家在 z9 及以上缩放时能看到地级市边界，且明显轻于省界；z6–z8 仍是「省界 + 国界」的现有观感，省界行为不变。
- 只改两套样式 JSON，没有新增代码路径、契约、后端接口、依赖或测试，也没有新增静态数据文件。
- 若后续决定补 z6–z8，按上一节的方案另行落地。

## 验证

- `validateStyleMin`（`@maplibre/maplibre-gl-style-spec` 26.6.0）校验两套样式：注入运行时才生成的
  `openmaptiles` 矢量源后 **0 error**；未注入时报的唯一错误是全部 `openmaptiles` 图层缺少该源，属于既有的
  运行时注入设计，与本次新增图层无关。
- 图层顺序断言：两套样式构建产物中 `china-city-boundaries` 索引小于 `china-province-boundaries`。
- `pnpm --filter @terralens/web exec tsc -b --force --pretty false`：通过（0 error）。
- `pnpm --filter @terralens/web build`：通过；`apps/web/dist/maps/*.json` 已包含新图层。
- 数据侧：只读采样确认 z9 起存在 `admin_level = 5`，z11 起才出现 7/8，z6–z8 无 5/6；见上文第 2 节。
- **未运行**浏览器 E2E（本轮冻结，未授权）与任何浏览器自动化，因此**未做真实渲染的像素级 / 视觉核对**；
  也未启动、重启或部署 MapTiler，颜色与线宽的实际观感需现场或授权执行者目视复核。

## 补充（2026-11-16 后续修复：线上「看不到市界」）

### 现象与排查

用户反馈部署后页面地图看不到市界。逐项只读排查结果：

1. **样式引用唯一**：全部正式地图入口只有 3 处，且都经由 `LocationPicker`
   （`apps/web/src/components/room/question-editor-dialog.tsx`、`player-question-view.tsx`、`result-panel.tsx`），
   该组件统一传 `styles={localMapStyles}`，不存在第二套样式、`styleUrl`、远程样式或 mapcn 默认 Carto 样式覆盖。
2. **线上 bundle 不是旧的**：样式由 `apps/web/src/lib/map-styles.ts` 静态 import `apps/web/public/maps/*.json`，
   构建期内联进 `assets/index-*.js`；运行时**不会**请求 `/maps/*.json`。实测线上 bundle（`index-3xNaq4AC.js`）
   内含 `china-city-boundaries` **2 次**（light + dark），`minzoom` 9、`admin_level = 5`、0.45/0.7/0.9 线宽、
   0.55 透明度与源 JSON 完全一致，故**不是旧 bundle、也不是样式未引用的问题**。
   推论：只核对 `/maps/*.json` 或只看产物 JSON 无法证明运行时生效，必须核对实际 bundle 内容。
3. **真正根因 = 可见条件**：图层 `minzoom: 9`，而瓦片 z6–z8 不含 `admin_level = 5`（本 ADR 第 2 节已证）。
   各入口的初始 / 自动缩放决定用户是否落在 z9+：
   - 题目编辑：`initialZoom` 4；读取照片 GPS 或点选后 `focus` 触发 `flyTo` 到 `zoom >= 11.5` → **可见**。
   - 玩家作答：`initialZoom` 4，无 `focus`、无自动放大 → 初始必然看不到市界，需手动放大到 z9+ 才出现。
   - 本题结果 / 历史：`fitMarkers`，单标记 `flyTo` z10（可见）；多标记 `fitBounds(maxZoom: 11)`，
     提交点分散到全国时实际 zoom 常落在 4–8 → 看不到市界。
4. **叠加因素**：z9 时 0.45px 线宽 + 0.55 透明度 + 接近底图的颜色，即使 z9+ 也偏淡，用户不容易判断是否存在。

### 决策（本轮）

只做**可辨度增强**，不改 `minzoom`、不新增数据、不改入口缩放策略：

- `line-width`：z9 `0.7`、z12 `1.0`、z14 `1.35`（原 0.45 / 0.7 / 0.9）。
- `line-opacity`：明色 `0.70`、暗色 `0.72`（原 0.55）。
- `line-color`：明色 `#94a9b9` → `#8299ad`，暗色 `#5d7285` → `#7d93a7`（提高与底图的对比，仍弱于省界）。
- 省界保持 `1.8px` / `0.85`，市界在所有缩放级别仍更细、更淡（z14 时 1.35 < 1.8），层级仍在省界以下。
- `minzoom` 保持 9：**不承诺低于数据存在级别显示**；z6–z8 没有该级数据，调低 `minzoom` 只会得到空图层。

### 后果与限制

- 玩家 / 结果页仍需缩放到 z9+ 才会出现市界；这是数据可用级别的硬约束，不是样式 bug。
- 因为样式内联进 bundle，后续任何样式改动都必须 `pnpm build:web` 重建并同时发布 `web/` 与 `maps/` 目录。
- 本轮未跑 E2E / 浏览器自动化 / 数据核验，未触碰 MapTiler、`pre-test-mapcn/`；实际观感仍需现场目视复核。

## 补充（2026-11-16 后续修复：城市名用 `rank` 当行政级别会永久丢城）

### 问题

上一轮新增的 `city-labels-major` 用 `class = city AND rank <= 8 AND` 名称后缀排除 区/县/旗/镇/乡/村 来近似「主要城市」，
同时把旧 `city-names` 收窄为 `town/village/hamlet/suburb/neighbourhood`（不再含 `class = city`）。

PM 复核指出这是**数据语义错误 + 覆盖漏洞**：`place.rank` 是 MapTiler 的**重要性排序**，不是行政级别。
真实地级市也可能拿到较大 rank（已取样：黄冈市、鄂州市 `rank = 11`），它们既不满足 `rank <= 8`，
又已被移出 `city-names`，于是**在所有缩放级别永久没有名称**。用 `rank` 阈值 + 中文后缀推导行政级别，
既会漏掉地级市，也会把「XX区」「XX县」当城市名排除或保留得不可控。

### 决策

不做任何新的数据调查、不引入外部城市清单、不推导行政级别。改为**两层互斥覆盖**，
文档口径统一称「主要城市」与「其他城市」，**不声称数据能精确区分地级市**：

1. **`city-labels-major`（保留，主要城市优先层）**
   - `filter` 不变：`class = city` + `has rank` + `rank <= 8` + 名称非 区/县/旗/镇/乡/村（保留「地区」）。
   - `minzoom` 6、无 `maxzoom`、`text-allow-overlap: false`、`symbol-sort-key = coalesce(rank, 20)`、字号 10→15。
   - 定位：**主要城市优先**，先占位。
2. **`city-labels-secondary`（新增，兜底层）**
   - `filter` = `["all", ["==" ["get","class"], "city"], ["!", <major 的完整 filter>]]`，
     即**精确等于 major 在 `class = city` 内的补集**：涵盖 `rank > 8`、**`rank` 缺失**、
     以及被后缀规则筛掉的所有 `class = city` 要素。
   - `minzoom` 8、**无 `maxzoom`**、`text-allow-overlap: false`、`symbol-sort-key = coalesce(rank, 20)`、
     字号 9→12（明显小于 major），halo 1.3（小于 major 的 1.5），颜色与 major 相同。
   - 定位：**兜底**，保证 rank 11 的黄冈 / 鄂州与 `rank` 缺失的 city 仍有标注路径。
3. **互斥 + 优先级由图层顺序保证**
   - 两套样式数组顺序均为 `… china-city-boundaries → china-province-boundaries → city-labels-secondary → city-labels-major → city-names → china-province-names`。
   - MapLibre 的符号避让按图层**从上到下**处理：数组中越靠后的图层越在上层，先参与碰撞占位。
     因此 **major 必须排在 secondary 之上**（数组更后），才能做到「主要城市优先、兜底让位」。
   - 两个 filter 互为补集，同一城市**不可能同时命中两层**，不会出现双标签。
4. **不动的部分**：市界画笔（z9 `1` / z12 `1.3` / z14 `1.55`，opacity 明 `0.80` / 暗 `0.82`）、
   省界（`1.8px` / `0.85`）、道路 / POI 样式、`pre-test-mapcn/`、MapTiler 服务、入口初始缩放。
   `city-names` 仍只保留 `town/village/hamlet/suburb/neighbourhood`，`minzoom` 12。

### 后果与限制

- rank 11 的黄冈、鄂州以及 `rank` 缺失的 `class = city` 要素恢复标注能力；主要城市仍优先、字号更大。
- 后缀规则仍会把「XX区 / XX县」等从 major 挪到 secondary（不再永久丢失），但**这不等于准确的行政级别判定**：
  数据只有 `class` 与 `rank`，无法保证 secondary 里全是不该算主要城市的地级市。文档与 UI 不承诺行政级别精度。
- 仍未做浏览器 / 投影 / 手机端视觉核验；小字号的实际可读性、密集区域避让效果需现场目视复核。
