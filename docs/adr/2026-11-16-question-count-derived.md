# ADR 2026-11-16：题数由有序选题列表派生

- **状态：已接受并实现。**
- **日期：2026-11-16。**
- **取代**：旧 ADR 中“`questionCount` 默认 10、范围 1–100、开赛时计划题数须等于有序题目数”的固定题数配置。

## 背景

此前房间设置包含 `questionCount`（计划题数），默认 10、范围 1–100；开始赛次时要求“计划题数 = 有序题目数”，否则返回 `question_count_mismatch`。这带来两个问题：

1. 房主准备几道题就要同步维护一个数字，列表与数字不一致时无法开始，容易误操作。
2. 固定 10 题默认值与线性活动实际需要（可能 1 题热身、也可能超过 100 题）冲突，属于多余的配置项。

用户明确决定：房间设置不强制多少题；提交几个题目就几个题目；题数由列表计算得出，而不是实体固定属性。

## 决策

1. **移除固定题数字段。** `RoomSettings` 只保留 `answerDurationSeconds`。`UpdateRoomSettingsRequest`、`CreateRoomRequest.settings` 不再接受 `questionCount`；旧客户端提交该字段返回 400（`additionalProperties: false`）。
2. **题数派生而非存储。** 房间与赛次的题数恒等于有序选题列表 `questionIds` / `questionIdsJson` 的长度。`RoomAdminView.questionCount`、`readyQuestionCount`、会话 / 历史 / SSE 中的 `questionCount` 都是只读派生值。
3. **取消默认题数与 1–100 上限。** 新房间从 0 题开始；`UpdateQuestionOrderRequest.questionIds` 不再有 `maxItems`，`setQuestionOrder` 不再做 100 题上限校验。
4. **开始规则。** 有序列表为 0 时返回 409 `no_questions`；1 题即可开始；所选题目必须全部 `ready`（图片、地点名称、答案完整），否则 409 `questions_not_ready`；重复题目仍拒绝（409 `question_count_mismatch`，仅作防御，契约同时使用 `uniqueItems`）。
5. **列表边界。** 创建题目不会自动进入列表；只有房主显式保存 / 选定的有序列表会进入赛次。未选中的草稿或就绪题目保留在房间中，不会被静默删除或强行纳入。
6. **同步与锁定。** 等待阶段修改列表或作答时长会同步到等待赛次并推进 `phaseVersion`；`answering` / `question_result` 锁定列表、设置和所用题目，修改返回 409 `room_locked`。赛次开始后使用自身 `questionIdsJson`，不随后续房间列表变化而改变。
7. **旧存储兼容。** 迁移 `0003_drop_settings_question_count` 使用 `json_remove` 清理 `rooms.settings_json` 与 `game_sessions.settings_json` 中的 `questionCount`；服务端读取时再通过 `normalizeRoomSettings` 丢弃未知字段。`game_sessions.question_ids_json`、提交记录与已结算成绩不迁移、不重算，历史展示保持原题列表和当前题目内容。

## 后果

- 房主只需准备并在列表中选题，题数自然等于列表长度；1 题与超 100 题都无需额外配置。
- 旧数据库可直接升级：残留 `questionCount` 会被清理，读取路径也不会把该字段透出到 API。
- 历史赛次仍显示当时的题列表与已结算成绩；房间后续列表变化不影响历史。
- 管理页的锁定判断只在 `answering` / `question_result` 生效；`waiting` 赛次下设置、题序和题目仍可编辑，界面提示同步为“等待阶段可调整，开赛后锁定”。
- 旧测试中的 `questionCount` 设置参数改为“生成 N 道题”的测试辅助含义，不再写入房间设置。

## 验证

- `apps/server/test/question-count-derived.test.ts`：
  - 新房间 0 题、设置不含 `questionCount`；
  - 1 题可开始，未选中的就绪题与草稿不进入赛次且不被删除；
  - 0 题不能开始且不推进阶段；
  - 101 题可保存并开始（不受旧上限约束）；
  - 等待阶段列表 / 时长同步、开始后 `room_locked`、非房主与跨房间 `admin_required`；
  - 旧客户端 `questionCount` 返回 400；
  - 旧存储含 `questionCount` 时兼容读取，迁移清理后历史题列表与成绩不变；
  - 旧存储 `questionCount` 与实际列表不一致时按列表长度开始。
- `apps/server/test/questions.test.ts`：等待赛次设置 / 题序同步与运行中锁定。
- `tests/e2e/session-lock-edit-window.spec.ts`：真实浏览器创建等待赛次后改时长与题序，开始后控件禁用并验证服务端 409 `room_locked`；本轮仅落盘，未执行。
- `pnpm typecheck`、`pnpm schemas`、`pnpm test:server`、`pnpm build`。
