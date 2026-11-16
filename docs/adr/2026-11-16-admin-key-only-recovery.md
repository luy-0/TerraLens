# ADR 2026-11-16：管理 Key 单字段恢复（无需房间号）

- **状态：已接受并实现；其中 Key 摘要存储与“响应不回显”细节已被 `2026-11-16-management-key-plaintext.md` 更新。**
- **日期：2026-11-16。**
- **关联：`docs/adr/2026-11-14-identity-and-room-scope.md`（决策 2/3/4）、`docs/api.md` 3.3。**

## 背景

旧流程要求用户同时提供房间号与管理 Key，且从首页“恢复主持人”和某个 `/manage/:code` 页面的权限门进入时，都需要预先知道房间号。换设备或清除浏览器数据后，用户往往只保存了 Key，房间号易丢失，导致无法恢复主持人权限。要求：只凭管理 Key 即可恢复。

## 决策

1. 新增 `POST /api/admin/session`，请求体只有 `{ managementKey }`。当时实现对该明文做 SHA-256 摘要查找；后续用户明确改为原值保存，旧摘要仅作兼容回退，详见 `2026-11-16-management-key-plaintext.md`。
2. 命中后按既有规则签发该房间的 `tl_admin`（HttpOnly、SameSite=Lax、Path=/、7 天），返回 `AdminKeyRecoveryResponse`：`room`、`adminSessionExpiresAt` 与 `navigation { joinCode, managePath }`。前端成功后导航到 `navigation.managePath`，地址只含房间号。
3. Key 只出现在 JSON 请求体与内存表单：不进入 URL、查询参数、二维码、浏览器存储、Cookie 明文或日志；响应不回显 Key。
4. 错误或不存在统一返回 `401 invalid_credentials`，不区分“Key 不存在 / 房间不存在”，减少枚举。
5. 与按房间登录共用同一签发逻辑：同一浏览器已有玩家身份时，恢复时把该玩家从该房间当前未结束赛次名单移除，确保房主不进入排名。
6. 权限仍按房间生效：恢复房间 A 后访问房间 B 管理接口返回 `403 admin_required`；再次恢复房间 B 会替换当前浏览器管理 Cookie，此后只携带新房间会话，不产生跨房间授权。
7. 旧端点 `POST /api/rooms/:joinCode/admin/session` 保留为兼容，新前端统一使用 `API_PATHS.adminSession`。

## 技术选择

- 复用 `RoomService.findByManagementKey` 做原值优先 / 旧摘要回退查找，复用 `openAdminSession` 统一签发与名单移除，避免两套登录逻辑分叉。
- 契约新增 `AdminKeyRecoveryRequest` / `AdminKeyRecoveryNavigation` / `AdminKeyRecoveryResponse` 并注册 JSON Schema；前端在 API 边界显式映射为 `ManagementRecovery { code, managePath }`。
- 前端网络层路径直接引用 `API_PATHS.adminSession`，不维护临时字符串。

## 后果与已知限制

- 找到房间依赖原值唯一；旧行回退到摘要相等并补录原值，摘要不当作明文。
- 一个浏览器仍只能保留一个房间管理会话；需并行主持时使用不同浏览器 / 无痕上下文。
- Key 丢失且无有效会话仍无法恢复，无找回渠道（未变）。
- 恢复端点无额外限流；公网部署前应加反代限流（剩余事项）。

## 验证

- `apps/server/test/admin-key-recovery.test.ts`：仅 Key 命中房间、安全 Cookie、恢复响应不回显、数据库原值 / 旧摘要兼容、错误 Key 401 无 Cookie、跨房间 403、切换 Key 后浏览器仅授权新房间、先玩后恢复移除当前赛次名单。
- `tests/e2e/admin-key-recovery.spec.ts`：真实浏览器首页仅填 Key 恢复、错误 Key 拒绝、刷新保持权限、从别的 manage 页输入 Key 导航所属房间、Key 不入 URL/localStorage/sessionStorage。
