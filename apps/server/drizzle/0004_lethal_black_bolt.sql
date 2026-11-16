DROP INDEX `rooms_management_key_hash_unique`;--> statement-breakpoint
ALTER TABLE `rooms` ADD `management_key` text;--> statement-breakpoint
CREATE UNIQUE INDEX `rooms_management_key_unique` ON `rooms` (`management_key`);--> statement-breakpoint
CREATE UNIQUE INDEX `rooms_management_key_hash_unique` ON `rooms` (`management_key_hash`) WHERE "rooms"."management_key_hash" <> '';