CREATE TABLE `email_preferences` (
	`user_id` text PRIMARY KEY NOT NULL,
	`weekly_digest` integer DEFAULT true NOT NULL,
	`competitor_alerts` integer DEFAULT true NOT NULL,
	`unsubscribe_token` text NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `email_preferences_unsubscribe_token_unique` ON `email_preferences` (`unsubscribe_token`);