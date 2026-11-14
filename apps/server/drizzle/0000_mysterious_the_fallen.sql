CREATE TABLE `admin_sessions` (
	`token_hash` text PRIMARY KEY NOT NULL,
	`room_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`expires_at` integer NOT NULL,
	FOREIGN KEY (`room_id`) REFERENCES `rooms`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `admin_sessions_room_idx` ON `admin_sessions` (`room_id`);--> statement-breakpoint
CREATE INDEX `admin_sessions_expiry_idx` ON `admin_sessions` (`expires_at`);--> statement-breakpoint
CREATE TABLE `game_sessions` (
	`id` text PRIMARY KEY NOT NULL,
	`room_id` text NOT NULL,
	`sequence` integer NOT NULL,
	`phase` text NOT NULL,
	`question_ids_json` text NOT NULL,
	`settings_json` text NOT NULL,
	`scoring_version` text NOT NULL,
	`player_ids_json` text NOT NULL,
	`current_index` integer NOT NULL,
	`last_settled_index` integer NOT NULL,
	`phase_version` integer NOT NULL,
	`question_started_at` integer,
	`deadline_at` integer,
	`started_at` integer,
	`ended_at` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`room_id`) REFERENCES `rooms`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "game_sessions_phase_check" CHECK("game_sessions"."phase" in ('waiting', 'answering', 'question_result', 'finished')),
	CONSTRAINT "game_sessions_phase_version_check" CHECK("game_sessions"."phase_version" >= 0),
	CONSTRAINT "game_sessions_index_check" CHECK("game_sessions"."current_index" >= -1 and "game_sessions"."last_settled_index" >= -1),
	CONSTRAINT "game_sessions_scoring_version_check" CHECK("game_sessions"."scoring_version" = 'distance-v1')
);
--> statement-breakpoint
CREATE INDEX `game_sessions_room_idx` ON `game_sessions` (`room_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `game_sessions_room_sequence_unique` ON `game_sessions` (`room_id`,`sequence`);--> statement-breakpoint
CREATE UNIQUE INDEX `game_sessions_one_unfinished_per_room` ON `game_sessions` (`room_id`) WHERE "game_sessions"."phase" <> 'finished';--> statement-breakpoint
CREATE TABLE `idempotency_keys` (
	`key` text PRIMARY KEY NOT NULL,
	`session_id` text NOT NULL,
	`action` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`session_id`) REFERENCES `game_sessions`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idempotency_keys_session_idx` ON `idempotency_keys` (`session_id`);--> statement-breakpoint
CREATE TABLE `image_assets` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_room_id` text,
	`file_path` text NOT NULL,
	`media_type` text NOT NULL,
	`byte_size` integer NOT NULL,
	`width` integer NOT NULL,
	`height` integer NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`owner_room_id`) REFERENCES `rooms`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT "image_assets_size_check" CHECK("image_assets"."byte_size" > 0),
	CONSTRAINT "image_assets_dimensions_check" CHECK("image_assets"."width" > 0 and "image_assets"."height" > 0)
);
--> statement-breakpoint
CREATE INDEX `image_assets_owner_room_idx` ON `image_assets` (`owner_room_id`);--> statement-breakpoint
CREATE TABLE `player_sessions` (
	`token_hash` text PRIMARY KEY NOT NULL,
	`player_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`expires_at` integer NOT NULL,
	FOREIGN KEY (`player_id`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `player_sessions_player_idx` ON `player_sessions` (`player_id`);--> statement-breakpoint
CREATE INDEX `player_sessions_expiry_idx` ON `player_sessions` (`expires_at`);--> statement-breakpoint
CREATE TABLE `players` (
	`id` text PRIMARY KEY NOT NULL,
	`nickname` text NOT NULL,
	`created_at` integer NOT NULL,
	CONSTRAINT "players_nickname_length_check" CHECK(length("players"."nickname") between 1 and 20)
);
--> statement-breakpoint
CREATE TABLE `questions` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_room_id` text NOT NULL,
	`image_id` text,
	`status` text NOT NULL,
	`location_name` text,
	`answer_lat` real,
	`answer_lng` real,
	`notes` text NOT NULL,
	`tags_json` text NOT NULL,
	`created_by_player_id` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`owner_room_id`) REFERENCES `rooms`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`image_id`) REFERENCES `image_assets`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`created_by_player_id`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT "questions_status_check" CHECK("questions"."status" in ('empty', 'draft', 'ready')),
	CONSTRAINT "questions_answer_pair_check" CHECK(("questions"."answer_lat" is null) = ("questions"."answer_lng" is null)),
	CONSTRAINT "questions_answer_range_check" CHECK(("questions"."answer_lat" is null or ("questions"."answer_lat" between -90 and 90)) and ("questions"."answer_lng" is null or ("questions"."answer_lng" between -180 and 180)))
);
--> statement-breakpoint
CREATE INDEX `questions_owner_room_idx` ON `questions` (`owner_room_id`);--> statement-breakpoint
CREATE INDEX `questions_image_idx` ON `questions` (`image_id`);--> statement-breakpoint
CREATE TABLE `rooms` (
	`id` text PRIMARY KEY NOT NULL,
	`join_code` text NOT NULL,
	`management_key_hash` text NOT NULL,
	`settings_json` text NOT NULL,
	`question_ids_json` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	CONSTRAINT "rooms_join_code_check" CHECK(length("rooms"."join_code") = 6)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `rooms_join_code_unique` ON `rooms` (`join_code`);--> statement-breakpoint
CREATE TABLE `submissions` (
	`game_session_id` text NOT NULL,
	`question_id` text NOT NULL,
	`player_id` text NOT NULL,
	`lat` real NOT NULL,
	`lng` real NOT NULL,
	`distance_km` real NOT NULL,
	`score` integer NOT NULL,
	`revision` integer NOT NULL,
	`submitted_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	PRIMARY KEY(`game_session_id`, `question_id`, `player_id`),
	FOREIGN KEY (`game_session_id`) REFERENCES `game_sessions`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`question_id`) REFERENCES `questions`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`player_id`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "submissions_coordinates_check" CHECK("submissions"."lat" between -90 and 90 and "submissions"."lng" between -180 and 180),
	CONSTRAINT "submissions_distance_score_check" CHECK("submissions"."distance_km" >= 0 and "submissions"."score" between 0 and 100),
	CONSTRAINT "submissions_revision_check" CHECK("submissions"."revision" >= 1)
);
--> statement-breakpoint
CREATE INDEX `submissions_session_idx` ON `submissions` (`game_session_id`);--> statement-breakpoint
CREATE INDEX `submissions_player_idx` ON `submissions` (`player_id`);