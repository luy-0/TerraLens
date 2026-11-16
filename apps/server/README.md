# @terralens/server

TerraLens MVP 后端：单实例 Node.js + Fastify 5 + SQLite（better-sqlite3 + Drizzle） + SSE + sharp/exifr 图片处理。生产模式同时提供前端构建产物、`/maps/` 静态资源与严格 `/map-tiles` MapTiler 代理。

## 快速命令（仓库根目录）

```sh
pnpm install
pnpm dev                 # contracts 构建 + server/web 并行 dev
pnpm build               # contracts + web + server
pnpm start               # 运行 server/dist（需先 build）
pnpm typecheck
pnpm test:server         # 后端完整 Vitest suite（含独立状态/图片权限审计）
pnpm test                # 后端 + 前端测试
```

仅后端：

```sh
cd apps/server
pnpm dev                 # tsx watch，自动先构建 contracts
pnpm build
pnpm start
pnpm typecheck
pnpm exec vitest run
pnpm exec vitest run test/pm-state-audit.test.ts
pnpm exec vitest run test/pm-image-access.test.ts
```

数据库迁移：

```sh
cd apps/server
pnpm db:generate         # 修改 schema 后生成 SQL 迁移
pnpm db:check
```

启动时自动执行 `apps/server/drizzle` 中的迁移；不需要手动 migrate。

## 配置

复制仓库根 `.env.example` 为 `.env`，后端启动时会自动读取仓库根 `.env`。也可直接使用环境变量。

| 变量 | 默认 | 说明 |
| --- | --- | --- |
| `HOST` | `0.0.0.0` | 局域网必须保持 0.0.0.0 |
| `PORT` | `3000` | HTTP 端口 |
| `DATABASE_PATH` | `<repo>/data/terralens.sqlite` | SQLite 文件 |
| `STORAGE_DIR` | `<repo>/data/uploads` | 展示图持久化目录 |
| `WEB_DIST_DIR` | `<repo>/apps/web/dist` | 前端构建产物；不存在则只提供 API |
| `MAPS_DIR` | `<repo>/apps/web/public/maps` | `/maps/` 静态样式与 GeoJSON |
| `MAPTILER_ORIGIN` | `http://127.0.0.1:3650` | 服务端 MapTiler 上游；手机不直接访问 |
| `COOKIE_SECURE` | `false` | 局域网 HTTP 保持 false；HTTPS 终止后设 true |
| `PLAYER/ADMIN` 有效期 | 30 / 7 天 | 固定在代码常量 |
| `MAX_IMAGE_PIXELS` | `40000000` | 图片解码像素上限；文件大小固定 15 MiB |
| `DEADLINE_TIMER_ENABLED` | `true` | 服务端超时兜底扫描 |
| `DEADLINE_TICK_MS` | `1000` | 扫描间隔 |
| `LOG_LEVEL` | `info` | Fastify/Pino 日志级别 |

相对路径按进程工作目录解析；默认值基于仓库根目录，避免从不同子目录启动时把数据写散。

## 数据与权限

- 玩家身份：`tl_player` HttpOnly Cookie，30 天；无账号 / 密码 / Guest。
- 管理会话：`tl_admin` HttpOnly Cookie，7 天；管理 Key 仅存 SHA-256 摘要；只在创建 / 复制房间时返回一次；MVP 无轮换。
- 管理权限按房间生效：同一浏览器可在其他房间作为玩家；同房间管理 Cookie 不能 join / submit，管理登录会把同一浏览器玩家从当前未结束赛次移除。
- 题目 `description` 公开给玩家；`notes` 仅管理端可见。
- 玩家视图 `me.submission` 只返回本人当前题最后成功提交；结果阶段才公开其他人坐标。
- 图片 `/api/images/:id` 不是公开目录：管理端按房间 / 引用授权；玩家按已加入赛次的当前 / 已结算 / 已结束进度授权。
- 不建立 Guest、Round、题目内容快照；历史使用题目当前内容，已结算分数固化。

## 运行语义

- 一房间同时最多一个未结束赛次；可多赛次，历史独立。
- 等待阶段可改设置 / 题序并同步；`answering` / `question_result` 锁定房间设置、题序和所用题目。
- 服务端截止时间权威；超时或手动结束共用一次结算，`phaseVersion` + `Idempotency-Key` 防止重复推进。
- 本题结果不自动推进；重启后只结算当前题并停留结果。
- SSE 只广播安全摘要；完整视图通过 HTTP 拉取。
- 评分 `round(100 × e^(-10 × d_m / 5_650_000))`（`d_m` 为米），0–100 整数；未作答 0 分；同分并列；房主不排名。

## 生产

```sh
pnpm install
pnpm build
NODE_ENV=production HOST=0.0.0.0 PORT=3000 \
  MAPTILER_ORIGIN=http://127.0.0.1:3650 COOKIE_SECURE=false \
  pnpm start
```

- 单 Node 提供 SPA、`/api`、`/maps/`、`/map-tiles`、图片与 SSE。
- SPA 深链 fallback 到 `index.html`；`/api`、`/map-tiles`、`/maps`、`/admin` 不会被 fallback 吞掉。
- `/admin` 明确 404，不暴露 MapTiler 管理端。
- `/map-tiles/:z/:x/:y` 仅代理 `china-2020` XYZ 瓦片；不代理 `tiles.json`、许可证或管理端点。
- SSE 设置 `Cache-Control: no-cache, no-transform` 与 `X-Accel-Buffering: no`；前置反代需关闭缓冲。
- MapTiler 容器由 `infrastructure/maptiler` 独立管理，本服务只读取；不启动 / 重启 / 部署外部服务。
- 局域网手机使用主机 IP 访问同一 Node；不要访问手机自身 `localhost`。

## 文档

- 完整接口：[docs/api.md](../../docs/api.md)
- 工程决策：[docs/adr](../../docs/adr)
- 根说明：[README.md](../../README.md)
- 验证清单：[docs/acceptance.md](../../docs/acceptance.md)
