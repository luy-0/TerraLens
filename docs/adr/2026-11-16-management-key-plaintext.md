# ADR 2026-11-16：管理 Key 原值保存与房间内再次查看

- **状态：已接受并实现。**
- **日期：2026-11-16。**
- **关联：`docs/adr/2026-11-16-admin-key-only-recovery.md`、`docs/api.md` 3.3 / 3.4、`docs/data-model.md`。**

## 背景

此前实现为了“Key 只显示一次”，只在 `rooms.management_key_hash` 保存 SHA-256 摘要，创建 / 复制后无法再次展示。用户明确决定：**这个 Key 没有必要使用摘要，本身并不是强保密需求，改为原值保存。** 主持人需要在管理页右上角随时查看并复制当前房间的 Key，旧数据也不能因此丢失或触发破坏性迁移。

本决策只改变房间管理 Key；玩家与管理会话 token 仍只保存哈希。

## 决策

1. `rooms` 新增可空、唯一的 `management_key`，保存新房间的管理 Key 原值；新房间不再生成或保存 Key 摘要，`management_key_hash` 写空串 `''`。
2. 保留已有 `management_key_hash` 列的 NOT NULL 约束，仅作历史兼容：旧行在补录前保留非空摘要，验证成功后写入原值并把摘要清空为 `''`。绝不把摘要当明文，也不主动旋转旧 Key。
3. `management_key_hash` 的唯一索引改为 `WHERE management_key_hash <> ''` 的部分唯一索引，避免所有新房间的空串互相冲突。迁移只执行 `ALTER TABLE ... ADD COLUMN`、`DROP INDEX`、`CREATE INDEX`，**不重建 `rooms`**，防止 SQLite `DROP TABLE` 触发外键级联删除题目、赛次、提交与图片资产引用。
4. 全局恢复 `POST /api/admin/session` 先按 `management_key` 原值唯一查找；未命中且旧行 `management_key` 为空、摘要非空时，才回退摘要验证。任一方式成功都补录原值并清空摘要；失败不修改任何字段。
5. 旧版按房间登录 `POST /api/rooms/:joinCode/admin/session` 使用同一 `verifyManagementKey` 逻辑，成功后同样补录；错误 Key 不改变数据或权限。
6. 新增严格房间级接口 `GET /api/rooms/:joinCode/admin/key`：只接受该房间的有效管理会话，返回 `{ managementKey: string | null }` 并设置 `Cache-Control: no-store`。匿名、玩家、其他房间管理会话分别返回 401 / 401 / 403。
7. 管理页右上角“房主”从 Badge 改为可点击按钮，打开管理 Key 弹窗；新房间直接显示 / 复制 / 显隐。旧房间返回 `null` 时提示“此房间创建较早，请输入已保存的管理 Key 验证一次，之后可在这里查看。”，复用按房间登录验证，成功后再次读取。弹窗关闭、切换房间或卸载时清空 React 明文 state，不使用 localStorage / sessionStorage。
8. 首页删除四个 FeatureChip（默认 60 秒 / 题、六位房间号、Key 不进链接与二维码、同分并列），清理失效 import / 组件；页面其余说明保留。创建 / 复制弹窗不再声称 Key 只显示一次。

## 迁移与验证

- 迁移由 Drizzle 生成并 `db:check`；使用 0000–0003 构造真实旧库，插入关联 `image_assets` / `questions` / `game_sessions` / `submissions` / `admin_sessions` / `player_sessions` / `idempotency_keys` 行后执行 0004，逐表计数和引用不变，`PRAGMA foreign_key_check` 为空，旧行 `management_key` 仍为 `NULL`、摘要保留，新房间可多个空摘要并存。
- 后端集成测试覆盖：创建 / 复制原值、原值查询、旧摘要全局恢复与按房间登录两条路径补录、错误 Key 不补录、跨房间 / 匿名 / 玩家拒绝、重启后仍可读取、公开房间与 SSE 不含 Key。
- 前端测试覆盖：弹窗打开显示 / 复制 / 显隐、旧房间补录提示与成功展示、错误 Key 原地重试、首页四个 chip 删除。

## 后果与边界

- 管理 Key 不是强保密密码，不再有“一次性展示”承诺；仍不进入 URL、二维码、公开 DTO、SSE 或浏览器存储。
- 旧库若只保存摘要，用户必须先提供一次原 Key 才能恢复原值显示；无法从摘要反推。
- 若原 Key 丢失且无有效管理会话，仍无法恢复该房间管理权限；MVP 无 Key 轮换。
