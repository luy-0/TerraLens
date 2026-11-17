# ADR 2026-11-17：准备页题目「测试」（仅本地演练，不写库）

- **状态：已接受并实现（2026-11-17 调整：管理界面试玩始终显示正确答案；前端单测、评分对照、`typecheck`、`build` 实际通过；未运行浏览器 E2E，未做实体手机验收，未部署）。**
- **日期：2026-11-17。**
- **范围：`apps/web/src/components/room/question-test-dialog.tsx`（新增）、`apps/web/src/lib/scoring.ts`（新增）、`apps/web/src/lib/question-test.ts`（新增）、`apps/web/src/components/room/question-list.tsx`、`apps/web/src/routes/manage-page.tsx`，以及对应测试。**
- **不改动**：`packages/contracts`、`apps/server`、`docs/api.md`、数据库 / 迁移、SSE、`tests/e2e`（冻结未改未跑）、mapcn 组件文件（`components/ui/map.tsx` 保持安装版本，不重复安装、不覆盖）。

## 背景

房主在「题目准备」列表里为每道题填写图片与答案坐标后，需要先确认“玩家大概会拿到多少分”，再决定是否把这道题放进本场选题、以及题目的难度是否合适。当前只有开赛后进入正式赛次才能看到距离与得分，代价是一次真实赛次、且不能回退。

PM 已明确需求：

- 每题列表增加文字按钮「测试」；
- 点击弹窗，看图、地图选点、提交；
- 立即显示距正确答案的距离、得分，以及**带本次数值代入**的评分公式；
- 可以重新测试；
- 试玩对照：**始终显示正确答案名称、坐标与标记**（简介仍在提交后展示），首次聚焦正确答案；不泄露内部备注 / 标签；
- 提交后展示正确答案与双方（正确答案 + 本次测试选点）地图标记；
- 只要图片与合法答案就能测，**不要求 ready**；不满足时按钮禁用并给出原因；
- 移动端可滚动；关闭重开、换题都重置；搜索跟随房间开关；无倒计时；
- 纯前端本地计算，无新 API、不提交正式答案、不写 DB 赛次。

## 决策

### 1. 本地计算，不新增接口与写入路径

测试只使用管理页**已经拿到**的 `question.imageUrl` 与 `question.answer`，在浏览器内算距离与分数；不调用任何 `api.*`、不创建 `GameSession`、不写 `questions` / `answers`。因此：

- 服务端不需要新端点，`docs/api.md` 与 `packages/contracts` 零改动；
- 不存在“测试把正式答案改掉 / 产生赛次 / 影响进行中游戏”的可能；
- 与玩家正式提交流程完全隔离：正式分数仍由服务端结算，历史与排名不受影响。

### 2. 评分镜像 + 对照测试防漂移

`apps/web/src/lib/scoring.ts` 是 `apps/server/src/lib/geo.ts` 的前端镜像：同样的 Haversine（地球半径 6371.0088 km）、同样的 `round(100 × e^(−10 × d_m / 5,650,000))`、同样限制 0–100。

- 字段差异显式写在注释与测试里：前端 `lon`、服务端契约 `lng`，都是 WGS84 经度；对照测试用 `{ lat, lng: lon }` 显式转换，避免把经纬度写反。
- `scoring.test.ts` 直接 `import` 服务端 `geo.ts`，对 121 组坐标对与距离表逐点断言**距离与分数完全相等**，并固定文档距离表（0/1/5/10/25/50/100/200/400…10000 km）。两份公式一旦漂移，该测试立即失败。
- 只测试引用服务端源码；生产打包不引用，web 构建体积不受影响。

### 3. 管理界面试玩始终显示正确答案（对齐最新决定）

- 弹窗打开即渲染正确答案名称、坐标与绿色 `correct` 标记；`description` 简介仍在提交后补充，`note` / `tags` 始终不展示（图片 `alt` 仍固定为「题目图片」）。
- `LocationPicker` 传 `focus=answer`，首次挂载聚焦正确答案，方便直观对照；但试答选点 / 拖动只更新 `guess`，**不自动 `fit`**，避免视野反复跳动干扰操作；提交后才由 `fitMarkers` 一次性框住两点。
- 选点阶段标记列表同时包含正确答案与试答点；试答点 id 固定为 `selection`（而非旧 `guess`），因为 `LocationPicker` 只对 id 为 `selection` 的标记开启拖动。
- 提交前仍不显示得分 / 公式；重新测试、关闭重开、换题都只清空试答与结果，正确答案信息与标记保留。

### 4. 提交后展示答案与双方标记，并可重新测试

- 提交时调用 `evaluateGuess(answer, guess)`，一次得到 `distanceKm` / `distanceMeters` / `score`；界面显示人类可读距离（复用 `formatDistance`）、整数得分，以及 `formatScoreFormula` 生成的代入文本：
  `round(100 × e^(−10 × 1,234,560 ÷ 5,650,000)) = 11 分`。
- 提交后补充 `LocationIntro` 简介；正确答案名称、坐标与绿色 `correct` 标记在选点阶段已可见；提交时试答点为高亮 `pick`（id `selection`），`fitMarkers` 自动框住两点。
- 「重新测试」清空结果与选点并递增 `attempt`（同时作为城市搜索 `resetKey`，取消进行中的 Photon 请求），可反复演练；`LocationPicker` 以含 `attempt` 的 `key` 强制卸载重建，重置后重新聚焦正确答案，不停留在上次试答点附近。「关闭后再打开」与「换题」同样清空并重建地图，不残留上一题或上一次的选点 / 结果。
- 提交后进入结果锁定：注销地图 `click` 监听并隐藏搜索入口，结果态下无法改点或改视野；「重新测试」后恢复可点，搜索入口按房间开关回归。

### 5. 复用既有组件，不引入依赖

- 弹窗复用 `components/ui/dialog.tsx`（Radix）：焦点圈定、`aria-modal`、Escape、滚动锁定都是现成的；内容区 `max-h-[95dvh] overflow-y-auto`，头部与底部操作栏 sticky，移动端整页可滚动，不出现“按钮被挤出视口”。
- 图片复用 `ImagePanel`（缓存 / 失败 / 空态处理），地图与选点复用 `LocationPicker`（含全屏、城市搜索、拖拽标记），不新增手势或地图代码。
- 未安装任何新依赖，未改动 `components/ui/map.tsx`。

### 6. 可用性与禁用原因

- `questionTestBlocker(question)` 是纯函数（`lib/question-test.ts`），列表按钮与弹窗共用：
  - 无图片 → 「需要先上传题目图片才能测试」；
  - 无答案 / 坐标非法 → 「需要先设置合法的答案位置才能测试」。
- 只要求图片 + 合法答案，**不要求 `ready`**：草稿题也能先试难度。
- 按钮是文字按钮（`FlaskConical` 图标 + 「测试」），禁用时用带 `title` 的 `span` 包裹，保证禁用态也能看到原因（部分浏览器不在 disabled 元素上显示 tooltip）。
- 测试是只读的本地演练，因此**不受本场锁定影响**（`answering` / `question_result` 期间仍可打开），不影响“锁定只锁题目内容、顺序与设置”的既有规则。

### 7. 搜索跟随房间开关，无倒计时

弹窗把 `room.settings.enableCitySearch` / `enablePreciseSearch` 直接传给 `LocationPicker`：房主开城市搜索就有放大镜入口，开精确搜索就在同一面板联网查 Photon；搜索仍只 `flyTo` 移动视野，不写选点。测试没有倒计时、没有截止时间、没有提交次数限制。

## 被否决的方案

- **新增“测试赛次 / 试玩接口”**：需要新契约、新端点、DB 写入与生命周期清理，收益仅是本地算一次分，超出 MVP 范围且带来权限与数据一致性风险。
- **复用玩家答题页**：玩家视图依赖 `PlayerLiveView`、SSE 与赛次阶段，且刻意不包含答案；复用会把“正式作答”和“本地演练”混在一起。
- **要求题目 ready 才能测试**：与产品目标相反——房主常在就绪前先评估难度。
- **继续隐藏正确答案**：管理界面试玩需要直观对照，隐藏答案反而增加试错成本；仅保留内部备注 / 标签不展示。
- **把公式硬编码进 JSX**：公式文本与数值代入由纯函数生成并单测，避免显示与计算漂移。

## 后果

- 房主可在准备页对每道题快速演练：选点 → 立即看到距离、得分与代入公式 → 重新测试，无需开赛。
- 评分规则只有一份权威实现（服务端），前端镜像由对照测试锁定；若未来调整公式，服务端测试与前端对照测试会同时失败，必须两边一起改。
- 已知边界：测试结果不落库，关闭即丢，不作为验收或历史证据；地图全屏、搜索在弹窗内的层级与移动端手势未做实体设备验收。

## 验证

实际命令、退出码与逐项断言见 `docs/acceptance.md` 第 22 节。摘要：

- `apps/web/src/lib/scoring.test.ts`（8 项）：与服务端 `geo.ts` 的 121 组坐标对距离 / 分数完全相等；文档距离表；lon/lat 写反会被测出；非法坐标 / 距离同样拒绝；公式文案代入数值。
- `apps/web/src/components/room/question-test-dialog.test.tsx`（12 项）：**选点前就显示正确答案名称 / 坐标 / 标记（简介与内部备注仍不提前）且首次 `flyTo` 答案**；**选点后正确答案与 `selection` 试答点同时存在、试答点 `draggable=true`，真实 `onDragEnd` 拖动更新选点与提交评分，且选点 / 拖动全程不调用 `fitBounds`**；提交后距离 / 得分 / 公式与 `evaluateGuess` 一致、两个标记 + `fitBounds`；满分附近与远距离；提交后锁定地图（点击监听注销、搜索入口消失）且重新测试后恢复；重新测试 / 关闭重开都清空试答与结果但保留正确答案并重建地图重新聚焦答案；换题只显示新题；搜索入口与精确搜索提示跟随房间开关。
- `apps/web/src/lib/question-test.test.ts`（5 项）与 `apps/web/src/components/room/question-list.test.tsx`（3 项）：不要求 ready、缺图 / 缺答案的禁用原因、锁定期间仍可测试。
- 全量：`pnpm test:web` 21 files / **133 tests**、`pnpm typecheck`、`pnpm build`、`git diff --check` 本轮重跑通过（日志见 `docs/acceptance.md` 第 22 节）；后端评分回归 `test/scoring.test.ts` 7 项通过（未重跑）。
- **未覆盖**：浏览器 E2E（`tests/e2e` 冻结未改未跑）、实体手机滚动与地图全屏、真实投屏视觉；未部署、未提交。
