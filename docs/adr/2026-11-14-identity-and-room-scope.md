# ADR 2026-11-14：身份、管理 Key 与房间级权限

- **状态：已接受并实现；决策 2 的 Key 存储已由 `2026-11-16-management-key-plaintext.md` 更新。**
- **日期：2026-11-14。**
- **关联：`docs/adr/2026-11-14-integration-boundaries.md` 决策三。**

## 决策

1. 玩家身份为浏览器轻量身份：`tl_player` HttpOnly、SameSite=Lax、Path=/、30 天；无账号、密码、邮箱、Guest。服务端保存会话 token 的 SHA-256 摘要与玩家 ID，不信任客户端传入的玩家 ID。
2. 管理 Key 由 32 字节随机数生成（base64url），按原值保存并可由该房间管理会话再次查看；旧库只保存 SHA-256 摘要的行验证成功后补录原值。Key 不进入公开房间信息、SSE、链接或二维码。MVP 不做 Key 轮换。
3. 管理会话为 `tl_admin` HttpOnly、SameSite=Lax、7 天；服务端保存 token 摘要、房间 ID、过期时间。一个浏览器只保留一个管理会话；登录另一房间会替换 Cookie，但不产生跨房间权限。
4. 管理权限**按房间**判断：管理 Cookie 所属房间必须与目标房间一致；持房间 A 管理 Cookie 的浏览器可以在房间 B 以玩家身份加入 / 提交，但在房间 A 加入 / 提交返回 `403 host_cannot_play`。
5. 同一浏览器以玩家身份加入后，再登录该房间管理会话时，服务端将该玩家从当前未结束赛次名单移除，并删除其当前赛次提交，确保房主不进入排名。
6. 排名聚合只使用赛次玩家名单；同房间管理 Cookie 无法加入，因此房主不会以 0 分混入。历史已结束赛次不追溯改写。
7. 局域网 HTTP 默认 `COOKIE_SECURE=false`；只有 HTTPS 终止后显式设为 true。管理 Key 不放入 URL、二维码、日志。

## 技术选择

- SHA-256 保留用于玩家 / 管理会话 token 与旧库 Key 摘要兼容；新房间管理 Key 按原值保存，不再计算摘要。摘要比较使用 `timingSafeEqual`。
- 管理登录失败对“房间不存在”和“Key 错误”统一返回 401 `invalid_credentials`，减少枚举。
- 玩家 / 管理会话表属于技术基础设施，不新增业务角色。
- `getAdmin()` / `requireAdmin()` 在服务层校验房间维度；HTTP 路由的 host 禁玩检查调用房间级判断，不只看“是否有管理 Cookie”。

## 后果与已知限制

- 一个浏览器不能同时主持两个房间；需要时可使用不同浏览器 / 无痕上下文或不同 Key 会话。MVP 接受。
- 管理 Key 丢失且没有有效管理会话时无法恢复管理权限；无找回渠道。
- 管理登录无额外限流；公网部署前应加反代限流（剩余事项）。
- 历史赛次中曾以玩家身份加入并已结束的房主不会被追溯删除（登录发生在赛后）；当前进行中的赛次会被移除。

## 验证

- `apps/server/test/auth.test.ts`：Key 原值 / 旧摘要兼容、错误 Key、房间维度、同房间 host 禁玩、跨房间玩家、会话过期、房主移除、退出。
- `apps/server/test/integration-contract.test.ts`：房间 A 管理员在房间 B 可作玩家，在房间 A 被拒绝。
- `apps/server/test/game-flow.test.ts`：排名不含房主。
