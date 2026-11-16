# ADR 2026-11-14：距离评分、排名与历史

- **状态：已接受并实现。**
- **日期：2026-11-14。**

> **2026-11-16 公式更正：** `distance-v1` 的评分已改为 `score = round(100 × e^(-10 × d_m / 5_650_000))`，`d_m` 为 WGS84 球面距离（米）。版本字面量不变，历史提交不迁移、不重算。本 ADR 其余决策继续有效；详见 [ADR 2026-11-16：distance-v1 米制指数公式更正](./2026-11-16-distance-v1-meter-formula-correction.md)。

## 决策

1. 评分固定为 `distance-v1`：`score = round(100 × 2^(-d/50))`，`d` 为 WGS84 球面距离（km，Earth radius 6371.0088）；结果 clamp 到 0–100 整数。未作答 0 分，不计速度。
2. 距离与得分在**提交 / 修改时**计算并写入 `submissions`；超时 / 手动结算只改变赛次阶段，不重算得分。已结算分数不因题目编辑、答案修改或规则调整而变化。
3. 每赛事总分为本赛次全部题目得分之和；每人每题最多一行（联合主键 session + question + player）；新赛次从 0 开始，旧赛次独立保留。
4. 排名包含赛次 JSON 名单中的全部玩家，未提交 / 未作答者 0 分并保留；同分并列采用 competition ranking（1、2、2、4）；同分展示顺序按加入顺序，再按昵称稳定排序。
5. 房主不进入排名：同房间管理 Cookie 不能 join / submit；管理登录移除同浏览器玩家。
6. 排名接口对玩家和管理员都只允许赛次 `finished` 后读取；赛次进行中只能看当前题结果，不提前暴露总分。
7. 历史只列出 `finished` 赛次摘要；详情返回排名与逐题当前内容、提交、距离、得分，并固定 `scoresFrozen: true` 与 `contentNotice`。
8. **无题目内容快照**：历史中的 `description` / `locationName` / `answer` / 图片使用题目**当前内容**，因此编辑后会变化；已存 `distanceKm` / `score` 不变。被任何赛次使用的题目禁止删除（409 `question_in_use`），避免历史破链。
9. 题目 `description` 与 `notes` 分离：历史 / 结果只公开 `description`，绝不返回 `notes`。

## 偏离 / 澄清

- “已结算得分不重算”通过提交时固化实现；结算动作不写分数。若题目在赛后编辑，历史答案/说明变新，但分数仍是原提交时结果。
- 排名并列规则选择 competition ranking（1、2、2、4），产品只要求“同分并列”，未指定具体跳号方式；记录于 ADR。
- 历史列表仅 finished；进行中赛次通过 live view 查看。
- 题目删除保护是本实现的技术决定，避免无快照模型下历史引用断裂。

## 验证

- `apps/server/test/scoring.test.ts`：0/1/5/10/25/50/100/200/400 km 得分、clamp、整数、球面距离、非法坐标。
- `apps/server/test/game-flow.test.ts`：本题结果、总分、并列、零作答、房主排除、历史当前内容与固化分数。
- `apps/server/test/pm-state-audit.test.ts`：多赛次隔离、零作答、历史边界。
