# 2026-11-17 答题地图全屏按钮部署

- 用户授权直接实现、提交并部署，不使用 pi。
- 功能提交：`fc8fdf4`（本地提交，未 push）。包含新操作浮层及其必要的已上线地图全屏基础；图片预览、地图样式与其他无关工作区改动未纳入提交。
- 前端验证：`pnpm typecheck:web`、`pnpm test:web`（21 files / 132 tests）、`pnpm build:web`、`git diff --check` 通过。
- 构建来自当前工作区，保留此前已上线但未提交的图片预览与地图样式等基线，不能等同纯 Git HEAD。
- release：`<PROJECT_ROOT>/data/releases/20261117-160007`；`web` 复制自 `apps/web/dist`，`maps` 复制自 `apps/web/public/maps`。
- 核对旧 PID 78672 的命令与 3000 监听归属后 SIGINT，等待端口释放，沿用原 Node 路径与生产配置，仅更新 WEB_DIST_DIR / MAPS_DIR；新 PID **80505**。
- 日志：`<PROJECT_ROOT>/data/deploy-logs/server-20261117-160007.log`。
- 本轮未重新构建或替换 server / contracts 产物，未修改数据库、uploads，未操作 MapTiler。

只读检查：本机 `127.0.0.1:3000` 与局域网 `<LAN_IP>:3000` 的 `/api/health`、`/` 均为 200。线上资源与 release 逐字节一致：

| 资源 | SHA-256 |
| --- | --- |
| `/assets/index-L0cBKpXY.js` | `2e0298ce28cb133768a6f28ad6f94f3e777c1cc6609c68fd618b28bab8eb2598` |
| `/assets/index-CynPafCq.css` | `e947ea0a9d4ac31432bb1c4c4f7304ea0f4524a527a789e778dbfaa4d1fa790b` |

未覆盖：未运行冻结的浏览器 E2E，未做实体手机、视觉或生产答案提交验收。不能把上述检查视为浏览器交互通过。

回滚：精确重启当前正式 Node，将 WEB_DIST_DIR / MAPS_DIR 指回 `data/releases/20261117-155306/{web,maps}`；数据库与 server 产物不变。
