import react from '@vitejs/plugin-react'
import { configDefaults, defineConfig } from 'vitest/config'

// Two projects: server-side and pure code run in node, the web app runs in jsdom. Later tasks add
// test files under these folders and never edit this file. The browser suite in e2e belongs to
// Playwright and is kept out of both.
const exclude = [...configDefaults.exclude, 'e2e/**']

export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: 'server',
          environment: 'node',
          include: ['tests/{server,shared,lint,live,docs}/**/*.test.{ts,tsx}'],
          exclude,
        },
      },
      {
        plugins: [react()],
        test: {
          name: 'web',
          environment: 'jsdom',
          include: ['tests/web/**/*.test.{ts,tsx}'],
          exclude,
          setupFiles: ['tests/helpers/web-setup.ts'],
        },
      },
    ],
  },
})
