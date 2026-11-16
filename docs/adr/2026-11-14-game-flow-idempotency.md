# ADR 2026-11-14：赛次状态机、截止时间与幂等推进

- **状态：已接受并实现。**
- **日期：2026-11-14。**

## 阶段

`waiting` → `answering` → `question_result` →（下一题）`answering` … → `finished`。

- `waiting`：已创建赛次，玩家可加入；房间设置 / 题序仍可调整并同步到等待赛次。
- `answering`：锁定房间设置、题序和所用题目；服务端写入 `questionStartedAt` 与 `deadlineAt`。
- `question_result`：展示答案与本题提交，不自动倒计时、不自动下一题；`deadlineAt = null`。
- `finished`：最后一题结果后由房主手动结束；记录 `endedAt`。

## 决策

1. **一房间同时最多一个未结束赛次**：应用检查 + SQLite 部分唯一索引 `game_sessions_one_unfinished_per_room` 双重保证；`question_result` 仍算未结束。
2. **默认 60 秒，可配置**：`answerDurationSeconds` 默认 60，范围 10–1800。开始赛次校验有序题目列表非空、无重复且全部 ready。~~`questionCount` 默认 10，范围 1–100，计划题数须等于有序题目数~~——该固定题数配置已由 [2026-11-16-question-count-derived](./2026-11-16-question-count-derived.md) 取代。
3. **等待阶段可编辑，进行中锁定**：产品原文“进行中的赛次锁定”。本实现把 waiting 视为未开始，允许调整设置 / 题序并同步等待赛次（推进 `phaseVersion`）；开始后修改设置、题序或所用题目返回 409 `room_locked` / `question_locked`。未使用的题目仍可创建 / 编辑。
4. **服务器截止时间权威**：提交接口每次检查 `now < deadlineAt`；视图读取、加入、提交和定时器都会先触发超时结算。定时器默认 1 秒扫描；启动时也扫描。超时只把当前题置为 `question_result`，不连续跳题。
5. **手动结束与超时共用一次结算**：两来源都通过同一 `settle` 状态转换；SQLite 事务 + `phaseVersion` CAS 保证只成功一次。
6. **乐观并发 + 幂等键**：所有阶段动作要求 `expectedPhaseVersion`；版本不一致 409 `stale_phase_version`。可选 `Idempotency-Key`（8–200 字符）写入 `idempotency_keys`；同 Key 同动作重试返回当前视图，不重复推进；跨动作复用返回 409 `idempotency_key_reused`。
7. **玩家名单为赛次 JSON**：`playerIdsJson` 保存已加入玩家，不新增加入者实体；未作答者保留并以 0 分参与排名。允许中途加入，从当前题开始；错过的题不可补答（旧题 ID 提交返回 `question_mismatch`）。
8. **重启恢复**：启动时执行迁移并结算已超时赛次；恢复 `phase`、`currentIndex`、`phaseVersion`、`deadlineAt`、名单与提交。结果态等待房主推进。
9. **房主不参与**：同房间管理 Cookie 不能 join / submit；管理登录会把同浏览器玩家从当前未结束赛次移除。

## 后果与已知限制

- 超时结算没有单独的“结算记录”表；结果由赛次阶段、当前索引与提交行推导，幂等由 CAS / Key 保证。
- 无取消等待赛次接口；房主可在等待阶段修改设置 / 题序后开始。若需放弃等待赛次，当前需创建新房间（剩余事项，不在 MVP 阻塞）。
- 管理登录移除玩家会删除其当前赛次提交；这是“房主只主持”的实现选择。
- 历史已结束赛次的房主玩家不会被追溯删除。

## 验证

- `apps/server/test/game-flow.test.ts`：阶段、隐藏/揭晓、改答案、手动结束、超时、陈旧版本、同 Key 重放、多赛次、迟到加入、并列排名。
- `apps/server/test/restart.test.ts`：重启只结算当前题、不连跳、不重复结算。
- `apps/server/test/pm-state-audit.test.ts`：手动/超时竞争、最后一题结果未 finish、旧版本、重启、零作答。
