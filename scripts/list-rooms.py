#!/usr/bin/env python3
"""只读列出房间。运行：python3 scripts/list-rooms.py [数据库路径]。"""

import argparse
import json
import os
import sqlite3
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path


def cell(value):
    return str(value).replace("|", "\\|").replace("\r", " ").replace("\n", " ")


def main():
    default_db = Path(__file__).resolve().parents[1] / "data/terralens.sqlite"
    parser = argparse.ArgumentParser(
        description="只读列出全部房间（含恢复 Key）；创建时间使用北京时间 UTC+08:00。",
        epilog="路径优先级：命令行参数 > DATABASE_PATH 环境变量 > 仓库 data/terralens.sqlite；不自动加载 .env。",
    )
    parser.add_argument("database", nargs="?", default=os.environ.get("DATABASE_PATH") or str(default_db))
    args = parser.parse_args()
    db_path = Path(args.database).expanduser().resolve()

    try:
        connection = sqlite3.connect(db_path.as_uri() + "?mode=ro", uri=True)
        try:
            connection.row_factory = sqlite3.Row
            connection.execute("PRAGMA query_only = ON")
            columns = {row["name"] for row in connection.execute("PRAGMA table_info(rooms)")}
            name = "display_name" if "display_name" in columns else "NULL AS display_name"
            key = "management_key" if "management_key" in columns else "NULL AS management_key"
            rows = connection.execute(
                f"SELECT join_code, {name}, {key}, created_at, question_ids_json "
                "FROM rooms ORDER BY created_at, join_code"
            ).fetchall()
        finally:
            connection.close()

        output = [
            f"数据库：{db_path}",
            f"共 {len(rows)} 个房间；创建时间为北京时间（UTC+08:00）。",
        ]
        if "display_name" not in columns:
            output.append("当前数据库无房间名称字段，名称显示为“无记录”。")
        output.extend([
            "",
            "| 房间号 | 房间名称 | 创建时间 | 已选题数 | 恢复 Key |",
            "|---|---|---|---:|---|",
        ])
        for row in rows:
            created = datetime.fromtimestamp(
                row["created_at"] / 1000, timezone(timedelta(hours=8))
            ).strftime("%Y-%m-%d %H:%M:%S")
            display_name = (row["display_name"] or "未命名") if "display_name" in columns else "无记录"
            values = [
                row["join_code"], display_name, created,
                len(json.loads(row["question_ids_json"])),
                row["management_key"] or "未保存原值（旧房间仅存哈希，无法还原）",
            ]
            output.append("| " + " | ".join(cell(value) for value in values) + " |")
        print("\n".join(output))
        return 0
    except (sqlite3.Error, OSError, ValueError, TypeError, OverflowError) as error:
        print(f"查询失败：{error}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
