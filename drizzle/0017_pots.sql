CREATE TABLE `buffer_withdrawal` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`date` text NOT NULL,
	`time` text,
	`amount` integer NOT NULL,
	`description` text NOT NULL,
	`note` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `buffer_withdrawal_date_idx` ON `buffer_withdrawal` (`date`);--> statement-breakpoint
CREATE TABLE `pot` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`amount_per_term` integer NOT NULL,
	`from_date` text NOT NULL,
	`until_date` text,
	`active` integer DEFAULT true NOT NULL,
	`scenario_ids` text,
	`note` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
ALTER TABLE `booked_line` ADD `buffer_withdrawal_id` integer REFERENCES buffer_withdrawal(id);--> statement-breakpoint
CREATE INDEX `booked_line_buffer_withdrawal_idx` ON `booked_line` (`buffer_withdrawal_id`);--> statement-breakpoint
ALTER TABLE `settings` ADD `buffer_iban` text;--> statement-breakpoint
ALTER TABLE `spending` ADD `pot_id` integer REFERENCES pot(id);--> statement-breakpoint
CREATE INDEX `spending_pot_idx` ON `spending` (`pot_id`);