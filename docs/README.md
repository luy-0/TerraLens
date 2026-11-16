# TerraLens 项目文档

TerraLens（山河图寻）是主要面向中国场景的类 GeoGuess 挑战项目。

- [产品需求草案](./product-requirements.md)：阶段目标、已确认需求、模块边界和待定规则。
- [数据模型](./data-model.md)：核心实体、ER 关系、存储方案与管理权限。
- [技术方案](./technical-design.md)：工程选型、模块边界、赛次流程、评分、同步与部署。
- [HTTP / SSE 接口说明](./api.md)：真实端点、鉴权、状态边界、错误结构与生产静态资源。
- [架构决策记录](./adr)：PM 集成边界与后端实现决策。
- [验收清单](./acceptance.md)：MVP 30 项验收项与状态。
- [城市搜索离线清单](./data/city-search-places.md)：城市级检索数据口径、来源、坐标基准、覆盖证据与生成脚本。
- [项目协作说明](../AGENTS.md)：仓库结构、开发约定与验证方式。
- [根 README](../README.md)：安装、开发、构建、测试与生产启动。

## 当前状态

- 后端、contracts、数据库迁移、HTTP/SSE、图片处理、生产静态资源与地图代理已实现。
- 前端与后端共享 `@terralens/contracts` 与 `API_PATHS`；浏览器验收证据见 `docs/acceptance.md`。
- MapTiler Server 由 `infrastructure/maptiler` 独立管理，Node 只读取代理。
- 验收清单状态仍以实际执行证据为准，不由文档自动标记为通过。
