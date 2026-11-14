# @terralens/contracts

TerraLens 前后端共享的 HTTP / SSE 契约包。它只描述对外网络边界，不暴露数据库行类型或服务端实现。

## 内容

- `src/common.ts`：坐标、房间设置、题目状态、阶段、评分版本、默认值与边界常量。
- `src/player.ts`、`src/room.ts`、`src/question.ts`、`src/session.ts`、`src/events.ts`：请求 / 响应 / 事件 schema。
- `src/errors.ts`：统一错误结构与错误码联合类型。
- `src/paths.ts`：确定性路径常量 `API_PATHS`，前端不要自己拼临时路径。
- `src/registry.ts`：全部对外 schema 注册表，用于生成 JSON Schema。
- `json-schema/`：由脚本生成的 Draft-07 JSON Schema（每个 schema 一个文件 + `manifest.json`）。

## 构建与生成

```sh
pnpm --filter @terralens/contracts build
pnpm schemas
```

`pnpm schemas` 会重新生成 `json-schema/`，请与源码一起提交。

## 使用

```ts
import {
  API_PATHS,
  DEFAULT_ANSWER_DURATION_SECONDS,
  HISTORY_CONTENT_NOTICE,
  type SessionPlayerView,
  type SubmitAnswerRequest,
  type Coordinates,
} from '@terralens/contracts';

const url = API_PATHS.roomSessionAction(joinCode, sessionId, 'next-question');
const body: SubmitAnswerRequest = { questionId, lat: 31.23, lng: 121.47 };
const coords: Coordinates = { lat: 31.23, lng: 121.47 };
```

前端网络层应做**显式一对一映射**，不得保留 `version/phaseVersion`、`lon/lng`、`plannedQuestions/questionCount`、`result/question_result` 等多别名猜测。UI 内部模型可以不同，但只能在 API 边界转换。

## 关键约定

- 坐标固定为 `{ lat, lng }`，WGS84。
- 时间固定为 UTC ISO 8601 字符串。
- 赛次阶段固定为 `waiting` / `answering` / `question_result` / `finished`。
- 题目索引从 0 开始；等待开始 `currentIndex = -1`。
- `description` 是玩家可见公开说明；`notes` 仅房主可见，玩家 DTO 不包含。
- 玩家视图 `me.submission` 是本人当前题最后成功提交，未提交为 `null`；不含他人坐标、距离或得分。
- 答错字段不会被静默兼容：请求体使用 `additionalProperties: false`，未知字段返回 400。

## 版本

当前契约版本随仓库 `0.1.0`，依赖锁定在 `pnpm-lock.yaml`。修改 schema 后必须：

1. 重新构建 contracts；
2. 运行 `pnpm schemas`；
3. 运行 `pnpm typecheck` 与后端测试；
4. 同步 `docs/api.md`。

接口说明见 [docs/api.md](../../docs/api.md)。
