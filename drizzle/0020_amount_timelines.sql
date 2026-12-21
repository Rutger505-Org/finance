-- Amount timelines: every existing item gets one entry with its current amount, valid from the beginning, so no
-- number changes. The default only lets SQLite add a NOT NULL column to filled tables; every row is set below.
ALTER TABLE `expense` ADD `amounts` text NOT NULL DEFAULT '[]';--> statement-breakpoint
ALTER TABLE `income` ADD `amounts` text NOT NULL DEFAULT '[]';--> statement-breakpoint
ALTER TABLE `pot` ADD `amounts` text NOT NULL DEFAULT '[]';--> statement-breakpoint
UPDATE `expense` SET `amounts` = json_array(json_object('from', NULL, 'amount', `amount`));--> statement-breakpoint
UPDATE `income` SET `amounts` = json_array(json_object('from', NULL, 'amount', `amount`));--> statement-breakpoint
UPDATE `pot` SET `amounts` = json_array(json_object('from', NULL, 'amount', `amount_per_term`));
