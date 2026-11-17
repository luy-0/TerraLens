# TerraLens HTTP / SSE 接口说明

更新日期：2026-11-16。本文描述当前后端实际实现的接口、鉴权、状态边界与错误结构，供独立前端接入。

- 共享 TypeScript 类型与 JSON Schema：`packages/contracts`（构建后位于 `packages/contracts/dist` 与 `packages/contracts/json-schema/`）。
- 确定性路径常量：`packages/contracts/src/paths.ts` 的 `API_PATHS`。前端网络层应直接使用，不要维护临时路径表。
- 所有 JSON 时间均为 UTC ISO 8601 字符串。
- 所有坐标均为 WGS84，字段固定为 `lat` / `lng`，不要使用 `lon`。
- 实体内 ID 为不透明字符串；前端不得解析其格式。
- 赛次题目索引 `currentIndex` 从 0 开始；等待开始为 `-1`。

## 1. 基础约定

### 1.1 同源与 Cookie

后端与前端构建产物由同一个 Node 服务提供（生产），开发时由 Vite 代理 `/api`。接口不使用 CORS。

| Cookie | 用途 | 有效期 | 属性 |
| --- | --- | --- | --- |
| `tl_player` | 浏览器轻量玩家身份 | 30 天 | HttpOnly、SameSite=Lax、Path=/ |
| `tl_admin` | 某房间管理会话 | 7 天 | HttpOnly、SameSite=Lax、Path=/ |

- 玩家身份由 `GET /api/player` 自动创建；没有注册、密码、邮箱、Guest 或找回渠道。
- 管理 Key 按用户明确决定保存原值（唯一），用于恢复该房间的主持人权限；旧数据中只保存 SHA-256 摘要的历史行仍可验证，验证成功后补录原值并清空摘要。除创建 / 复制响应与本房间管理会话读取外，Key 不通过其他接口返回；不得放入 URL、查询参数、浏览器存储、二维码或日志。MVP 暂无 Key 轮换。
- 管理 Cookie 按房间生效，不是全局管理员。一个浏览器同时只保留一个管理会话；恢复另一个房间会替换 Cookie，但不会获得跨房间权限。
- 恢复主持人权限只需要管理 Key：服务端先按 Key 原值唯一查找所属房间；未命中且历史行仍带非空摘要时，回退摘要验证。成功后签发该房间的管理 Cookie，并返回应导航到的房间信息，不需要用户先知道房间号。
- 同一浏览器对房间 A 持有效管理 Cookie 时，可以在房间 B 以玩家身份加入；在房间 A 加入 / 提交会返回 `403 host_cannot_play`。
- 管理登录时，如果同一浏览器已有玩家身份，服务端会把该玩家从当前未结束赛次名单中移除，避免房主进入排名。
- 局域网 HTTP 部署默认 `COOKIE_SECURE=false`；只有 HTTPS 终止后才设置 `COOKIE_SECURE=true`。

### 1.2 错误结构

所有非 2xx JSON 响应：

```json
{
  "error": {
    "code": "stale_phase_version",
    "message": "赛次状态已更新，请刷新后重试。",
    "details": { "currentPhaseVersion": 3, "phase": "answering" }
  }
}
```

`details` 可选。错误码联合类型见 `ApiErrorCodeSchema`，前端应依据 `code` 分支，不要解析 `message`。

常见状态码：

| HTTP | 含义 |
| --- | --- |
| 400 | 请求体 / 参数不合法，或幂等键格式错误 |
| 401 | 缺少玩家 / 管理身份，或 Key 错误 |
| 403 | 已有身份但无权执行该房间操作，或 `host_cannot_play` / `not_joined` |
| 404 | 房间、题目、赛次或图片不可见 / 不存在 |
| 409 | 阶段、版本、截止时间、房间锁定、唯一未结束赛次等状态冲突 |
| 413 | 上传超过 15 MiB |
| 415 | 图片 Content-Type 不支持 |
| 422 | 图片无法解码 / 像素超限 / 题目未满足 ready |
| 500 | 未预期错误 |
| 502 | `/map-tiles` 上游 MapTiler 不可用 |

## 2. 端点清单

| 方法 | 路径 | 鉴权 | 主要响应 |
| --- | --- | --- | --- |
| GET | `/api/health` | 公开 | `HealthResponse` |
| GET | `/api/player` | 自动创建 / 恢复玩家 | `PlayerSessionResponse` |
| PATCH | `/api/player` | 玩家 Cookie | `Player` |
| GET | `/api/rooms/:joinCode` | 公开 | `PublicRoomInfo` |
| POST | `/api/rooms` | 公开 | `CreateRoomResponse`（201） |
| POST | `/api/admin/session` | 管理 Key（仅请求体） | `AdminKeyRecoveryResponse` |
| POST | `/api/rooms/:joinCode/admin/session` | 管理 Key（旧版兼容） | `AdminLoginResponse` |
| DELETE | `/api/rooms/:joinCode/admin/session` | 可选管理 Cookie | `AdminLogoutResponse` |
| GET | `/api/rooms/:joinCode/admin` | 该房间管理 Cookie | `RoomAdminView` |
| GET | `/api/rooms/:joinCode/admin/key` | 该房间管理 Cookie | `AdminManagementKeyResponse`（`Cache-Control: no-store`） |
| PATCH | `/api/rooms/:joinCode/settings` | 该房间管理 Cookie | `RoomAdminView` |
| PUT | `/api/rooms/:joinCode/questions/order` | 该房间管理 Cookie | `QuestionOrderResponse` |
| POST | `/api/rooms/:joinCode/copy` | 该房间管理 Cookie | `CreateRoomResponse`（201） |
| GET | `/api/rooms/:joinCode/questions` | 该房间管理 Cookie | `QuestionListResponse` |
| POST | `/api/rooms/:joinCode/questions` | 该房间管理 Cookie | `QuestionAdmin`（201） |
| PATCH | `/api/rooms/:joinCode/questions/:questionId` | 该房间管理 Cookie | `QuestionAdmin` |
| DELETE | `/api/rooms/:joinCode/questions/:questionId` | 该房间管理 Cookie | 204；被赛次使用则 409 |
| POST | `/api/rooms/:joinCode/images` | 该房间管理 Cookie | `UploadImageResponse`（201） |
| GET | `/api/images/:imageId` | 房间 / 赛次授权 | WebP 二进制 |
| POST | `/api/rooms/:joinCode/sessions` | 该房间管理 Cookie | `SessionAdminView`（201） |
| GET | `/api/rooms/:joinCode/session` | 该房间管理或已加入玩家 | `SessionAdminView` / `SessionPlayerView` |
| GET | `/api/rooms/:joinCode/session/results` | 同上 | `QuestionResultResponse` |
| POST | `/api/rooms/:joinCode/join` | 玩家 Cookie | `SessionPlayerView` |
| PUT | `/api/rooms/:joinCode/session/submissions` | 已加入玩家 | `SubmitAnswerResponse` |
| POST | `/api/rooms/:joinCode/sessions/:sessionId/start` | 该房间管理 Cookie | `SessionAdminView` |
| POST | `/api/rooms/:joinCode/sessions/:sessionId/end-question` | 同上 | `SessionAdminView` |
| POST | `/api/rooms/:joinCode/sessions/:sessionId/next-question` | 同上 | `SessionAdminView` |
| POST | `/api/rooms/:joinCode/sessions/:sessionId/finish` | 同上 | `SessionAdminView` |
| GET | `/api/rooms/:joinCode/sessions/:sessionId/rankings` | 管理或该赛次玩家 | `RankingsResponse`（仅 finished） |
| GET | `/api/rooms/:joinCode/history` | 该房间管理 Cookie | `RoomHistoryResponse` |
| GET | `/api/rooms/:joinCode/history/:sessionId` | 该房间管理 Cookie | `HistoryDetailResponse` |
| GET | `/api/rooms/:joinCode/events` | 本房间管理或玩家 Cookie | SSE `room-state` / `heartbeat` |

路径构造函数示例：

```ts
import { API_PATHS } from '@terralens/contracts';

API_PATHS.roomAdmin('012345');
API_PATHS.roomAdminKey('012345');
API_PATHS.adminSession;
API_PATHS.roomSessionAction('012345', sessionId, 'next-question');
API_PATHS.roomEvents('012345');
```

## 3. 玩家与房间

### 3.1 玩家身份

`GET /api/player` 在无有效 Cookie 时创建新玩家并设置 `tl_player`；有有效 Cookie 时返回同一玩家。响应：

```json
{
  "player": { "id": "…", "nickname": "玩家-1A2B", "createdAt": "2026-11-14T08:00:00.000Z" },
  "sessionExpiresAt": "2026-12-14T08:00:00.000Z",
  "identityNotice": "玩家身份由浏览器 Cookie 自动维持…"
}
```

`PATCH /api/player` 请求 `{ "nickname": "1–20 个字符" }`，返回更新后的 `Player`。昵称会折叠连续空白；历史排名使用当前昵称。

### 3.2 创建房间

`POST /api/rooms`：

```json
{
  "settings": {
    "answerDurationSeconds": 60,
    "enableCitySearch": false,
    "enablePreciseSearch": false
  }
}
```

`settings` 可省略，默认每题 60 秒、城市搜索与精确搜索均关闭（`enableCitySearch: false`、`enablePreciseSearch: false`）、展示名称为空串。`settings.displayName` 可选，创建时也会 trim 并按 60 个 Unicode 码点校验；它不进入 `settings_json`。`enableCitySearch` 控制玩家答题地图是否提供本地城市搜索入口；`enablePreciseSearch` 额外允许同一个入口联网搜索精确地点，**开启精确搜索必定同时开启城市搜索**。搜索只移动地图视野，不选择 / 修改坐标、不提交答案。房间设置不含题数：新房间从 0 题开始，题数完全由房主保存的有序选题列表长度派生，没有默认题数或 1–100 的业务上限。创建成功返回 201、六位数字 `joinCode`、`managementKey`，并设置 `tl_admin`；之后该房间的管理会话可再次读取这个 Key：

```json
{
  "room": {
    "joinCode": "012345",
    "displayName": "",
    "settings": {
      "answerDurationSeconds": 60,
      "enableCitySearch": false,
      "enablePreciseSearch": false
    },
    "questionIds": [],
    "questionCount": 0,
    "readyQuestionCount": 0,
    "activeSessionId": null,
    "latestSessionId": null,
    "createdAt": "…",
    "updatedAt": "…"
  },
  "managementKey": "创建时生成的随机 Key",
  "adminSessionExpiresAt": "2026-11-21T08:00:00.000Z"
}
```

房间号保留前导零。管理 Key 不得放入 URL、二维码或日志。

### 3.3 恢复管理会话

**全局 Key 恢复（推荐）**：`POST /api/admin/session`，请求体只有管理 Key：

```json
{ "managementKey": "创建房间时保存的 Key" }
```

- 服务端先按 Key 原值唯一查找所属房间；未命中且旧行仅有非空 `management_key_hash` 时，回退做摘要验证。新房间不再计算 / 保存摘要。
- 成功返回 200，设置该房间的 `tl_admin`（7 天），并返回房间视图与导航信息：

```json
{
  "room": {
    "joinCode": "012345",
    "displayName": "周六夜场",
    "settings": {
      "answerDurationSeconds": 60,
      "enableCitySearch": false,
      "enablePreciseSearch": false
    },
    "questionIds": [],
    "questionCount": 0,
    "readyQuestionCount": 0,
    "activeSessionId": null,
    "latestSessionId": null,
    "createdAt": "…",
    "updatedAt": "…"
  },
  "adminSessionExpiresAt": "2026-11-23T08:00:00.000Z",
  "navigation": { "joinCode": "012345", "managePath": "/manage/012345" }
}
```

- Key 错误或不存在统一返回 401 `invalid_credentials`，不区分“Key 不存在”与“房间不存在”；失败不修改任何房间字段。
- 旧房间只用摘要验证成功时，服务端补录 Key 原值并把 legacy 摘要清空为 `''`；无法从摘要还原旧 Key，因此不会旋转或把摘要当明文。
- 恢复响应不回显 Key；服务端不记录请求体中的 Key。前端只在内存表单中使用，成功后应导航到 `navigation.managePath`，不要拼接带 Key 的地址。
- 同一浏览器已有玩家身份时，恢复管理会话会把该玩家从该房间当前未结束赛次名单中移除（与旧版登录一致）。
- 管理 Cookie 仍按房间生效：恢复房间 A 后访问房间 B 管理接口返回 403 `admin_required`；再次恢复房间 B 会替换当前管理 Cookie。

**旧版按房间登录（兼容保留）**：`POST /api/rooms/:joinCode/admin/session`，请求 `{ "managementKey": "…" }`。成功设置 `tl_admin` 并返回 `{ room, adminSessionExpiresAt }`；房间不存在或 Key 错误统一返回 401 `invalid_credentials`。旧房间用原值或摘要验证成功后会补录原值并清空 legacy 摘要；失败不改变数据或权限。该端点仅为兼容已存在的客户端保留，新前端统一使用全局恢复；两者校验规则与会话签发一致。

**退出**：`DELETE /api/rooms/:joinCode/admin/session` 清除当前管理 Cookie 并返回 `{ "ok": true }`。

### 3.4 查看房间管理 Key

`GET /api/rooms/:joinCode/admin/key` 只接受**该房间**的有效管理 Cookie，响应 `Cache-Control: no-store`：

```json
{ "managementKey": "该房间的管理 Key" }
```

- 新房间按原值保存，打开即可查看 / 复制；旧房间仅保存摘要时返回 `{ "managementKey": null }`。
- 匿名、玩家身份或其他房间的管理会话不能读取：无管理会话 401 `admin_required`，跨房间 403 `admin_required`。
- 旧房间返回 `null` 时，前端提示用户在该房间用已保存的 Key 验证一次（复用按房间登录端点），补录成功后再次读取即可显示。
- 公开房间信息 `GET /api/rooms/:joinCode`、SSE 事件、加入链接与二维码均不包含管理 Key。

### 3.5 房间设置与排序

`PATCH /api/rooms/:joinCode/settings`，请求体接受 `answerDurationSeconds`、`enableCitySearch`、`enablePreciseSearch` 与可选的 `displayName`，至少提供一项：

```json
{ "answerDurationSeconds": 90, "enableCitySearch": true, "enablePreciseSearch": true, "displayName": "周六夜场" }
```

- `displayName` 是房间级独立字符串字段，**不写入 `settings_json`**。服务端 trim 首尾空白，按 Unicode 码点最多 60 个；空字符串表示未设置。新房间、旧房间迁移后均默认空串；复制房间继承名称。等待阶段可修改，进行中返回 409 `room_locked`。房主页面与玩家页面顶部展示，空串时回退显示房间号。
- 只提交 `displayName` 也是合法 PATCH；设置字段全部缺失且没有 `displayName` 时返回 400。非字符串 `displayName` 返回 400，不接受隐式转换。
- `answerDurationSeconds` 边界 10–1800，默认 60。
- `enableCitySearch` / `enablePreciseSearch` 必须是布尔值，默认 `false`；旧房间 / 旧赛次缺少 `enableCitySearch` 或 `enablePreciseSearch` 时规范化为 `false`，已有 `enableCitySearch` 保留。
- 联动规则：`enablePreciseSearch=true` 会同时开启 `enableCitySearch`（矛盾请求 `enableCitySearch=false` + `enablePreciseSearch=true` 以精确搜索为准，两者均 `true`）；关闭 `enableCitySearch` 且未显式提供 `enablePreciseSearch=true` 时精确搜索一并关闭；只关闭 `enablePreciseSearch` 时保留城市搜索。读取时 `enablePreciseSearch=true` 也强制 `enableCitySearch=true`。
- 未提供的字段保持原值；设置字段全部缺失且没有 `displayName` 时返回 400。字符串 `"true"`、数字或 `null` 等非布尔原始 JSON 类型返回 400，不接受隐式转换。
- **题数不是设置字段**：旧客户端的 `questionCount` 会被拒绝（`additionalProperties: false`）。题目数量恒等于 `questionIds` 有序列表长度，`RoomAdminView.questionCount` 是只读派生值，`readyQuestionCount` 是派生就绪数。
- 进行中的赛次（`answering` / `question_result`）锁定房间设置、顺序和所用题目，修改返回 409 `room_locked`；等待阶段允许修改并同步到等待赛次。玩家始终使用当前赛次下发的 `settings`。
- 展示名称变更会触发本房间 SSE `room-state`；`PublicRoomInfo`、`RoomAdminView`、`SessionAdminView` / `SessionPlayerView` 都包含最新值（赛次视图字段名为 `roomDisplayName`）。

`PUT /api/rooms/:joinCode/questions/order`：

```json
{ "questionIds": ["q-b", "q-a"] }
```

必须全部属于本房间、不得重复，长度不设固定上限。列表长度就是下一次赛次的题数：1 题可开始，0 题不能开始，所选题目必须全部 `ready`；进行中的赛次使用创建/同步时的列表并锁定。创建题目不会自动加入顺序，需要显式设置；未选中的草稿 / 就绪题目不会进入赛次，也不会被静默丢弃。旧数据库 `settings_json` 中遗留的 `questionCount` 会被迁移/读取时清理，历史赛次的题列表与已结算成绩不受影响。

### 3.6 复制房间

`POST /api/rooms/:joinCode/copy` 无请求体。返回 201，新房间号、新管理 Key；复制设置、全部题目内容（新题目 ID）和顺序，不复制赛次/历史/提交。题目图片资源共享同一 asset，因此源房间与复制房间的房主都可按各自房间读取该图。

## 4. 题目、地点简介与图片

### 4.1 题目字段

- `description`：可选地点简介，支持 Markdown，仅答案阶段展示；字符串，默认 `''`。准备期与答题阶段玩家视图恒为空字符串，答案揭晓后随地点名称公开，且不包含 `notes`。
- `notes`：仅房主可见内部备注，**永远不进入玩家 DTO、SSE、结果或历史公开部分**。
- `locationName`：地点名称；答案揭晓前玩家读取为 `null`。
- `answer`：WGS84 标准答案；只在结果 / 总成绩阶段对玩家公开。
- `status`：`empty` / `draft` / `ready`。
- `readiness.missing`：`image` / `locationName` / `answer`。`ready` 需要图片、地点名称、答案坐标，与 `description` 无关。

创建题目：

```json
{
  "imageId": "…",
  "locationName": "上海外滩",
  "description": "可选地点简介，支持 Markdown，仅答案阶段展示",
  "notes": "这是仅房主可见的备注",
  "answer": { "lat": 31.2304, "lng": 121.4737 },
  "tags": ["城市"],
  "status": "ready"
}
```

未指定 `status` 时，有任何内容为 `draft`，否则 `empty`。更新题目时，若当前为 `ready` 且修改了内容但未显式再次传 `status: "ready"`，会自动回到 `draft`，要求房主重新确认。`description: null` 等同于清空为 `''`。

### 4.2 图片上传

`POST /api/rooms/:joinCode/images`：

- 请求体是原始图片二进制，不是 multipart。
- `Content-Type` 必须是 `image/jpeg`、`image/png` 或 `image/webp`。
- 最大 15 MiB；解码像素上限默认 40,000,000，可用 `MAX_IMAGE_PIXELS` 调整。
- 服务端使用 exifr 提取 EXIF GPS，用 sharp 自动按方向旋转、生成最长边 2048 的 WebP、移除 EXIF/GPS，再写入持久化目录。
- 响应：

```json
{
  "image": {
    "id": "…",
    "url": "/api/images/…",
    "mediaType": "image/webp",
    "byteSize": 123456,
    "width": 2048,
    "height": 1365,
    "createdAt": "…"
  },
  "exifLocation": { "lat": 31.2304, "lng": 121.4737 }
}
```

`exifLocation` 为 `null` 时需手动选点。响应中不包含原图、原始文件名或 EXIF 原文。

### 4.3 图片访问授权

图片不是公开静态目录，`GET /api/images/:imageId` 按身份与赛次进度授权：

| 身份 | 可读范围 |
| --- | --- |
| 房间管理员 | 本房间上传的图片；本房间任一题目引用的图片（包括复制房间共享 asset） |
| 已加入玩家 | 已加入赛次中：`finished` 全部题目；`answering` / `question_result` 当前题及已结算题；未来题不可读 |
| 等待阶段 / 未加入 / 无关房间 | 拒绝（404，避免确认资源存在） |

玩家只拿 WebP 展示图，不存在原图公开 URL。

## 5. 赛次、提交与阶段推进

### 5.1 创建与加入

`POST /api/rooms/:joinCode/sessions`（管理）创建等待赛次，返回 201 `SessionAdminView`。同一房间同时最多一个未结束赛次；最后一题结果但未 `finish` 仍算未结束。

`POST /api/rooms/:joinCode/join`（玩家）加入当前未结束赛次，返回 `SessionPlayerView`。允许中途加入，从当前阶段参与；已结束则 409 `join_closed`。名单保存在赛次 JSON `players` 中，未作答者也在名单与排名中。

`GET /api/rooms/:joinCode/session` 返回最新赛次视图：

- 该房间有效管理 Cookie → `SessionAdminView`
- 否则玩家 Cookie + 已加入该赛次 → `SessionPlayerView`
- 未加入 → 403 `not_joined`

两类赛次视图都包含 `roomCode` 与 `roomDisplayName`（房间当前展示名称，空串表示未设置；不是赛次快照）。

玩家视图关键字段：

```json
{
  "role": "player",
  "currentQuestion": {
    "id": "…",
    "index": 0,
    "imageUrl": "/api/images/…",
    "description": "",
    "locationName": null,
    "answer": null,
    "revealed": false
  },
  "me": {
    "playerId": "…",
    "nickname": "玩家-1A2B",
    "hasSubmitted": true,
    "submittedAt": "…",
    "submission": {
      "questionId": "…",
      "lat": 31.23,
      "lng": 121.47,
      "revision": 2,
      "submittedAt": "…",
      "updatedAt": "…"
    }
  }
}
```

`me.submission` 是**本人当前题最后一次成功提交**，只按当前玩家过滤；未提交为 `null`。刷新 / 重连应使用该字段恢复 marker，不要依赖本地缓存。`submission` 不含距离 / 得分，避免反推答案。其他玩家坐标只在结果阶段公开。准备期与答题阶段的 `currentQuestion.description` 恒为 `''`；地点简介支持 Markdown，仅答案阶段（本题结果 / 历史）展示。

#### 统一揭题时间字段

- `questionStartedAt`：本题**统一揭题时刻**（绝对时间）。`start` / `next-question` 成功后写入 = 动作时间 + 5 秒准备期（契约常量 `QUESTION_REVEAL_DELAY_MS`）。该字段复用现有的 `question_started_at` 列，不新增实体、不新增阶段。
- `deadlineAt`：等于 `questionStartedAt + settings.answerDurationSeconds * 1000`；准备期**不计入**作答时长。
- 刷新、重连、准备期晚加入都读取同一个绝对时刻，不会重新等待一轮 5 秒；晚到的客户端到点立即揭题。
- 准备期内完整视图已下发本题 `imageUrl` 供客户端预加载；`description` 恒为 `''`，`revealed` 仍为 `false`，`locationName` / `answer` 为 `null`。客户端必须隐藏图片、题干与地图操作，只显示最长 5 秒的准备倒计时。
- 服务端以自身时间裁决：`now < questionStartedAt` 时提交返回 409 `question_not_started`，手动结束本题同样返回 409 `question_not_started`；`SessionAdminView.canEndQuestion` 在准备期为 `false`。
- `canEndQuestion` 只取决于“是否已过揭题时刻”（`answering` 且 `now >= questionStartedAt`），**与已提交人数无关**：零提交时揭题后同样可结束。准备期拉到的视图会缓存 `canEndQuestion=false`，客户端到点后应重新读取一次完整视图并在本地按绝对时刻解禁，最终仍以服务端 409 兜底。
- UI 的“本题已结算 / 结果页”即 API 阶段 `question_result`；`GET /api/rooms/:joinCode/session/results` 返回的 `result` 对象只在 `question_result` / `finished` 可读。文档与验收表中“结果阶段”均指该 API 阶段名。
- 客户端时间校准：HTTP 边界记录发出 / 收到响应的单调时刻，用 `serverNow + rtt/2` 作为最佳中点估计，并用单调时间推进（本地 `Date.now()` 偏差 / 跳变不参与判定）。高 RTT 样本**会保留**（冷启动唯一信息），不会把旧 `serverNow` 硬锚到收到时刻；客户端还会主动请求轻量 `GET /api/health`（只含 `serverNow`）重采样，尽快拿到低 RTT 样本。
- 揭题判定只在估计时间 `>= questionStartedAt` 时发生；`uncertaintyMs`（rtt/2）只作诊断，**不因不确定而提前揭题**。全部链路都很慢时中点估计存在 rtt/2 量级固有误差（可能提前或滞后），文档不承诺绝对同步；服务端仍会拒绝揭题前提交。
- SSE `room-state` 摘要仍是安全摘要（不含题目内容与答案），客户端收到后重新拉取完整视图。

### 5.2 提交 / 修改答案

`PUT /api/rooms/:joinCode/session/submissions`：

```json
{ "questionId": "当前题 ID", "lat": 31.23, "lng": 121.47 }
```

- 只能提交当前题；`questionId` 不匹配返回 409 `question_mismatch`。
- 揭题前（准备期，`now < questionStartedAt`）提交返回 409 `question_not_started`，不写入 / 不修改任何作答。
- 截止前允许修改；每人每题一条记录，以最后一次成功提交为准，`revision` 递增。
- 服务端以自身截止时间为准；即使定时器延迟，截止后提交也返回 409 `submission_closed`。
- 响应：

```json
{
  "session": { "role": "player", "me": { "submission": { "…": "…" } }, "…": "…" },
  "submission": {
    "questionId": "…",
    "lat": 31.23,
    "lng": 121.47,
    "revision": 2,
    "submittedAt": "…",
    "updatedAt": "…"
  }
}
```

### 5.3 阶段与版本

阶段固定为：`waiting` → `answering` → `question_result` →（下一题）`answering` … → `finished`。本题结果**绝不自动推进**，下一题与总成绩只由房主手动触发。

所有阶段动作请求体：

```json
{ "expectedPhaseVersion": 3 }
```

响应均为最新 `SessionAdminView`。版本不一致返回 409 `stale_phase_version`，前端应刷新视图后重试。

可选请求头：

```text
Idempotency-Key: <8–200 字符，建议 UUID>
```

同一 Key 重试同一动作会返回当前视图，不会重复推进 / 重复结算；Key 用于其他动作返回 409 `idempotency_key_reused`。

动作：

| 动作 | 前置阶段 | 行为 |
| --- | --- | --- |
| `start` | waiting | 校验有序题目列表非空、无重复、全部 ready（列表长度即题数），进入第一题答题：`questionStartedAt = now + 5s`，`deadlineAt = questionStartedAt + 时长`；0 题返回 409 `no_questions` |
| `end-question` | answering 且已揭题 | 手动结束本题，进入 `question_result`；准备期返回 409 `question_not_started`；与超时结算竞争时只结算一次 |
| `next-question` | question_result 且非最后一题 | 进入下一题答题，同样 `questionStartedAt = now + 5s`、`deadlineAt = questionStartedAt + 时长` |
| `finish` | 最后一题 question_result | 结束赛次并记录 `endedAt` |

统一揭题对阶段没有新增状态：准备期仍属于 `answering`，只是 `now < questionStartedAt`。服务端据此拒绝提交与手动结束，超时结算仍只看 `deadlineAt`；已有结果 / 幂等 / 重启恢复规则不变。

等待阶段修改房间设置 / 题序会同步到等待赛次并推进 `phaseVersion`；开始后锁定。

### 5.4 本题结果

`GET /api/rooms/:joinCode/session/results` 仅在 `question_result` / `finished` 可读，答题中返回 409 `results_not_available`。玩家必须已加入本赛次。

```json
{
  "sessionId": "…",
  "roomCode": "012345",
  "questionId": "…",
  "questionIndex": 0,
  "phase": "question_result",
  "question": {
    "id": "…",
    "index": 0,
    "imageUrl": "/api/images/…",
    "description": "可选地点简介，支持 Markdown，仅答案阶段展示",
    "locationName": "上海外滩",
    "answer": { "lat": 31.2304, "lng": 121.4737 }
  },
  "submissions": [
    {
      "playerId": "…",
      "nickname": "玩家-1A2B",
      "answer": { "lat": 31.23, "lng": 121.47 },
      "distanceKm": 0.08,
      "score": 100,
      "submittedAt": "…",
      "updatedAt": "…"
    }
  ],
  "unansweredPlayers": [{ "id": "…", "nickname": "未作答玩家" }],
  "answeredCount": 1,
  "playerCount": 2,
  "serverNow": "…"
}
```

结果只含 `description`（可选地点简介，支持 Markdown，仅答案阶段展示），不含 `notes`。

### 5.5 排名

`GET /api/rooms/:joinCode/sessions/:sessionId/rankings`：

- 玩家仅在该赛次 `finished` 后可读；管理员同样只在 finished 后可读。
- 总分为本赛次各题得分之和；未作答 / 未提交计 0 分并保留在名单中。
- 同分并列使用 competition ranking（1、2、2、4）。
- 房主不参加排名；同房间管理 Cookie 不能 join / submit。

### 5.6 历史

`GET /api/rooms/:joinCode/history`（管理）返回已完成赛次摘要与 `contentNotice`：

```json
{
  "joinCode": "012345",
  "contentNotice": "历史记录展示题目当前内容…已结算…不会…重算。",
  "sessions": [
    {
      "sessionId": "…",
      "sequence": 2,
      "phase": "finished",
      "questionCount": 2,
      "playerCount": 5,
      "answeredPlayerCount": 4,
      "topScore": 860,
      "winners": [{ "id": "…", "nickname": "…" }],
      "createdAt": "…",
      "startedAt": "…",
      "finishedAt": "…"
    }
  ]
}
```

`GET /api/rooms/:joinCode/history/:sessionId` 返回 `rankings` 与逐题当前内容、提交、得分，`scoresFrozen: true`。

**不保存题目内容快照**：历史展示题目当前 `description` / `locationName` / `answer` / 图片；已结算距离与得分在提交 / 结算时固化，不因后续编辑或评分规则调整重算。删除被任何赛次使用的题目会被拒绝（409 `question_in_use`）。

## 6. SSE

`GET /api/rooms/:joinCode/events`，`text/event-stream`。需要该房间管理 Cookie 或任意玩家 Cookie；连接后立即收到一次最新 `room-state`。摘要不包含答案、地点简介、内部备注、玩家昵称或任何坐标。

事件名固定为：

- `room-state`：`RoomStateEvent`
- `heartbeat`：`HeartbeatEvent`（约每 15 秒）

```text
event: room-state
data: {"type":"room-state","roomCode":"012345","roomDisplayName":"周六夜场","session":{"sessionId":"…","phase":"answering","phaseVersion":3,"currentIndex":0,"questionCount":2,"playerCount":4,"submissionCount":2,"serverNow":"…"}}

event: heartbeat
data: {"type":"heartbeat","serverNow":"…"}
```

客户端收到 `room-state` 后重新请求完整 `/session`（以及结果 / 排名接口）；不要从 SSE 摘要推断答案。断线重连后先拉完整视图；SSE 仅作低延迟通知。

响应头包含 `Cache-Control: no-cache, no-transform`、`X-Accel-Buffering: no`，服务端不做压缩 / 缓冲。若前置反向代理，需要关闭 SSE 缓冲并延长读超时。

## 7. 生产静态资源与地图

单 Node 生产模式同时提供：

| 路径 | 内容 |
| --- | --- |
| `/` 与 SPA 深链 | `apps/web/dist` 构建产物；非 API GET 的 HTML 导航 fallback 到 `index.html` |
| `/api/*` | API；未知路径返回 JSON 404，不被 SPA 吞掉 |
| `/maps/*` | 样式与 GeoJSON 静态资源（默认 `apps/web/public/maps`，可用 `MAPS_DIR`） |
| `/map-tiles/:z/:x/:y` | 严格代理到 `MAPTILER_ORIGIN/api/tiles/china-2020/:z/:x/:y` |
| `/admin`、`/admin/*` | 明确 404，不代理 MapTiler 管理端点 |
| `/map-tiles/admin` 等非 z/x/y 路径 | 明确 404，不访问上游 |

- 手机与大屏都通过 Node 的主机 IP 访问；浏览器不直接请求 `localhost:3650`。
- Node 默认监听 `0.0.0.0`；局域网 HTTP 使用 `COOKIE_SECURE=false`。
- 瓦片响应保留二进制 Content-Type、ETag、Last-Modified、Cache-Control；代理只读取 china-2020 XYZ 瓦片，不管理 MapTiler 容器 / 许可证。
- 前端开发由 Vite 代理 `/api` 与 `/map-tiles`；生产必须由 Node 提供上述同源路径。

## 8. 数据库与启动

- SQLite + better-sqlite3 + Drizzle，迁移在启动时自动执行。
- 结构化数据在 `DATABASE_PATH`，展示图在 `STORAGE_DIR`。
- 服务重启后恢复检查点；若答题已超时，只结算当前题并停留在本题结果，不连续跳题。
- 启动 / 定时器都调用同一结算逻辑，`phaseVersion` 乐观并发 + `Idempotency-Key` 防止重复结算与重复推进。

配置项见根目录 `.env.example`，启动与测试命令见根 `README.md`、`apps/server/README.md`。


## 房间评分参数 D（2026-11-17）

`RoomSettings` 增加 `scoreDecayMeters`（整数，单位米，1–100000000，默认 10000000）。创建房间与 `PATCH /api/rooms/:joinCode/settings` 可选传入该字段，未传保留原值；旧房间 / 赛次缺失时使用默认值。房间复制保留 D。沿用管理权限校验与进行中锁定规则，等待赛次同步设置，开始后使用赛次 settings 中的 D。

评分为 `round(100 × exp(-10 × distanceMeters / scoreDecayMeters))`，限制在 0–100；未作答 0 分，不计速度。已有作答与历史得分不重算。管理页“记分测试”仅在本地计算，不调用提交接口，D 草稿需保存后才影响正式比赛。
