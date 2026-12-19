CREATE TABLE `subtasks` (
	`id` text PRIMARY KEY NOT NULL,
	`task_id` text NOT NULL,
	`title` text NOT NULL,
	`done` integer DEFAULT false NOT NULL,
	`position` integer NOT NULL,
	FOREIGN KEY (`task_id`) REFERENCES `tasks`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "subtasks_position_check" CHECK("position" > 0),
	CONSTRAINT "subtasks_title_check" CHECK(length(trim("title")) between 1 and 200)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `subtasks_task_position_idx` ON `subtasks` (`task_id`,`position`);--> statement-breakpoint
ALTER TABLE `tasks` ADD `recurrence` text;--> statement-breakpoint
ALTER TABLE `tasks` ADD `recurrence_advanced` integer DEFAULT false NOT NULL;