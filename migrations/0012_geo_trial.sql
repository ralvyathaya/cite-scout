CREATE TABLE `geo_trials` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text,
	`account_key` text NOT NULL,
	`domain_key` text NOT NULL,
	`starts_at` integer NOT NULL,
	`expires_at` integer NOT NULL,
	`stopped_at` integer,
	`baseline_run_id` text NOT NULL,
	`follow_up_run_id` text NOT NULL,
	`follow_up_unavailable` integer DEFAULT false NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `geo_trials_project_id_unique` ON `geo_trials` (`project_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `geo_trials_account_key_unique` ON `geo_trials` (`account_key`);--> statement-breakpoint
CREATE UNIQUE INDEX `geo_trials_domain_key_unique` ON `geo_trials` (`domain_key`);--> statement-breakpoint
CREATE UNIQUE INDEX `geo_trials_baseline_run_id_unique` ON `geo_trials` (`baseline_run_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `geo_trials_follow_up_run_id_unique` ON `geo_trials` (`follow_up_run_id`);--> statement-breakpoint
CREATE INDEX `geo_trial_starts_idx` ON `geo_trials` (`starts_at`);--> statement-breakpoint
ALTER TABLE `geo_provider_requests` ADD `trial_id` text REFERENCES geo_trials(id);