import { defineConfig, devices } from '@playwright/test'
import { MODEL_SERVER, NO_MODEL_SERVER } from './e2e/support/servers.ts'

// The suite runs against the built app. The first server builds it; Playwright starts the second
// only after the first answers, so both serve the same build. Each server deletes its database
// before it opens it, so every run starts empty.
const server = ({ url, port, database, model }: typeof MODEL_SERVER, build: boolean) => ({
  command: `${build ? 'npm run build && ' : ''}npx tsx e2e/start-server.ts ${port} ${database} ${model}`,
  url: `${url}/api/health`,
  reuseExistingServer: false,
  stdout: 'pipe' as const,
  timeout: 120_000,
})

export default defineConfig({
  testDir: 'e2e',
  // One test at a time. Fixtures and the seed command write to the database from their own
  // process, and SQLite refuses a server transaction that another process has written under.
  workers: 1,
  forbidOnly: Boolean(process.env.CI),
  // A test that passes only on a second try is a broken test.
  retries: 0,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    ...devices['Desktop Chrome'],
    baseURL: MODEL_SERVER.url,
    viewport: { width: 1280, height: 800 },
    // Fixes the order of the month, day and year boxes of a date input.
    locale: 'en-US',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  webServer: [server(MODEL_SERVER, true), server(NO_MODEL_SERVER, false)],
})
