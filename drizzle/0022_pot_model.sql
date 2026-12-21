CREATE TABLE `pot_top_up` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`pot_id` integer NOT NULL,
	`date` text NOT NULL,
	`time` text,
	`amount` integer NOT NULL,
	`description` text NOT NULL,
	`note` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`pot_id`) REFERENCES `pot`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `pot_top_up_pot_idx` ON `pot_top_up` (`pot_id`);--> statement-breakpoint
CREATE INDEX `pot_top_up_date_idx` ON `pot_top_up` (`date`);--> statement-breakpoint
ALTER TABLE `booked_line` ADD `pot_top_up_id` integer REFERENCES pot_top_up(id);--> statement-breakpoint
CREATE INDEX `booked_line_pot_top_up_idx` ON `booked_line` (`pot_top_up_id`);--> statement-breakpoint
ALTER TABLE `pot` ADD `kind` text DEFAULT 'saving' NOT NULL;--> statement-breakpoint
ALTER TABLE `settings` ADD `pots_from` text;