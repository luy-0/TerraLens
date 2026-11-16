# ADR 2026-11-16：精确搜索（Photon 联网）扩展

- **状态：已接受并实现完成（契约 / 服务端 / 前端 / 测试 / 文档已落盘）。**
- **日期：2026-11-16。**
- **范围**：房间设置、玩家答题地图搜索面板、前端 Photon 直连。

## 背景

上一轮城市搜索只查 297 条本地城市清单，只能把地图移动到城市范围。线下活动仍需要在不选点、不提交答案的前提下，把视野定位到更精确的地点（景区、街道、乡镇）。用户明确决定：新增房间设置 `enablePreciseSearch`（UI 标签“允许精确搜索”），开启后同一个放大镜面板在本地城市候选之外，联网查询 Photon 的精确地点；关闭时保持纯本地城市搜索。

## 决策

1. **两个独立开关。** `RoomSettings` 增加 `enablePreciseSearch: boolean`，默认 `false`；`UpdateRoomSettingsRequest` 增加同名可选字段，仍可只改一项。旧房间 / 旧赛次缺少该字段时规范化为 `false`，已有 `enableCitySearch` 原值保留。不新增 SQL 列，继续存 `settings_json`。
2. **精确搜索必定包含城市搜索。**
   - `normalizeRoomSettings`：`enablePreciseSearch === true` 时强制 `enableCitySearch = true`；只有显式 `true` 才开启。
   - `mergeSettings`：`enablePreciseSearch=true` 会同时把 `enableCitySearch` 设为 `true`；矛盾请求 `enableCitySearch=false + enablePreciseSearch=true` 以精确搜索为准（两者均 `true`）；关闭 `enableCitySearch` 且没有显式 `enablePreciseSearch=true` 时精确搜索一并关闭；只关闭 `enablePreciseSearch` 时保留城市搜索。
   - `validateSettings` 校验两者为布尔且 `precise => city`。
3. **网络边界严格校验。** 两个开关在路由 `preValidation` 阶段按原始 JSON 类型检查，字符串 `"true"` / 数字 / `null` 一律 400，不接受 Fastify 隐式类型转换。未提供的字段保持原值，两个都缺失仍返回 400。
4. **沿用既有阶段与同步规则。** 等待阶段可改并同步到等待赛次、推进 `phaseVersion`；`answering` / `question_result` 进行中锁定（409 `room_locked`）；复制房间按规范化设置复制；玩家使用当前赛次下发的两个字段。
5. **前端一对一映射。** `RoomSettings` / `SessionInfo` 的 `enablePreciseSearch` 与契约同名字段一一映射，请求体显式写出；设置卡两个开关使用同一套联动规则（开精确开城市、关城市关精确、只关精确保留城市）。入口仍只在已揭题且本题未结束时显示。
6. **搜索实现保持简单。**
   - 浏览器直接 `fetch https://photon.komoot.io/api/?q=...&limit=8&lang=default`，不新增服务器代理 / 端点 / 依赖，也不部署 Photon。
   - 输入防抖约 400ms；每次请求用 `AbortController`，组件另设 6 秒超时；换词、关闭面板、切题（`resetKey`）或关闭精确开关都会取消旧请求，迟到结果按请求代次丢弃，不闪回。
   - 精确模式合并“本地城市候选 + Photon 地点”，按坐标去重；远端候选展示名称与简短行政区 / 街道地址。关闭精确开关时不发任何 Photon 请求。
   - 结果只 `map.flyTo`：城市约 9.6 级、精确地点约 14 级；不触发 `onChange`、不移动 marker、不提交答案。
   - 失败 / 超时显示明确提示并保留本地城市候选；保留中文输入法 composition 守卫与固定限高面板。
7. **产品口径。** 精确搜索名称只是产品选项，不承诺搜索结果是准确答案；面板简短提示联网与公共服务可用性不作保证（<https://github.com/komoot/photon>）。

## 后果

- 房主可按活动难度在纯本地城市搜索与联网精确搜索之间选择，默认两者都关闭，旧房间行为不变。
- 不引入后端外部依赖或新服务；Photon 公共服务的请求量与可用性不由本项目保证，失败时自动降级。
- 搜索仍只是视野辅助，不参与评分，也不会修改玩家已选坐标或已提交答案。
- 与并行未提交的图片预览 / 页面内全屏改动保持解耦：搜索叠层仍是独立组件，本 ADR 不修改全屏与地图样式实现。

## 验证

- 后端 `pnpm test:server`：**17 files / 87 tests passed**；`room-city-search.test.ts` 覆盖默认、创建、PATCH 联动矩阵、严格类型、权限、等待同步、进行中锁定、复制、旧数据规范化（含 `precise=true` 强制 `city=true`）。
- 前端 `pnpm test:web`：**17 files / 102 tests passed**；覆盖设置卡联动、精确禁用不发 fetch、合并本地与远端、失败保留本地、换词迟到隔离、关闭 / 切题取消、精确结果只 `flyTo` 且已有坐标 / marker 不变、Photon 结果映射与 WGS84 校验。
- `pnpm build:contracts`、`pnpm schemas`（55 个）、`pnpm typecheck`、`pnpm build` 通过；未运行已冻结的浏览器 E2E。
- 逐项证据见 `docs/acceptance.md` 第 20 节；部署记录见 `docs/deployment-2026-11-16-precise-search.md`。
