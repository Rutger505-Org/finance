CREATE TABLE `cash_movement` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`date` text NOT NULL,
	`time` text,
	`amount` integer NOT NULL,
	`kind` text NOT NULL,
	`description` text NOT NULL,
	`note` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `cash_movement_date_idx` ON `cash_movement` (`date`);--> statement-breakpoint
ALTER TABLE `booked_line` ADD `cash_movement_id` integer REFERENCES cash_movement(id);--> statement-breakpoint
CREATE INDEX `booked_line_cash_movement_idx` ON `booked_line` (`cash_movement_id`);--> statement-breakpoint
ALTER TABLE `spending` ADD `cash` integer DEFAULT false NOT NULL;