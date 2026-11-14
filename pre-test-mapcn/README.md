# 地图探索原型

运行前启动项目的 [MapTiler Server](../infrastructure/maptiler/README.md)，确保本机 `127.0.0.1:3650` 可访问。

```sh
npm install
npm run dev
```

访问 `http://localhost:5173/`，局域网设备使用这台 Mac 的 IP 加端口 5173。Vite 监听 `0.0.0.0`，通过同源 `/map-tiles/` 代理本地 MapTiler 的 `china-2020` 数据集；手机无需访问自身的 localhost。

使用 OpenMapTiles 3.11 兼容的明暗样式，中文名称优先，并保留本地省界与省名图层。本地打包 MapLibre Worker。字体仍从原 CARTO 字体端点加载，在线搜索仍由 Photon 提供，当前不是整个应用完全离线。

```sh
npm run build
npm run preview
```

预览端口为 4173，也配置了相同瓦片代理。`npm run serve` 同样启动 Vite 预览。部署到其他静态服务器时，需要将 `/map-tiles/*` 反向代理到 `http://127.0.0.1:3650/api/tiles/china-2020/*`。

地图包位于 `../infrastructure/maptiler/data/`，已通过目录与扩展名规则排除 Git，不提交地图数据、SQLite 日志或管理配置。
