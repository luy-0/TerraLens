# 本机 MapTiler Server

已于 2026-11-14 在当前 Mac 上部署并验证。使用 MapTiler OpenStreetMap 2020-02-10 数据（OpenMapTiles 3.11），选择中国 34 个省级区域，包括香港、澳门、台湾，提供 0–14 级矢量瓦片。

正式区域包：`data/china-2020.mbtiles`，共 2,114,794 张瓦片，2,141,732,864 bytes（约 2 GiB）。数据来源、各级数量、区域边界与 SHA-256 见 [data-provenance.json](data-provenance.json)。

## 访问地址

- 本机：http://localhost:3650/
- 管理：http://localhost:3650/admin/
- TileJSON：http://localhost:3650/api/tiles/china-2020/tiles.json
- XYZ 矢量瓦片：`http://localhost:3650/api/tiles/china-2020/{z}/{x}/{y}`
- 当前局域网：http://<LAN_IP>:3650/ ，局域网客户端用该 IP 替换上面的 localhost。DHCP 地址变化后需相应更新。

管理员密码由 Server 自动生成，可在本机运行 `/opt/homebrew/bin/docker logs terralens-maptiler` 查看。配置和密码散列保存在 `data/config.json`，不要删除该文件。

接入 MapLibre 时需使用兼容 OpenMapTiles 3.11 的地图样式；本服务提供的是矢量瓦片数据。pre-test 原型已接入该服务，采用 OpenMapTiles 明暗样式和同源 `/map-tiles/` 代理，启动方式见 [原型说明](../../pre-test-mapcn/README.md)。原 CARTO/Protomaps 样式的图层结构不同，不能仅替换瓦片 URL。

## 启动与停止

Docker 由 Colima 提供，使用原生 ARM64，分配 4 CPU、8 GiB 内存、80 GiB 虚拟磁盘。官方镜像固定为 Compose 中的 digest。

从项目根目录运行：

```sh
/opt/homebrew/bin/colima start
/opt/homebrew/bin/docker-compose -f infrastructure/maptiler/compose.yaml up -d
/opt/homebrew/bin/docker-compose -f infrastructure/maptiler/compose.yaml ps
```

停止服务（保留区域包与配置）：

```sh
/opt/homebrew/bin/docker-compose -f infrastructure/maptiler/compose.yaml down
```

容器设置 `restart: unless-stopped`；Mac 重启后需要先启动 Colima。`data/` 为持久化挂载，地图数据、凭据、下载缓存均已忽略 Git。

如需激活许可证，在此目录 `.env` 中设置 `MAPTILER_SERVER_LICENSE=...` 后重新执行 `up -d`。免费运行时不要设置该变量为空字符串，否则 Server 会拒绝启动。免费 Server 的数据来源限制见 [官方技术说明](https://docs.maptiler.com/guides/self-hosting/map-server/maptiler-server-technical-specification/)。

## 已完成的验证

- 容器运行正常，重启策略与持久化挂载正确。
- SQLite 完整性、0–14 全部缩放级别和提取汇总一致性通过。
- 本机及当前局域网地址分别通过 66 项真实瓦片检查：北京、上海、乌鲁木齐、拉萨、海口、香港、澳门、台北的 4/8/12/14 级，加上 34 个省级区域中心城市的第 14 级。
- 验证 HTTP 返回与本地数据一致，并解码确认包含实际地图要素。
- 全量检查 2,114,794 张瓦片，均与目标区域相交；正式服务仅发布 `china-2020`，临时预览已移除。

可重复运行：

```sh
python3 infrastructure/maptiler/scripts/verify-server.py infrastructure/maptiler/data/china-2020.mbtiles
python3 infrastructure/maptiler/scripts/verify-server.py infrastructure/maptiler/data/china-2020.mbtiles --base-url http://<LAN_IP>:3650 --report infrastructure/maptiler/work/verification-lan.json
infrastructure/maptiler/work/venv/bin/python infrastructure/maptiler/scripts/verify-footprint.py infrastructure/maptiler/data/china-2020.mbtiles
```

验证报告及提取、发布日志保留在 `work/`。`<LOCAL_TEMP_PATH>` 是兼容此次运行路径的符号链接，服务本身不依赖它。

## 数据来源与重建

[OpenCTI 官方部署说明](https://github.com/OpenCTI-Platform/docs/blob/master/docs/deployment/map.md)提供公开的 MapTiler 2020 数据镜像。此次通过 HTTP Range 仅读取所需索引页与中国区域瓦片的数据页，没有保留完整全球文件；下载缓存已在完成验证后清理。

筛选边界为项目已有的 `pre-test-mapcn/public/maps/china-provinces.geojson`，来源于 [阿里云 DataV 中国省级边界](https://geo.datav.aliyun.com/areas_v3/bound/100000_full.json)。使用其中 34 个省级区域，额外的 `100000_JD` 示意线不参与面积筛选。按整张瓦片与区域相交筛选，保留原始 PBF 与 MapTiler、OpenStreetMap 署名；边界及低缩放瓦片可能包含周边地区内容。

如需重新提取，从项目根目录运行（会重新读取远程数据，需要较长时间）：

```sh
mkdir -p infrastructure/maptiler/work
python3 -m venv infrastructure/maptiler/work/venv
infrastructure/maptiler/work/venv/bin/pip install -r infrastructure/maptiler/scripts/requirements.txt
infrastructure/maptiler/work/venv/bin/python infrastructure/maptiler/scripts/extract-china.py https://filigran-marketplace-assets.s3.eu-west-3.amazonaws.com/maptiler-osm-2020-02-10-v3.11-planet.mbtiles infrastructure/maptiler/work/china-2020.mbtiles --remote-size 75031430656 --cache infrastructure/maptiler/work/region-cache --workers 32
```

中断后用相同参数追加 `--resume`，将复用已有瓦片及缓存。脚本校验源版本、时间及区域范围，采用 WAL 写入、事务重试和 HTTP Range 响应校验。完成后输出各级汇总。`publish-when-ready.py` 可监控提取进程，成功后以 SQLite 备份方式原子发布，并验证服务；不会覆盖已有正式包。

Docker 安装参考：[MapTiler 官方说明](https://docs.maptiler.com/guides/on-prem/server/installation/docker/)。
