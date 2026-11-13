---
name: mapcn
description: 在 TerraLens 项目中安装或使用 mapcn 地图组件时使用。
---

项目需要地图组件时，在包含 `package.json` 和 shadcn 配置的前端目录执行：

```sh
npx shadcn@latest add @mapcn/map
```

先检查现有组件，避免重复安装或覆盖已有定制。若尚未初始化前端项目或缺少 Node.js / npx，说明缺少的前置条件，不自动创建应用。仅在任务需要安装时执行命令。
