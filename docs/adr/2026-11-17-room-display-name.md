# ADR 2026-11-17：房间展示名称

- **状态：已接受并实现（contracts 构建、schemas、迁移检查、typecheck、后端 / 前端测试与 build 实际通过；未运行浏览器 E2E，未部署）。**
- **日期：2026-11-17。**
- **范围：`packages/contracts`、`apps/server`（schema / 迁移 / 房间与赛次视图 / SSE / 设置路由）、`apps/web`（设置卡、房主与玩家顶部标题）、`docs/api.md`、`docs/data-model.md`、`docs/product-requirements.md`。**

## 背景

房间号是六位数字，投屏和手机顶部只能看到号码，现场难以区分房间或给活动命名。需要一个轻量的房间展示名称，不引入账号、不改变房间号与管理 Key，也不把名称塞进设置 JSON。

## 决策

1. **独立 SQL 列**：`rooms.display_name TEXT NOT NULL DEFAULT ''`。迁移 `0005_broad_namora` 为旧房间补空串；新房间默认空串。名称不写入 `settings_json`，避免设置规范化和旧数据清理影响名称。
2. **服务端权威校验**：PATCH `/api/rooms/:joinCode/settings` 新增可选 `displayName`；服务端 trim 首尾空白，按 **Unicode 码点** 最多 60 个（`Array.from` 计数，emoji 计 1），非字符串返回 400。只提交 `displayName` 是合法 PATCH；既无设置字段也无名称返回 400。
3. **沿用现有权限与锁定**：仅该房间管理 Cookie 可改；等待阶段允许，`answering` / `question_result` 返回 409 `room_locked`。复制房间继承来源名称；创建房间也接受可选名称。
4. **公开传输**：`PublicRoomInfo`、`RoomAdminView` 输出 `displayName`；`SessionAdminView` / `SessionPlayerView` 输出 `roomDisplayName`（房间当前值，不做赛次快照）；SSE `room-state` 也带 `roomDisplayName`。名称变更在等待阶段触发一次安全摘要推送，客户端随后拉完整视图。
5. **展示回退**：房主页顶部与玩家页顶部优先显示名称；空串时保留原标题（房间号）。长名称使用可换行布局，手机顶部不截断；设置卡提供输入、字符计数与超限提示，保存沿用现有设置表单。
6. **不做**：不改房间号 / 管理 Key / 二维码，不新增设置页面或独立端点，不保存历史名称快照，不运行浏览器 E2E。

## 后果

- 现场可直接用活动名称识别房间；旧房间无需操作即显示原房间号，行为兼容。
- 名称修改与设置修改共享 PATCH 和锁定规则，减少权限分支；名称不进入 `settingsJson`，旧设置清理逻辑无需扩展。
- 公开信息与 SSE 增加字段属于契约变更，旧前端忽略新增字段仍可工作；新前端已同步映射。
- 已知边界：名称不是唯一键，不做敏感词或重复检查；历史赛次页面不保留旧名称，只显示房间当前名称；实体手机长名称换行与投屏效果需现场复核。

## 验证

实现后运行 contracts 构建、`pnpm schemas`、`db:generate` / `db:check`、`pnpm typecheck`、`pnpm test:server`、`pnpm test:web`、`pnpm build`。新增后端用例覆盖默认空串、trim、60/61 码点、非字符串、仅名称 PATCH、等待同步、进行中锁定、复制继承、旧行默认值与 SSE；前端用例覆盖 trim 保存、码点计数与锁定态。实际结果见 `docs/acceptance.md` 对应小节；未运行浏览器 E2E，未改动 MapTiler。
