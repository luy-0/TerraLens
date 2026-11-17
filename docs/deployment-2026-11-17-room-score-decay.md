# 2026-11-17 房间 D 与记分测试：提交部署记录

用户授权直接实现、轻量验证、提交部署。新增房间评分参数 `scoreDecayMeters`，设置内“记分测试”支持地图 A/B 两点及 D 草稿实时评分；正式成绩读取赛次 D，旧数据回退 5650000 米，历史分数不重算。无 SQL 迁移，无新增依赖。

验证实际通过：`pnpm schemas`（56 份）、`pnpm typecheck`、`pnpm build`；后端 19 files / 97 tests；前端相关评分与房间设置 2 files / 20 tests。日志分别为 `<LOCAL_TEMP_PATH>`。未运行浏览器 E2E、未做真实手机与地图交互视觉验收。

部署核验时间：2026-11-17 16:11（Asia/Shanghai）。本窗口准备精确重启旧 PID 80505 时发现它已退出，未发送信号。重新核实发现另一窗口已启动 PID 85279，运行同一 `apps/server/dist/index.js`，正式 release 为 `data/releases/20261117-161039/{web,maps}`。

只读核验：`GET http://127.0.0.1:3000/api/health` 200；首页主资源 `/assets/index-Xq4Mz82n.js` 与本窗口检查通过的 `apps/web/dist` 逐字节一致，包含 `scoreDecayMeters` 和“记分测试”；SHA256 `a23feddfb4c40f8e91f574a0df785797ef1aafdf7b0c02711042e6a46cff6f0c`。因此确认本功能已进入当前正式部署，未再次重启。正式数据库未进行写入型试验，未操作 MapTiler，未 push。

部署产物来自共享工作区，还包含其他窗口已上线的未提交改动，不能等同于纯本次提交。提交仅纳入本功能变更，保留其他工作区改动。
