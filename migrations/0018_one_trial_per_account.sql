ALTER TABLE `geo_trials` ADD `user_id` text REFERENCES users(id) ON DELETE SET NULL;
--> statement-breakpoint
UPDATE geo_trials SET user_id = (SELECT user_id FROM projects WHERE id = geo_trials.project_id)
WHERE project_id IS NOT NULL;
--> statement-breakpoint
CREATE UNIQUE INDEX `geo_trials_user_id_unique` ON `geo_trials` (`user_id`);
--> statement-breakpoint
-- The operator enrolls pilots directly in D1. Check the other path inside the same write.
CREATE TRIGGER pilot_requires_unused_trial BEFORE INSERT ON pilot_enrollments
WHEN EXISTS (SELECT 1 FROM geo_trials WHERE user_id = NEW.user_id)
BEGIN SELECT RAISE(IGNORE); END;
