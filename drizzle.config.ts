import { defineConfig } from 'drizzle-kit'

// The schema file arrives with the database layer; the generated SQL in drizzle is committed.
export default defineConfig({
  dialect: 'sqlite',
  schema: './src/server/db/schema.ts',
  out: './drizzle',
  dbCredentials: { url: process.env.DATABASE_PATH || 'data/app.db' },
})
