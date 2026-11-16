# ADR 2026-11-16：房间城市搜索开关

- **状态：已接受并实现完成（契约 / 服务端 / 前端 / 297 条离线清单 / 测试 / 文档均已落盘）。**
- **日期：2026-11-16。**
- **范围**：房间设置、玩家答题地图、前端本地城市清单。

## 背景

线下活动以中国城市为主，玩家在答偏远地区题目时很难仅靠拖动 / 缩放地图定位到大致城市。需要在**不改变选点与提交语义**的前提下提供一个可选的辅助视野定位工具。用户明确决定：新增房间设置允许是否开启城市搜索；开启后玩家答题地图显示放大镜 icon，点击可搜索城市；选择搜索结果只 `flyTo` 移动地图焦点，不选择 / 修改坐标、不提交答案。

搜索必须使用本地静态城市清单，不调用外部搜索 API；范围与证据由数据负责人维护，固定文件为 `apps/web/src/data/city-search-places.json`。最终交付范围已确定为 **297 条**（293 个地级市 + 4 个直辖市省级点位），自治州、地区、盟、港澳台与省直辖县级单位不在范围（详见 `docs/data/city-search-places.md`）。

## 决策

1. **设置字段。** `RoomSettings` 增加 `enableCitySearch: boolean`，默认 `false`。`UpdateRoomSettingsRequest` 增加同名可选字段；`CreateRoomRequest.settings` 可覆盖。`PATCH /api/rooms/:joinCode/settings` 至少提供 `answerDurationSeconds` / `enableCitySearch` 之一，未提供的字段保持原值；两个都缺失返回 400。
2. **旧数据兼容。** 不新增 SQL 列，设置继续存于 `rooms.settings_json` / `game_sessions.settings_json`。`normalizeRoomSettings` 只在显式 `true` 时开启，缺失、`null`、非布尔值或其他旧数据一律规范化为 `false`；旧房间 / 旧赛次因此默认关闭。
3. **编辑阶段与同步。** 沿用现有规则：只有房间可编辑阶段（没有 `answering` / `question_result` 的进行中赛次）允许修改；修改等待赛次时通过 `syncWaitingSession` 同步设置并推进 `phaseVersion`；进行中锁定，返回 409 `room_locked`。复制房间按规范化后的设置原样复制。赛次创建与开始使用房间当前设置，玩家视图始终下发当前赛次的 `settings`。
4. **前端边界映射。** UI 领域模型的 `RoomSettings.enableCitySearch` / `SessionInfo.enableCitySearch` 与契约同名字段一对一映射；请求体显式写 `enableCitySearch`，不把契约 DTO 直接传入组件。
5. **入口可见性。** 放大镜只在“当前赛次 `settings.enableCitySearch === true`”且玩家处于允许作答状态（已揭题、本题未结束）时渲染；准备期、等待阶段、本题结果与总成绩不提供入口。全屏地图沿用同一浮层，入口随地图容器一起进入全屏。
6. **搜索交互。** 独立的纯查询模块按城市名、所属省份与 `aliases` 匹配并排序（以市名 / 短名为主，不是泛地点搜索，UI 提示只给清单内真实存在的示例城市名）；可访问面板提供输入框、候选列表（城市名 + 省份）、空结果与取消状态，支持键盘上下选择 / Enter 确认 / Escape 关闭。**中文输入法组词期间（`nativeEvent.isComposing` 或 `keyCode === 229`）的 Enter 与方向键直接放行**，不能被当成“确认选择 / 列表导航”，否则会误选城市并挡住候选词确认。选中候选项只调用地图 `flyTo`（约 9–10 级）并关闭面板，**没有写入 `onChange`、marker 或提交接口的代码路径**。
7. **面板形态与独立性。** 面板是 `fixed` 视口居中 + `max-h-[calc(100dvh-2rem)]` 限高、内部可滚动的浮层，带遮罩，手机与页面内全屏都可用；不退回会被地图容器 `overflow` 裁掉的绝对定位长列表。地图上只有一个放大镜入口按钮，作为 `LocationPicker` 容器内的**独立绝对定位兄弟层**渲染（本 ADR 实现时不依赖页面内全屏工具栏；当前工作区中它位于全屏按钮左侧以免重叠），因此可在普通地图与页面内全屏两种状态下使用，也不与图片预览 / 全屏迭代互相耦合。
8. **数据清单。** `apps/web/src/data/city-search-places.json` 为 `{ id, code, name, province, provinceCode, kind, lon, lat, aliases }` 数组，随前端构建打包，共 297 条（`prefecture-city` 293 + `municipality` 4，31 个省级单位）。生成脚本 `scripts/generate-city-search-places.mjs` 与数据口径 / 来源 / 审计文档 `docs/data/city-search-places.md` 一并交付；前端只读该 JSON，不在运行时生成或覆盖。

## 后果

- 房主可按活动难度选择是否给玩家城市级视野辅助；默认关闭，不改变既有房间行为。
- 旧数据库无需迁移即可升级：缺少字段的 JSON 读取为 `false`，等待赛次同步与复制也写入规范值。
- 搜索只是视野辅助，不参与评分，不会误改玩家已选坐标或已提交答案；服务端提交校验保持不变。
- 城市清单是构建期静态资源，搜索离线可用、无外部依赖、无额外隐私泄漏；清单口径与准确性由数据负责人维护，代码侧只做结构规范化（丢弃结构不完整的记录、按 `id` 去重），个别脏数据不会让 UI 崩溃。
- 前端地图组件已有图片预览 / 页面内全屏迭代，本轮尽量新增独立 `city-search` 模块与小组件，只在 `LocationPicker` 与玩家视图做最小接线，避免覆盖并行改动。

## 验证

真实执行结果（不是计划）：

- 后端 `pnpm test:server`：**17 files / 85 tests passed**，新增 `apps/server/test/room-city-search.test.ts` 8 例——新房间默认 `false`；仅提交 `enableCitySearch` 的 PATCH 成功、持久化并在管理视图回读；非布尔值（含字符串 `"true"`）与空 PATCH 返回 400；非本房间管理会话 401 / 跨房间 403；等待赛次同步开关并推进 `phaseVersion`；进行中修改返回 409 `room_locked`；复制房间保留开关；旧 `settings_json` 缺少字段时房间 / 赛次视图均为 `false`。（该轮之后只改前端与文档，未重跑后端。）
- 前端 `pnpm test:web`：**16 files / 86 tests passed**，本轮新增 4 files / 20 例——纯查询模块（名称 / 省份 / aliases / limit / 脏数据 / 入口 gate）、设置卡开关、城市搜索面板交互（含中文输入法组词守卫）、`LocationPicker` 接入层（选中只 `flyTo`；已有选点与 marker 时搜索不改坐标、不触发 `onChange`）。
- 变异验证：删除输入法守卫后组词用例失败，恢复后通过，证明断言非空跑。
- `pnpm typecheck`（contracts + web + server）、`pnpm schemas`（55 个）、`pnpm build` 均 exit 0；`git diff --check` 无空白错误。
- 构建产物核验：`dist` bundle 命中 `搜索城市` / `enableCitySearch` / 输入提示等 marker，297 个城市名全部打包。
- 未执行已冻结的浏览器 E2E，未启动 / 重启 MapTiler，未修改原型；真机输入法与面板触摸滚动属现场复核项，逐项证据见 `docs/acceptance.md` 第 19 节。
