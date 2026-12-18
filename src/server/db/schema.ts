import { randomUUID } from 'node:crypto'
import { sql } from 'drizzle-orm'
import {
  check,
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core'
import { priorities, taskStatuses } from '../../shared/tasks.ts'

const id = () =>
  text('id')
    .primaryKey()
    .$defaultFn(() => randomUUID())

const now = () => new Date().toISOString()

export const users = sqliteTable('users', {
  id: id(),
  /** Lower case; the unique index makes a second account with the same address impossible. */
  email: text('email').notNull().unique(),
  passwordHash: text('password_hash').notNull(),
  createdAt: text('created_at').notNull().$defaultFn(now),
})

export const sessions = sqliteTable(
  'sessions',
  {
    /** SHA-256 of the token in the cookie; the token itself is never stored. */
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    createdAt: text('created_at').notNull().$defaultFn(now),
    expiresAt: text('expires_at').notNull(),
    renewedAt: text('renewed_at').notNull().$defaultFn(now),
  },
  (table) => [index('sessions_user_id_idx').on(table.userId)],
)

export const projects = sqliteTable(
  'projects',
  {
    id: id(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    isInbox: integer('is_inbox', { mode: 'boolean' }).notNull().default(false),
    createdAt: text('created_at').notNull().$defaultFn(now),
  },
  (table) => [
    uniqueIndex('projects_user_name_idx').on(table.userId, sql`lower(${table.name})`),
    // Exactly one Inbox per person: a second one cannot be written.
    uniqueIndex('projects_one_inbox_idx')
      .on(table.userId)
      .where(sql`${table.isInbox} = 1`),
  ],
)

export const tasks = sqliteTable(
  'tasks',
  {
    id: id(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id),
    title: text('title').notNull(),
    notes: text('notes'),
    /** A calendar day, `YYYY-MM-DD`. */
    dueDate: text('due_date'),
    priority: text('priority', { enum: priorities }).notNull().default('medium'),
    status: text('status', { enum: taskStatuses }).notNull().default('open'),
    /** Set only while the task is done. */
    completedAt: text('completed_at'),
    createdAt: text('created_at').notNull().$defaultFn(now),
    updatedAt: text('updated_at').notNull().$defaultFn(now),
    recurrence: text('recurrence'),
    recurrenceAdvanced: integer('recurrence_advanced', { mode: 'boolean' })
      .notNull()
      .default(false),
  },
  (table) => [
    index('tasks_user_status_due_idx').on(table.userId, table.status, table.dueDate),
    index('tasks_user_project_idx').on(table.userId, table.projectId),
    check('tasks_status_check', sql`${table.status} in ('open', 'done')`),
    check('tasks_priority_check', sql`${table.priority} in ('low', 'medium', 'high', 'urgent')`),
    check(
      'tasks_completed_at_check',
      sql`(${table.status} = 'done') = (${table.completedAt} is not null)`,
    ),
  ],
)

export const subtasks = sqliteTable(
  'subtasks',
  {
    id: id(),
    taskId: text('task_id')
      .notNull()
      .references(() => tasks.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    done: integer('done', { mode: 'boolean' }).notNull().default(false),
    position: integer('position').notNull(),
  },
  (table) => [
    uniqueIndex('subtasks_task_position_idx').on(table.taskId, table.position),
    check('subtasks_position_check', sql.raw('"position" > 0')),
    check('subtasks_title_check', sql.raw('length(trim("title")) between 1 and 200')),
  ],
)

export const labels = sqliteTable(
  'labels',
  {
    id: id(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    createdAt: text('created_at').notNull().$defaultFn(now),
  },
  (table) => [uniqueIndex('labels_user_name_idx').on(table.userId, sql`lower(${table.name})`)],
)

/** Both rows belong to the same person; the services check it, the database cannot. */
export const taskLabels = sqliteTable(
  'task_labels',
  {
    taskId: text('task_id')
      .notNull()
      .references(() => tasks.id, { onDelete: 'cascade' }),
    labelId: text('label_id')
      .notNull()
      .references(() => labels.id, { onDelete: 'cascade' }),
  },
  (table) => [
    primaryKey({ columns: [table.taskId, table.labelId] }),
    index('task_labels_label_idx').on(table.labelId),
  ],
)
