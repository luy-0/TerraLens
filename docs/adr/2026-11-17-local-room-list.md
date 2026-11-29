# 本地房间清单查询脚本

使用 Python 3 标准库脚本 `scripts/list-rooms.py`，以 SQLite `mode=ro` 和 `query_only` 查询全部房间，不执行迁移或修改业务数据，不引入依赖。

在仓库根目录运行 `python3 scripts/list-rooms.py`，默认查询 `data/terralens.sqlite`；可传入数据库路径，或设置 `DATABASE_PATH` 环境变量。相对路径按命令执行目录解析，不自动加载 `.env`。

输出 Markdown 表格，包括房间号、房间名称、北京时间（UTC+08:00）的创建时间、已选题数和恢复 Key。兼容缺少 `display_name` / `management_key` 的旧库；缺少名称字段显示“无记录”，名称为空显示“未命名”，缺少 Key 原值明确标记无法还原，不以哈希冒充 Key。输出包含管理凭据，不将实际查询结果提交到仓库。
