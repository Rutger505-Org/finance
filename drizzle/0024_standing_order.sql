CREATE TABLE `standing_order` (
	`transfer` text PRIMARY KEY NOT NULL,
	`amount` integer NOT NULL,
	`date` text NOT NULL,
	`updated_at` integer NOT NULL
);
