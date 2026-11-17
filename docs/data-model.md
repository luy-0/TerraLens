# TerraLens 数据模型

更新日期：2026-11-14。本文整理 MVP 已实现的数据实体与关系；字段名以 `apps/server/src/db/schema.ts` 为准。实际接口 DTO 见 `packages/contracts` 与[接口说明](./api.md)。

## 技术与存储

- 使用 TypeScript、React 前端和 Node.js 后端，单体仓库划分为 `apps/web`、`apps/server`、`packages/contracts`。工程选型见[技术方案](./technical-design.md)。
- SQLite（better-sqlite3 + Drizzle）保存结构化数据，WAL、外键开启；SQL 迁移位于 `apps/server/drizzle`，启动时自动执行。
- 图片展示图保存到服务器持久化目录 `STORAGE_DIR`，数据库记录相对路径和元数据；原图不保存到公开目录。
- 一个房间可以开展多个赛次，同一时间最多一个未结束赛次，支持提前准备和以后复用。无需注册、密码、邮箱或账号找回服务。
- 时间列保存 Unix epoch 毫秒，API 输出 UTC ISO 8601。
- 不建立 Guest、Round、题目内容快照或独立赛事参与者实体。

## 核心实体

| 实体／表名 | 主要字段与职责 |
| --- | --- |
| 玩家 `players` | `id`、`nickname`、`created_at`；新浏览器自动生成玩家身份，浏览器凭证用于恢复身份。 |
| 玩家会话 `player_sessions` | `token_hash`、`player_id`、`created_at`、`expires_at`；浏览器 Cookie 摘要，有效 30 天。属于技术基础设施。 |
| 房间 `rooms` | `id`、`join_code`、`display_name`（展示名称，非空默认 `''`）、`management_key`（Key 原值，可空；仅旧库行在补录前为空）、`management_key_hash`（历史兼容摘要，新房间为空串）、`question_ids`、`settings_json`、创建及修改时间；保存有序选题列表和设置（作答时长、城市搜索与精确搜索开关）。题数与就绪数由 `question_ids` 与题目状态派生。 |
| 管理会话 `admin_sessions` | `token_hash`、`room_id`、`created_at`、`expires_at`；按房间生效的 7 天管理 Cookie 摘要。属于技术基础设施。 |
| 赛次 `game_sessions` | `id`、`room_id`、房间内序号、阶段、有序题目列表、设置、评分规则版本、玩家 ID JSON 名单、当前索引、已结算索引、阶段版本、开始／截止／结束时间及检查点；记录一次实际游戏。 |
| 题目 `questions` | `id`、`owner_room_id`、可空的 `image_id`、`status`、`location_name`、可选地点简介 `description`、仅房主可见的 `notes`、答案经纬度、标签 JSON、创建者及创建／修改时间。 |
| 图片资源 `image_assets` | `id`、上传来源 `owner_room_id`、文件路径、媒体类型（实现为 `image/webp`）、文件大小、宽高；保存展示图引用和元数据。复制房间可共享同一资源。 |
| 作答记录 `submissions` | `(game_session_id, question_id, player_id)` 联合主键、提交经纬度、提交时间、更新时间和 revision、距离误差、得分；为成绩汇总提供依据。 |
| 幂等键 `idempotency_keys` | `key`、`session_id`、`action`、`created_at`；阶段动作重试去重。属于技术基础设施。 |

## ER 关系

```mermaid
erDiagram
    ROOM ||--o{ QUESTION : "拥有并管理"
    IMAGE_ASSET o|--o{ QUESTION : "被引用"
    ROOM ||--o{ GAME_SESSION : "开展"
    GAME_SESSION ||--o{ SUBMISSION : "包含"
    QUESTION ||--o{ SUBMISSION : "对应"
    PLAYER ||--o{ SUBMISSION : "提交"
    PLAYER ||--o{ PLAYER_SESSION : "浏览器身份"
    ROOM ||--o{ ADMIN_SESSION : "管理会话"
    GAME_SESSION ||--o{ IDEMPOTENCY_KEY : "阶段动作"
```

- 一个房间拥有多个题目；题目由所属房间的管理会话授权编辑。创建者 ID 只记录来源，不承担长期权限验证。
- 房间的选题列表 `question_ids` 使用有序 JSON 数组，例如 `["q3", "q1", "q8"]`，数组位置即出题顺序。后端校验元素属于本房间、无重复；开始赛次前校验数量与 ready 状态。JSON 元素不受普通外键约束。
- 一个题目最多关联一张图片；空白或草稿题目可以没有图片。多个题目可引用同一图片资源，复制房间时共享文件而不复制原图。
- 每条作答关联一个赛次、一个题目和一个玩家。联合主键为 `(game_session_id, question_id, player_id)`；不同赛次互不覆盖。
- 赛次保存本场题目列表、顺序、设置和玩家 ID 名单。玩家名单使用轻量 JSON 数组，包含已加入但未作答者；未作答者在排名中计 0 分，不新建参与者实体。
- 每位玩家每题保留一条最终作答，结束作答前允许修改；刷新后服务端按当前玩家返回 `me.submission`。

## 状态、权限与复用

题目仅有三个状态：

| 状态 | 含义 |
| --- | --- |
| `empty` 空白 | 已创建题目记录，尚未填写内容。 |
| `draft` 草稿 | 已上传图片或填写部分内容，尚未完成。 |
| `ready` 已就绪 | 图片可用、地点名称、标准答案与坐标完整，已确认完成，可以用于组题。 |

- `description` 是可选地点简介，支持 Markdown，仅答案阶段展示，默认空字符串；准备与答题阶段对玩家恒为空。`notes` 仅房主可见。两者是独立列，不得互相映射。
- 内容变更后，原本 `ready` 的题目在未显式重新确认时回到 `draft`；`description` 不参与 ready 条件。
- 房间 / 赛次设置只保存每题作答时长（默认 60 秒，10–1800 秒）、城市搜索开关 `enableCitySearch` 与精确搜索开关 `enablePreciseSearch`（均默认 `false`），设置字段写在 JSON 字段中，不单独建表；展示名称是独立列，见下段。旧数据缺少 `enablePreciseSearch` 时读取规范化为 `false`，缺少 `enableCitySearch` 同样为 `false`；`enablePreciseSearch=true` 时强制 `enableCitySearch=true`，赛次同步与复制沿用同一规范。题数不是设置字段：`question_ids` / 赛次题目列表长度即题数，`RoomAdminView.questionCount` 与 `readyQuestionCount` 是只读派生值；不再有默认 10 题或 1–100 上限。旧数据 `settings_json` 中的 `questionCount` 由迁移 `0003` 清理，读取时也会丢弃；历史赛次题列表与已结算成绩不受影响。

  房间展示名称 `display_name` 是独立 SQL 列，不进入 `settings_json`：迁移 `0005` 增加 `NOT NULL DEFAULT ''`，旧房间自动为空串，新房间默认空串；服务端 trim 首尾空白并按 Unicode 码点限制最多 60 个。仅等待阶段可改，进行中锁定；复制房间继承来源名称。公开房间信息、SSE `room-state` 与赛次视图分别以 `displayName` / `roomDisplayName` 输出当前值，不做赛次快照。
- 等待阶段可修改设置 / 题序并同步到等待赛次；`answering` / `question_result` 锁定本场题目、顺序和设置，所用题目内容不可改。未使用题目仍可准备。
- 倒计时结束或手动结束本题后展示本题结果，下一题与总成绩只由房主手动触发。

玩家分享入口只包含房间号等加入信息，不包含管理 Key。管理 Key 按用户明确决定保存原值（唯一），可由该房间的有效管理会话在管理页再次查看和复制；旧库只有摘要的行保留 `management_key_hash`，验证成功后补录原值并清空为 `''`，绝不把摘要当明文。管理会话按房间生效。同一浏览器对某房间持有效管理 Cookie 时不能在该房间加入 / 提交或进入排名，但在其他房间可作为玩家。Key 丢失且无有效管理会话时仍无法恢复管理权限；MVP 无 Key 轮换。

再次开赛创建新赛次，房间号与管理 Key 不变，保留历史赛次和作答。复制房间是独立操作，会复制设置、展示名称与全部题目内容并生成新房间号和 Key，不复制赛次、提交或历史；共享图片资源。

不建立题次（Round）实体，不保存题目内容快照。当前题目、截止时间、阶段、版本和玩家名单属于赛次运行状态，作为检查点持久化。重启后答题已超时则结算本题并停留在结果阶段，不连续跳题。历史展示题目**当前内容**（`description` / `location_name` / `answer` / 图片）；已结算距离与得分在提交时固化，不重算。被任何赛次使用的题目禁止删除，避免历史引用断裂。

图片 `/api/images/:id` 不是公开静态资源：管理端可读本房间上传或本房间题目引用的资源；已加入玩家按赛次进度读取（finished 全部、answering / question_result 当前及已结算，未来题拒绝）。

## 暂不引入与待定事项

- 不建立独立的赛事参与者表；赛次 JSON 名单已覆盖已加入未作答者。当前在线状态由 SSE / 视图派生，不持久化在线标记。
- 排行榜由赛次名单与作答记录汇总，不单独建表。按距离评分，未作答 0 分，总分相同并列（competition ranking）。
- 标签用题目中的字符串数组保存，不建立标签表。
- 仍待处理：管理 Key 轮换、管理登录限流、房间容量上限、取消等待赛次接口、孤儿图片清理与数据保留策略。浏览器身份失效不应连带删除历史作答。


## 评分设置兼容（2026-11-17）

房间设置增加 `scoreDecayMeters`（D，整数米，1–100000000），默认 10000000。复用房间及赛次 settings JSON，无 SQL 迁移；旧值缺失按默认值读取。等待阶段可保存并同步赛次，开赛后锁定；正式提交使用赛次 D，历史分数保持冻结。房间设置包含“基本设置 / 记分测试”子 Tab，共享同一 D 草稿；测试地图选 A、B 两点并实时显示距离、得分和代入公式，修改 D 即时重算，保存后用于比赛。题目测试与结果页使用相应房间 / 赛次 D。
