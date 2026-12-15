-- Dodo Payments is the only billing provider. Lemon Squeezy never had real customers, so its rows are dropped.
DELETE FROM `subscriptions` WHERE `billing_provider` <> 'dodo';--> statement-breakpoint
DROP INDEX `subscriptions_lemon_squeezy_subscription_id_unique`;--> statement-breakpoint
ALTER TABLE `subscriptions` RENAME COLUMN `lemon_squeezy_subscription_id` TO `dodo_subscription_id`;--> statement-breakpoint
ALTER TABLE `subscriptions` RENAME COLUMN `lemon_squeezy_customer_id` TO `dodo_customer_id`;--> statement-breakpoint
ALTER TABLE `subscriptions` RENAME COLUMN `lemon_squeezy_store_id` TO `dodo_brand_id`;--> statement-breakpoint
ALTER TABLE `subscriptions` RENAME COLUMN `lemon_squeezy_product_id` TO `dodo_product_id`;--> statement-breakpoint
ALTER TABLE `subscriptions` DROP COLUMN `lemon_squeezy_variant_id`;--> statement-breakpoint
ALTER TABLE `subscriptions` DROP COLUMN `lemon_squeezy_order_id`;--> statement-breakpoint
ALTER TABLE `subscriptions` DROP COLUMN `billing_provider`;--> statement-breakpoint
CREATE UNIQUE INDEX `subscriptions_dodo_subscription_id_unique` ON `subscriptions` (`dodo_subscription_id`);--> statement-breakpoint
CREATE TABLE `__new_billing_webhook_receipts` (
	`fingerprint` text PRIMARY KEY NOT NULL,
	`provider` text DEFAULT 'dodo' NOT NULL,
	`event_name` text NOT NULL,
	`resource_type` text NOT NULL,
	`resource_id` text,
	`received_at` integer NOT NULL,
	`processed_at` integer
);--> statement-breakpoint
INSERT INTO `__new_billing_webhook_receipts` SELECT `fingerprint`, `provider`, `event_name`, `resource_type`, `resource_id`, `received_at`, `processed_at` FROM `billing_webhook_receipts` WHERE `provider` = 'dodo';--> statement-breakpoint
DROP TABLE `billing_webhook_receipts`;--> statement-breakpoint
ALTER TABLE `__new_billing_webhook_receipts` RENAME TO `billing_webhook_receipts`;
