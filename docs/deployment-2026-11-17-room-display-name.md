# 2026-11-17 房间展示名称部署记录

## 1. 授权与范围

- 用户明确要求：**停止一切检查，直接部署**。本轮不跑测试、不重新构建、不做审计 / 哈希比对 / 只读业务验收 / 浏览器验证。
- 功能提交：`82eb3e5 feat(room): 支持房间展示名称`（最终 build 与 tests 已由前序流程确认通过）。
- 复用 `apps/web/dist`、`apps/server/dist`、`packages/contracts/dist` 现有产物；数据库完整备份已完成：
  `data/backups/20261117-151702-room-display-name`（integrity ok）。

## 2. 部署前拓扑

| 项 | 值 |
| --- | --- |
| 旧进程 | PID **19844**（父 1），`<NODE_BIN> <PROJECT_ROOT>/apps/server/dist/index.js`，cwd 仓库根，起始 2026-11-16 23:36:33 |
| 监听 | `*:3000`（IPv4） |
| 旧 release | `data/releases/20261116-233622/{web,maps}` |
| 服务配置 | `NODE_ENV=production HOST=0.0.0.0 PORT=3000 MAPTILER_ORIGIN=http://127.0.0.1:3650 COOKIE_SECURE=false DATABASE_PATH=<PROJECT_ROOT>/data/terralens.sqlite STORAGE_DIR=<PROJECT_ROOT>/data/uploads` |

## 3. 新 release

路径 `data/releases/20261117-152305/`：`web/` 由 `apps/web/dist/` 复制，`maps/` 由 `apps/web/dist/maps/` 复制。

## 4. 切换

1. 核对 3000 端口监听者确为 PID 19844 后 `kill -INT 19844`，进程正常退出（约 200 ms），端口释放。未按端口杀进程，未删 DB / uploads。
2. 沿用原 node 绝对路径、仓库根 cwd、原全部环境变量，仅将 `WEB_DIST_DIR` / `MAPS_DIR` 指向新 release 后后台启动。
3. 新 PID **70769**，父进程 1；启动包装 shell（70767，本次 `bash -c`）已单独清理。
4. 启动日志：`data/deploy-logs/server-20261117-152305.log`；启动时自动执行迁移（含 `display_name` 相关变更），无 error 级别记录。

## 5. 最小启动确认

| 检查 | 结果 |
| --- | --- |
| 监听 | `127.0.0.1:3000`、`<LAN_IP>:3000`、`<TAILSCALE_IP>:3000` |
| `GET /api/health` | 200，`{"status":"ok",...}` |
| `GET /` | 200 |

## 6. 访问地址

- 局域网：`http://<LAN_IP>:3000`
- 本机：`http://127.0.0.1:3000`

## 7. 未覆盖

- 按用户要求未跑测试、未做浏览器 / 实体设备核验、未做哈希比对与业务接口验收；展示名称的实际 UI 表现需现场确认。
- MapTiler 未做任何操作；未 push。

## 8. 回滚

将 `WEB_DIST_DIR` / `MAPS_DIR` 指回 `data/releases/20261116-233622/{web,maps}` 后精确重启当前 node；
如需回到更早版本，可用 `<LOCAL_TEMP_PATH>` 构建出的 server / contracts dist。
DB 回退使用备份 `data/backups/20261117-151702-room-display-name`。
