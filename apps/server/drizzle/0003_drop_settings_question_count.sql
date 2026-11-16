-- 题数由有序选题列表派生，不再保存在房间 / 赛次 settings 中。
-- 清理旧数据里的 questionCount 字段；赛次题列表（question_ids_json）
-- 与已结算成绩不受影响。
UPDATE `rooms`
SET `settings_json` = json_remove(`settings_json`, '$.questionCount')
WHERE json_valid(`settings_json`)
  AND json_extract(`settings_json`, '$.questionCount') IS NOT NULL;
--> statement-breakpoint
UPDATE `game_sessions`
SET `settings_json` = json_remove(`settings_json`, '$.questionCount')
WHERE json_valid(`settings_json`)
  AND json_extract(`settings_json`, '$.questionCount') IS NOT NULL;
