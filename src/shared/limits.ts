// The limits of the spec in one place, so a form, a tool schema and a service refuse the same input.
export const limits = {
  email: { min: 3, max: 254 },
  password: { min: 8, max: 128 },
  projectName: { max: 60 },
  taskTitle: { max: 200 },
  taskNotes: { max: 2000 },
  labelName: { max: 30 },
  labelsPerTask: 5,
  searchText: 100,
  /** Projects a person can add; the Inbox is not counted. */
  projectsPerUser: 50,
  labelsPerUser: 100,
  tasksPerUser: 10_000,
} as const
