# 2026-11-17 默认 D 改为 1000 万米

默认 D 由 5650000 改为 10000000 米，统一契约、前后端评分默认参数、设置提示及恢复默认操作。已存储 D 的房间 / 赛次不修改，历史得分不重算。

实际通过：Schema 56 份生成、typecheck、build；后端 19 files / 98 tests、前端 21 files / 134 tests。日志 `<LOCAL_TEMP_PATH>`。未运行浏览器 E2E。

按授权精确停止原正式 Node PID 85279，新 Node PID 91111，release `<PROJECT_ROOT>/data/releases/20261117-164307`。健康接口 200，线上主资源 `/assets/index-C9ssWJsQ.js` 与构建逐字节一致；SHA256 `d2a33d8d4ae96d264b262da0e75fc6a762085825fdf40b4d39207c8f975f8317`。未操作 MapTiler、未写生产业务数据、未 push。产物包含已有未提交基线，本次提交仅纳入默认 D 修改。
