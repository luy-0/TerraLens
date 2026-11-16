# 地点简介：保留 description 字段、答案阶段可见与安全 Markdown

- 状态：已采纳
- 日期：2026-11-16
- 范围：题目 `description` 的契约、服务端公开时机、玩家/主持人展示与前端 Markdown 渲染

## 背景

题目已有 `description` 字段，早期实现将其作为准备期即可下发的“公开说明”。这会让
地点简介在玩家作答前泄露答案线索，也与房主编辑界面“可选地点简介”的语义不一致。
同时，房间与赛次契约已明确 `notes` 仅房主可见；地点简介需要独立的公开时机与展示
边界，且不能复用或映射到 `notes`。

## 决策

1. **保留现有 `description` 字段**，不新增实体、不重命名字段，网络形状不变。
   创建/更新/读取仍使用同一字段，默认 `''`；`description` 不参与 `ready` 判定，
   图片、地点名称与答案坐标齐备即可就绪。
2. **仅答案阶段展示**：`SessionQuestionPublic.description` 在准备期与答题阶段恒为
   空字符串；本题结果（`question_result` / `finished`）与历史详情才返回题目当前
   `description`，并与 `locationName` 一起展示。`notes` 始终不进入玩家 DTO、SSE、
   结果或历史公开部分。
3. **安全 Markdown**：前端使用现有 Markdown 组件渲染，不渲染 raw HTML；先经
   `react-markdown` 的 `defaultUrlTransform` 规范化 URL，再执行 http/https/mailto
   与站内相对地址白名单，危险协议降级为文字。支持 h1–h6 等常用排版元素。
4. **历史不保存内容快照**：历史展示题目当前 `description`；已结算距离与得分不重算。

## 后果

- 玩家在作答前看不到地点简介，避免答案线索提前泄露；主持人管理端与结果页可正常
  预览/展示。
- 契约与文档统一为“可选地点简介，支持 Markdown，仅答案阶段展示”；现有 API 字段
  与数据库列无需迁移。
- 前端链接与标题渲染边界需要测试覆盖；E2E 断言不得再以简介文本作为“答题已开始”
  的判定，应改用题目图片或阶段。

## 补充：文本级格式补丁（2026-11-16）

在上述安全 Markdown 基础上，前端只额外支持这三项文本级语义（`location-intro-format.ts`
局部 remark AST 插件，运行于 `remark-rehype` 之前，只改 mdast、不引入 raw HTML）：

1. `_文字_` 与 `*文字*` 渲染为 `em`。下划线允许中文/标点紧邻（如“这里是_斜体_说明”）；
   ASCII 字母数字紧邻的下划线保持字面量，因此 `snake_case_value` 不被拆分。
2. `==文字==` 渲染为 `mark`（emphasis 节点 + `data.hName = "mark"`），明暗两套样式见
   `apps/web/src/index.css`。
3. 正文中的单个换行渲染为 `br`。

边界：不扩张其它嵌套 Markdown 或转义语法；`inlineCode` / `code` 内容与 link / image 的
URL 字段不进入文本扫描，裸 URL 区间不被插件改写；`skipHtml` 与
`defaultUrlTransform` + 协议白名单保持不变，不使用 `innerHTML`。
