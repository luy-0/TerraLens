# ADR 2026-11-16：统一揭题（复用 `questionStartedAt` 作为绝对揭题时刻）

- **状态：已接受并实现（含冷启动时钟采样修复）。**
- **日期：2026-11-16。**
- **涉及**：`packages/contracts`（`QUESTION_REVEAL_DELAY_MS`、`questionStartedAt` / `deadlineAt` 语义、`question_not_started` 错误码）、后端赛次服务、前端 host / player 视图、`/api/health` 时钟校准调用、`docs/api.md`、`docs/product-requirements.md`、`docs/technical-design.md`、`docs/acceptance.md`。

## 背景

`start` / `next-question` 原先直接把 `questionStartedAt = now`、`deadlineAt = now + 时长`。主持人点击“开始/下一题”后，大屏与玩家手机各自收到 SSE 通知再拉完整视图；不同设备网络延迟不同，于是“题目出现”的时刻不一致：先收到的玩家已经看图，后收到的玩家白等。线下投屏场景下这会造成明显的不公平和观感问题。

用户决定：揭题必须统一——所有屏幕先看到同一段准备倒计时，到同一绝对时刻一起显示图片/题干并开始答题计时。

## 决策

1. **复用现有列为绝对揭题时刻。** `game_sessions.question_started_at` 的语义改为“统一揭题时刻”。`start` / `next-question` 写入 `now + QUESTION_REVEAL_DELAY_MS`（5000ms），`deadlineAt = questionStartedAt + answerDurationSeconds * 1000`。不新增 Round / Phase / 数据库列，迁移为零。
2. **准备期仍属于 `answering` 阶段。** 只是 `now < questionStartedAt`。不引入新的相位值，避免契约、前端和 SSE 摘要同时扩展；`phaseVersion`、幂等键、结果阶段、重启恢复规则全部不变。
3. **服务端是最终裁决者。** 揭题前：
   - 提交答案返回 409 `question_not_started`（不写入、不修改提交）；
   - 手动结束本题返回 409 `question_not_started`；
   - `SessionAdminView.canEndQuestion` 为 `false`；
   - 超时结算仍只看 `deadlineAt`，准备期不可能超时。
4. **完整视图提前下发、客户端延迟展示。** 准备期 HTTP 完整视图已包含本题 `imageUrl` 与 `description`（供预加载），但 `revealed=false`、`locationName` / `answer` 为 `null`。SSE 仍是安全摘要（不含题目内容 / 答案），客户端收到摘要后拉完整视图。
5. **客户端时间 = 最佳中点估计 + 主动低 RTT 重采样。**
   - HTTP 边界（`request()`）记录请求发出的单调时刻与收到响应的单调时刻；响应中的 `serverNow` 生成于两者之间。假设往返对称，收到响应时服务端时间估计为 `serverNow + rtt/2`，估计误差上界为 `rtt/2`（`uncertaintyMs`，仅作诊断）。
   - **保留高 RTT 样本**：冷启动 / 弱网下它是唯一信息，丢弃会退化成“把旧 `serverNow` 硬锚到收到时刻”，从而让晚到的响应重新等满整段准备期。样本按最小 RTT 选择，RTT 相同取更新样本；高 RTT 样本随窗口轮换自然淘汰。
   - **主动 `/api/health` 校准**：`/api/health` 只返回 `status` / `serverNow` / `version`。客户端冷启动立即请求；若当前样本不确定度大于 300ms，则以 2 秒节奏重采样（最多 8 次），拿到低 RTT 样本后改为 30 秒低频维护；页面重新可见或网络恢复时立即重采样。多个设备因此都能尽快得到低 RTT 样本，不会长期停留在旧的高 RTT 锚点。
   - 所有推进使用 `performance.now()` 单调时间，本地 `Date.now()` 被系统校时跳变不影响倒计时。
   - host 与 player 共用同一校准模块与同一服务端时间尺度。
6. **揭题判定只用中点估计，绝不因不确定度提前。**
   - 客户端只在 `now >= questionStartedAt` 时揭题；`uncertaintyMs` 不参与该判定。
   - 明确否决“`remaining <= uncertainty` 就立即揭题”：上行 6 秒、服务端收到请求时才开题、回包很快时，真实揭题时刻仍在未来 5 秒，提前展示会主动破坏同步。
   - 只有全部链路都慢时，中点估计本身存在 `rtt/2` 量级误差（可能提前或滞后一个往返的一半）；这是单次往返无法消除的固有误差，文档不承诺“绝对同步”，服务端拒绝揭题前提交兜底。
   - 晚到 / 刷新 / 重连：读取同一个绝对 `questionStartedAt`，估计时间已越过即立即揭题，不重新等待。
7. **准备倒计时最多 5 秒。** UI 显示 `min(ceil((questionStartedAt - now)/1000), 5)`；准备期隐藏图片 / 题干 / 地图操作，揭题后同一渲染周期展示，无需重新请求。

## 冷启动缺陷与修复（二次迭代）

首轮实现只接受 RTT ≤ 4 秒的样本，高 RTT 响应被拒绝后退回 `noteFallback(serverNow)`，把响应的 `serverNow` 锚到**收到响应的本地时刻**。当响应下行很慢（例如 6–10 秒）时，这个锚点比真实服务端时间旧一个下行时长，刷新 / 冷启动的客户端会把已过的准备期当成“刚刚开始”，重新等接近完整 5 秒，违反“晚到不重新等”。

修复：

1. 删除回退锚定逻辑（`noteFallback` / `noteServerTimeFallback` 移除），任何完整视图都通过 HTTP 往返样本校准；没有样本时明确退化为本地墙钟且 `calibrated=false`。
2. 接受全部有限 RTT 样本，用往返中点估计；高 RTT 样本的不确定度仅作诊断，不触发提前。
3. 增加 `/api/health` 轻量校准 + 冷启动快速重采样，使“慢视图响应 + 随后快速 health 样本”能立即纠正到真实时间。
4. `revealState` 保持纯中点判定：6 秒单样本只等剩余约 2 秒；10 秒单样本中点已到揭题时刻立即展示；上行慢且真实揭题在未来时，health 校正后继续等待真实未来时刻。

## 后果

- 大屏与所有玩家在同一绝对时刻揭题，开始计时一致；网络慢的玩家不会错过开局。
- 揭题前无法通过接口抢答或提前结束；错误码 `question_not_started` 可被前端识别。
- 断线重连、刷新页面、准备期晚加入都直接读取数据库中的绝对时刻，不额外等待。
- 完成 / 结果 / 幂等 / 超时结算 / 历史成绩语义未改变；未提交仍按 0 分计。
- 图片 `notes`（房主内部备注）与未来题图片授权规则不变：准备期进度按 `answering` 当前题授权。
- 后端测试 helper（`apps/server/test/helpers.ts`、`pm-state-audit` Harness）在 start / next-question 成功后把可控时钟推进到揭题时刻，模拟准备期已结束；准备期本身的拒绝、边界与时钟偏差由新增测试单独覆盖，不删除既有断言。

## 验证（实际运行结果见 `docs/acceptance.md`）

- 后端 `apps/server/test/question-reveal.test.ts`：首题/下一题的 `questionStartedAt = now + 5000`、`deadlineAt = 揭题 + 时长`；准备期视图下发图片/题干但无答案；揭题前提交与手动结束 409；揭题边界（前 1ms / 恰好）与截止边界；刷新 / 晚加入 / 重启保持同一绝对时刻；幂等重放不重置揭题时间；SSE 摘要不泄露题目内容；准备期定时结算不提前结束本题。
- 既有 67 个后端测试在适配时钟 helper 后全部通过（未删除断言）。
- `apps/web/src/lib/server-clock.test.ts`：中点估计、单调推进、本地墙钟偏差/跳变免疫、唯一 6 秒 / 10 秒高 RTT 样本被接受且不硬锚、后续快速 health 样本立即替换锚点、RTT 相同取新样本、新实例不复用旧锚点、顶层与嵌套 `serverNow` 解析。
- `apps/web/src/lib/question-reveal.test.ts`：准备期最多 5 秒；到点/晚到立即揭题；6 秒单样本只等约 2 秒（不重等 5 秒、不提前）；10 秒单样本立即揭题；大不确定度不提前；6 秒旧响应 + 快速 health → 立即展示；单上行长延迟场景 health 校正后等待真实未来时刻；刷新 / 新实例。
- `tests/e2e/question-reveal.spec.ts`（本轮只落盘，未执行）：真实浏览器 + Chromium CDP 网络延迟/本地时钟偏差，覆盖准备期隐藏、到时出现、揭题前提交被拒、刷新/晚进入不重等、时钟偏差与延迟证据。

## 三次迭代（2026-11-17 交付窗口）：首帧校准、零提交可结束、E2E 时序口径

前三段（背景 / 决策 / 冷启动修复）保持原样，本节只追加本轮修正与新证据。

### 修正一：`useServerEstimate` 在渲染期读取校准值

`useServerEstimate` 原先把估计值放在 `useState` 里，并在 `active` 变 true 的 effect 中 `setEstimate`。effect 在提交之后运行，因此**激活后的首帧**用的是上一次渲染的旧估计；本地时钟偏快的设备会在首个题目视图到达时先渲染出“已揭题 / 已超时”，下一帧才被纠正（闪题）。

现在该 hook 每个渲染周期直接调用 `serverClock.nowEstimate()`（纯计算、无副作用），`useState` 只保留一个 tick 用于定时重渲染。激活首帧就是校准值；效果与 `active` 无关，未激活时也不产生额外状态。

### 修正二：零提交时 `canEndQuestion` 的恢复

服务端 `canEndQuestion = phase === 'answering' && now >= questionStartedAt`，**与提交人数无关**。但准备期下发的视图会缓存 `canEndQuestion=false`：若无人提交，揭题后没有任何事件推动刷新，大屏“结束本题”按钮会一直停用，直到 4 秒轮询或截止结算。

现在 `HostControlPanel`：

1. 揭题时刻到达且仍处于 `answering` 时，主动安全刷新一次（每个 `revealAt` 只刷新一次），由服务端重新计算 `canEndQuestion`；
2. 截止时间到达且仍停留在 `answering` 时同样主动刷新一次，让无人提交的题目自然进入 `question_result`；
3. 本地按绝对揭题时刻解禁按钮（`session.canEndQuestion || (revealAt && !preparing)`），提前结束仍由服务端 `409 question_not_started` 兜底；
4. 无提交人数门槛、无新增 UI、无客户端伪造状态。

### 修正三：准备文案不再暴露服务端时间术语

`host-control-panel.tsx` / `player-question-view.tsx` 的准备期提示由“按同一服务端时间揭题 / 同一服务端揭题时刻”改为“所有屏幕将同时揭题 / 所有屏幕在同一时刻揭题；准备期不计入作答时长”。属于既有文案规范的延续，不改变行为。

### 修正四：E2E 时序口径（`tests/e2e/question-reveal.spec.ts`）

原 spec 在开赛后串行执行准备期断言、提交、刷新、晚加入，再逐个测“题干出现”的耗时，慢网端的耗时会包含测试自身的串行等待，测量不成立。现在：

- 每个 context 通过 `addInitScript` 安装页面内记录器，题干一出现就记录 `performance.timeOrigin + performance.now()`（真实时间轴，不受测试改写的 `Date.now()` 影响）；开赛后各端**并行**等待自己的记录结果。
- 用服务端下发的 `questionStartedAt` 作为下界断言“首次可见不早于揭题时刻”，并用主持大屏作为基准比较快网 / 晚加入（≤1.5 秒），慢网端断言“不是从收到完整视图起重新等 5 秒”。
- 准备期提交 / 刷新 / 晚加入都断言真实发生在 5 秒窗口内（`submitSentAt - actionAt < 5000` 等），保留真实 CDP 延迟与 `Date.now()` 偏差断言。
- 仍不 mock 后端、不使用 `route.fulfill`、不写 localStorage/sessionStorage 业务状态。

### 修正五：前端单测与文档

- 新增 `apps/web/src/components/room/image-panel.test.tsx`（jsdom）：缓存已 `complete` 时挂载即加载、快速切换 `src` 立即回到 loading、旧 `src` 迟到的 `load` / `error` 不污染当前图片。
- README / AGENTS 的 `pnpm test:web` 说明改为“jsdom 前端单测，覆盖时钟估计 / 揭题判定 / ImagePanel 加载状态”。
- `docs/api.md` 明确 `canEndQuestion` 与提交人数无关，以及 UI“本题已结算 / 结果页”即 API 阶段 `question_result`。
- `lib/server-clock.ts` 的旧注释（“不确定时宁可提前”）已改为“uncertainty 只作诊断，不参与揭题判定”。

### 本轮验证

实际命令与退出码见 `docs/acceptance.md` 第 11 节；未执行部署、未操作 MapTiler。

## 四次迭代（run04 证据后）：PM 裁决与 E2E 场景拆分

### 裁决（PM）

1. **产品行为不变**：继续使用“RTT 中点估计 + 主动 `/api/health` 校准”，**不加入 uncertainty 提前揭题**。
2. 全慢非对称链路下实测的约 **1502ms** 迟展示属于“所测 RTT 的 `rtt/2`”误差边界，**不得与正常网络的严格 `<1000ms` 预算混为一谈写成通过**。
3. 结论：测试侧把两种链路分开表达，不修改产品、不放宽正常网络的严格预算。

### `tests/e2e/question-reveal.spec.ts` 场景拆分

原单一 test 拆成两个独立命名 test，复用同一流程函数 `runRevealScenario()`（差异只有“慢端链路模拟方式”与“慢端展示预算口径”）：

- **场景一（分 URL 网络规则）**：对“慢网玩家”的 CDP 会话使用 `Network.emulateNetworkConditionsByRule`，第一条规则以绝对 URL 模式（`<origin>/api/health`）保持低延迟、不限速，第二条规则 `urlPattern: ''` 作全局兜底，其余请求（session / SSE / 静态资源）仍 3 秒。请求仍真实发往生产 Node，不拦截、不伪造响应。此场景四端全部执行原严格预算 `< 1000ms`。
- **场景二（全慢链路）**：对“慢网玩家”使用 `Network.emulateNetworkConditions` 统一 3 秒（含 `/api/health`，即 run04 的 1502ms 场景）。主持 / 快网 / 晚加入仍执行原严格预算；慢端不再断言 `< 1000ms`，改为断言迟展示落在“**首次题干可见那一时点所选样本的 `rtt/2`** + 500ms 渲染 / 主线程 / 轮询预算”内，并要求 `< 5000ms`（不是从完整视图起重新等一个准备期），同时明确**不宣称严格同步**。

两个场景都保留：`clone().json()` 完成后取时刻、按 `phase === 'answering'` + `currentQuestion.id` + 顶层 `questionStartedAt` 取**首个**（不是最新）匹配 body；准备期隐藏 / 揭题前 409 `question_not_started` / 准备期刷新与晚加入不重等 / “不得早于服务端揭题时刻（`rtt/2` 量级容差）” / 内部备注不外泄 / 不直连 MapTiler / 无未处理异常等原断言。`Date.now()` 偏差（快钟 +45s、慢钟 -20s）与 `/api/health` 采样行为均保留。

**规则生效自证**：除展示时序外，两个场景都额外断言慢端的真实样本 RTT，防止 CDP 规则不生效时静默退化成“全快链路”偷着通过（也不允许 skip / mock）：分 URL 场景要求 `/api/health` 最小 RTT ≤ 500ms 且非 health 的最小 RTT ≥ 1000ms；全慢场景要求 `/api/health` 最小 RTT ≥ 1000ms。

### 诊断副作用清理

- 移除 `longtask` `PerformanceObserver`、`SLOW_LONG_TASKS`、`SLOW_VISIBLE` 等临时诊断（run04 已证明不是渲染阻塞 / 定时器节流，长期保留只会增加状态与噪声）。
- 保留必要原始输出：`PAGE_EVIDENCE`、`SLOW_CANDIDATES`（仅到达时刻 / RTT / phase / 是否本题，无业务 body）、`SLOW_RTT_HALF_BOUND`、`REVEAL_EVIDENCE`。
- 附件保留 `reveal-notes` 与新增 `reveal-clock-diagnostic`（每端首次可见时点的 `revealClock` 重建 + 纯时钟样本）。纯时钟样本仍只含 path / 发送与完整 body 完成时刻 / `serverNow`，**不记录管理 Key、昵称或业务 body**。

### 验证状态

- **本轮只落盘，未运行任何构建或测试**；`playwright-core@1.65.1` 的 `types/protocol.d.ts` 中存在 `Network.emulateNetworkConditionsByRule`（参数 `matchedNetworkConditions[].urlPattern` 支持空串表示全局规则）与 `Network.overrideNetworkState`，实际 Chromium 支持需由下一轮执行确认。
- 按 PM 指令未执行、未重试；run04 的失败日志（`<LOCAL_TEMP_PATH>`）保持原样未改。
- 结果以 `docs/acceptance.md` 第 12 节为准：新场景状态为**待验证**，不写成通过。
