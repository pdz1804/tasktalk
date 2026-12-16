import react from '@vitejs/plugin-react'
import { configDefaults, defineConfig } from 'vitest/config'

// Two projects: server-side and pure code run in node, the web app runs in jsdom. Later tasks add
// test files under these folders and never edit this file. The browser suite in e2e belongs to
// Playwright and is kept out of both.
const exclude = [...configDefaults.exclude, 'e2e/**']

// Password hashing, a first ESLint run and jsdom start-up can pass Vitest's 5 seconds on a busy
// computer. This is only the point at which a stuck test is given up on.
const testTimeout = 30_000

export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: 'server',
          testTimeout,
          environment: 'node',
          include: ['tests/{server,shared,lint,live,docs}/**/*.test.{ts,tsx}'],
          exclude,
        },
      },
      {
        plugins: [react()],
        test: {
          name: 'web',
          testTimeout,
          environment: 'jsdom',
          include: ['tests/web/**/*.test.{ts,tsx}'],
          exclude,
          setupFiles: ['tests/helpers/web-setup.ts'],
        },
      },
    ],
  },
})
