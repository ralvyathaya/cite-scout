CREATE TABLE `project_markets` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`country` text NOT NULL,
	`language` text NOT NULL,
	`location_code` integer,
	`is_primary` integer DEFAULT false NOT NULL,
	`enabled` integer DEFAULT true NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `project_markets_project_market_unique` ON `project_markets` (`project_id`,`country`,`language`);--> statement-breakpoint
CREATE INDEX `project_markets_project_idx` ON `project_markets` (`project_id`);--> statement-breakpoint
ALTER TABLE `projects` ADD `site_profile_json` text;--> statement-breakpoint
ALTER TABLE `projects` ADD `onboarding_completed_at` integer;--> statement-breakpoint
ALTER TABLE `prompts` ADD `market_id` text REFERENCES project_markets(id) ON DELETE set null;--> statement-breakpoint
ALTER TABLE `prompts` ADD `source` text;--> statement-breakpoint
ALTER TABLE `prompts` ADD `intent` text;--> statement-breakpoint
-- Backfill: one primary market per existing project, copied from geo_settings.
-- Projects without geo_settings get US/en (2840). Country comes from the DataForSEO
-- location_code (launch markets in src/shared/markets.ts); unknown codes fall back to US.
INSERT INTO `project_markets` (`id`, `project_id`, `country`, `language`, `location_code`, `is_primary`, `enabled`, `created_at`, `updated_at`)
SELECT
	lower(hex(randomblob(16))),
	p.`id`,
	CASE g.`location_code`
		WHEN 2826 THEN 'GB' WHEN 2124 THEN 'CA' WHEN 2036 THEN 'AU' WHEN 2276 THEN 'DE'
		WHEN 2250 THEN 'FR' WHEN 2724 THEN 'ES' WHEN 2076 THEN 'BR' WHEN 2392 THEN 'JP'
		WHEN 2356 THEN 'IN' WHEN 2360 THEN 'ID' ELSE 'US'
	END,
	COALESCE(NULLIF(lower(substr(g.`language_code`, 1, 2)), ''), 'en'),
	COALESCE(g.`location_code`, 2840),
	1,
	1,
	CAST(strftime('%s', 'now') AS integer) * 1000,
	CAST(strftime('%s', 'now') AS integer) * 1000
FROM `projects` p
LEFT JOIN `geo_settings` g ON g.`project_id` = p.`id`;--> statement-breakpoint
UPDATE `prompts` SET
	`market_id` = (SELECT m.`id` FROM `project_markets` m WHERE m.`project_id` = `prompts`.`project_id` AND m.`is_primary` = 1),
	`source` = 'user'
WHERE `market_id` IS NULL;--> statement-breakpoint
UPDATE `projects` SET `onboarding_completed_at` = `created_at` WHERE `onboarding_completed_at` IS NULL;
