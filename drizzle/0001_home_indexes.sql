CREATE INDEX `club_poll_votes_user_idx` ON `club_poll_votes` (`user_id`);--> statement-breakpoint
CREATE INDEX `contracts_user_idx` ON `contracts` (`user_id`);--> statement-breakpoint
CREATE INDEX `ledger_weekly_event_idx` ON `ledger_entries` (`weekly_event_id`);--> statement-breakpoint
CREATE INDEX `ledger_season_idx` ON `ledger_entries` (`season_id`);--> statement-breakpoint
CREATE INDEX `rsvps_user_idx` ON `rsvps` (`user_id`);--> statement-breakpoint
CREATE INDEX `season_signups_user_idx` ON `season_signups` (`user_id`);--> statement-breakpoint
CREATE INDEX `votes_user_idx` ON `votes` (`user_id`);