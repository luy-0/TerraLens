# ADR 2026-11-14：后端工程基础、依赖与契约

- **状态：已接受并实现。**
- **日期：2026-11-14。**
- **范围：`apps/server`、`packages/contracts`、根工作区、依赖版本、数据库迁移、启动/测试脚本。**

## 背景

MVP 需要 TypeScript、React、Node.js 单体仓库，SQLite 结构化数据，图片持久化目录，HTTP + SSE，且前后端并行开发。此前只有设计文档与地图原型，没有正式应用。

## 决策

1. 采用 pnpm workspace：`apps/server`、`apps/web`、`packages/contracts`；根 `tsconfig.base.json` 统一 NodeNext、strict、`noUncheckedIndexedAccess`、`verbatimModuleSyntax`。
2. 后端固定 Node.js >= 22.12、Fastify 5.12.8、`@fastify/cookie` 11.1.5、`@fastify/static` 10.1.11、better-sqlite3 13.1.1、Drizzle ORM 0.45.4、drizzle-kit 0.31.11、sharp 0.35.5、exifr 7.1.3、TypeScript 5.9.3、Vitest 4.1.12；精确版本写入 `package.json`，由 `pnpm-lock.yaml` 锁定。
3. contracts 使用 TypeBox 0.34 定义 runtime schema，同时导出 `Static` 类型与生成 JSON Schema；`contractSchemas` 注册表驱动 `pnpm schemas`。新增 `API_PATHS` 作为确定性路径清单，禁止前端猜 endpoint。
4. SQLite 使用 WAL、foreign_keys、busy_timeout；Drizzle SQL 迁移提交在 `apps/server/drizzle`，启动时自动执行。SQLite 保存结构化数据，展示图保存在 `STORAGE_DIR`。
5. 单实例 Fastify 进程内完成 API、权限、业务、SSE；不引入微服务、Redis、消息队列、Guest、Round 或题目内容快照。
6. 根脚本统一：`pnpm dev`、`pnpm build`、`pnpm typecheck`、`pnpm test`、`pnpm test:server`、`pnpm start`；后端另有 `dev:server`、`build:server`。服务端启动时读取仓库根 `.env`（若存在）。
7. 默认运行数据在仓库根 `data/`；配置默认基于仓库根而不是进程 cwd，避免从不同目录启动写散数据。`.env.example` 不含凭据。

## 后果

- 前后端共享同一契约来源，字段漂移由 `pnpm typecheck` 暴露。
- 数据库行类型不进入 contracts / 路由响应；所有 DTO 在 services 显式映射。
- 根工作区与根 lock 是唯一依赖配置；子目录不保留独立 `pnpm-workspace.yaml` / lock。前后端共享 contracts，网络边界改动先更新契约与接口说明。
- 生产启动需要先 `pnpm build`，Node 才能提供 `apps/web/dist` 与 contracts 构建产物。

## 验证

- `pnpm --filter @terralens/contracts build`
- `pnpm --filter @terralens/server typecheck`
- `pnpm test:server`
- `pnpm schemas`
