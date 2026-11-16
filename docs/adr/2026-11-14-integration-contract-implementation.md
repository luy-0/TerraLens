# ADR 2026-11-14：集成边界决策的后端落地

- **状态：已接受并实现。**
- **日期：2026-11-14。**
- **上游决策：`docs/adr/2026-11-14-integration-boundaries.md`（PM 已接受）。**

## 落地范围

### 1. 独立公开 `description`

- 数据库迁移 `0001_amused_fixer.sql` 为 `questions` 增加 `description text NOT NULL DEFAULT ''`。
- `QuestionAdmin`、`CreateQuestionRequest`、`UpdateQuestionRequest`、`QuestionListResponse`、`SessionQuestionPublic`、`QuestionResultQuestion` 均包含 `description`。
- `QuestionService.create/update/list` 与 `SessionService.toPublicQuestion/questionResultQuestion`、复制房间、历史/结果全部映射同一字段。
- `description` 与 `notes` 完全独立；`notes` 只出现在管理 DTO。更新 `description` 不覆盖 `notes`，反之亦然；未提供默认 `''`。
- `ready` 条件不变：图片、地点名称、答案坐标、确认状态；`description` 不阻塞 ready。

### 2. 玩家本人最后提交

- `SessionPlayerView.me.submission: OwnSubmission | null`。
- 服务端按 `(session, currentQuestion, currentPlayer)` 查询；只返回当前玩家当前题最后一次成功提交。
- 未提交、waiting、无当前题时为 `null`。
- 提交响应与玩家视图使用同一映射；不含 `distanceKm` / `score`，不含他人坐标。
- 已有 `hasSubmitted` / `submittedAt` 保留用于兼容；权威坐标恢复使用 `me.submission`。
- SSE 摘要仍不含坐标；重连后拉完整玩家视图。

### 3. 房间级管理权限

- 管理 Cookie 绑定房间；`IdentityService.requireAdmin` 校验房间 ID。
- 同房间 join/submit → 403 `host_cannot_play`；其他房间允许玩家。
- 管理登录移除同浏览器玩家当前未结束赛次名单及提交。
- 排名不包含房主；玩家 / 管理员跨房权限不成立。
- 详见 `docs/adr/2026-11-14-identity-and-room-scope.md`。

### 4. 默认 60 秒可配置

- `DEFAULT_ANSWER_DURATION_SECONDS = 60`，边界 10–1800。固定 `questionCount` 设置与 1–100 边界已由 [2026-11-16-question-count-derived](./2026-11-16-question-count-derived.md) 移除，题数由有序选题列表派生。
- 测试覆盖默认值与非默认值（10s 测试、90s 可配置路径）；deadline 由服务端计算。

### 5. 严格 contracts 与确定路径

- contracts 新增 `API_PATHS`，覆盖全部端点；前端不再维护临时 endpoint map。
- 所有路由实现与 `docs/api.md`、`API_PATHS` 一致。
- 请求体 `additionalProperties: false`，未知字段 400；前端边界显式映射。
- `pnpm schemas` 生成 Draft-07 JSON Schema；`packages/contracts/README.md` 说明用法。

### 6. 生产静态与地图

- 单 Node 提供 SPA、`/maps/`、严格 `/map-tiles`、API、图片、SSE。
- `/admin` 404；不代理 MapTiler 管理端点。
- 详见 `docs/adr/2026-11-14-production-serving-and-map-proxy.md`。

## 偏离 / 实现选择说明

| 主题 | 说明 |
| --- | --- |
| 等待阶段可编辑 | 产品要求“进行中的赛次锁定”；本实现把 `waiting` 视为未开始，允许修改设置 / 题序并同步，`answering` 起锁定。已在 ADR 记录。 |
| 图片授权 | 初始方案未明确图片读取权限；独立安全审计要求按房间 + 赛次进度。本实现采用更严格的 404 授权。 |
| 房主移除 | 管理登录会删除同浏览器玩家当前未结束赛次提交；保证房主不排名，属于实现选择。 |
| 单浏览器单管理房间 | 一个 `tl_admin` Cookie 只保留一个房间；不同房间用不同浏览器 / 会话。MVP 接受。 |
| 历史房主追溯 | 不追溯删除已结束赛次中的房主玩家；不重写历史。 |
| 未实现 | Key 轮换、管理登录限流、孤儿图片清理、取消等待赛次接口。 |

## 验证

- `apps/server/test/pm-state-audit.test.ts`（11/11）：description 贯通、本人提交恢复、原有 9 项状态边界。
- `apps/server/test/integration-contract.test.ts`：HTTP 边界 description/notes、`me.submission`、跨房间玩家。
- `apps/server/test/pm-image-access.test.ts`：图片授权。
- `apps/server/test/production-static.test.ts`：静态 / 地图代理。
- 完整 suite：`pnpm test:server`。
