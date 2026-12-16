import { ESLint } from 'eslint'
import { describe, expect, it, vi } from 'vitest'

// The first run loads the whole config and the TypeScript parser, which can take several seconds.
vi.setConfig({ testTimeout: 30_000 })

// Lints a snippet as if it lived in the given file, with the repo's real ESLint config, so the
// rules are proved by the same configuration `npm run lint` uses.
const eslint = new ESLint({ cwd: process.cwd() })

async function problems(filePath: string, code: string): Promise<string[]> {
  const [result] = await eslint.lintText(code, { filePath })
  return (result?.messages ?? []).map((m) => `${m.ruleId}: ${m.message}`)
}

function expectForbidden(messages: string[], text: RegExp) {
  expect(messages.some((m) => m.startsWith('no-restricted-imports') && text.test(m))).toBe(true)
}

describe('src/shared', () => {
  const file = 'src/shared/example.ts'

  it.each([
    ['server code', `import { x } from '../server/db/schema.ts'\nexport const y = x\n`],
    ['a deeper server path', `import { x } from '../../src/server/app.ts'\nexport const y = x\n`],
    ['web code', `import { x } from '../web/lib/client.ts'\nexport const y = x\n`],
    [
      'a type from the server',
      `import type { AppType } from '../server/app.ts'\nexport type T = AppType\n`,
    ],
  ])('may not import %s', async (_name, code) => {
    expectForbidden(await problems(file, code), /src\/shared is imported by both sides/)
  })

  it('may import zod and its own files', async () => {
    const code = `import { z } from 'zod'\nimport { a } from './dates.ts'\nexport const s = z.string()\nexport const b = a\n`
    expect(await problems(file, code)).toEqual([])
  })
})

describe('src/web', () => {
  const file = 'src/web/features/example.ts'

  it.each([
    [
      'a value from the server',
      `import { app } from '../../server/app.ts'\nexport const a = app\n`,
    ],
    [
      'a service',
      `import { listTasks } from '../../server/services/tasks.ts'\nexport const a = listTasks\n`,
    ],
    [
      'another type than AppType',
      `import type { Config } from '../../server/config.ts'\nexport type T = Config\n`,
    ],
    [
      'everything from a server file',
      `import * as server from '../../server/app.ts'\nexport const a = server\n`,
    ],
    [
      'AppType next to a value',
      `import { AppType, app } from '../../server/app.ts'\nexport const a = app\nexport type T = AppType\n`,
    ],
  ])('may not import %s', async (_name, code) => {
    expectForbidden(await problems(file, code), /src\/web imports nothing from the server/)
  })

  it('may import the type AppType', async () => {
    const code = `import type { AppType } from '../../server/app.ts'\nexport type T = AppType\n`
    expect(await problems(file, code)).toEqual([])
  })

  it('may not hide the server import behind `import { type AppType }`, which still loads the file', async () => {
    const code = `import { type AppType } from '../../server/app.ts'\nexport type T = AppType\n`
    const messages = await problems(file, code)
    expect(
      messages.some((m) => m.startsWith('@typescript-eslint/no-import-type-side-effects')),
    ).toBe(true)
  })

  it('may import shared code', async () => {
    const code = `import { localDate } from '../../shared/dates.ts'\nexport const a = localDate\n`
    expect(await problems(file, code)).toEqual([])
  })
})

describe('src/server/services', () => {
  const file = 'src/server/services/example.ts'

  it.each([
    ['hono', `import { Hono } from 'hono'\nexport const a = Hono\n`],
    ['a hono sub-path', `import { hc } from 'hono/client'\nexport const a = hc\n`],
    ['a hono package', `import { serve } from '@hono/node-server'\nexport const a = serve\n`],
    ['the AI SDK', `import { streamText } from 'ai'\nexport const a = streamText\n`],
    [
      'an AI SDK sub-path',
      `import { MockLanguageModelV4 } from 'ai/test'\nexport const a = MockLanguageModelV4\n`,
    ],
    [
      'an AI SDK provider',
      `import { createOpenAI } from '@ai-sdk/openai'\nexport const a = createOpenAI\n`,
    ],
  ])('may not import %s', async (_name, code) => {
    expectForbidden(await problems(file, code), /Services know nothing of/)
  })

  it('may import the database library and shared code', async () => {
    const code = `import { eq } from 'drizzle-orm'\nimport { localDate } from '../../shared/dates.ts'\nexport const a = [eq, localDate]\n`
    expect(await problems(file, code)).toEqual([])
  })
})

describe('the rules stay scoped', () => {
  it('lets the server import hono and the AI SDK outside services', async () => {
    const code = `import { Hono } from 'hono'\nimport { streamText } from 'ai'\nexport const a = [Hono, streamText]\n`
    expect(await problems('src/server/routes/example.ts', code)).toEqual([])
    expect(await problems('src/server/ai/example.ts', code)).toEqual([])
  })

  it('lets tests and the server import shared and server code freely', async () => {
    const code = `import { app } from '../../src/server/app.ts'\nexport const a = app\n`
    expect(await problems('tests/server/example.test.ts', code)).toEqual([])
  })
})
