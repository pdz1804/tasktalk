// Takes the screenshots of the README from the running app: `npm run screenshots`.
//
// It builds the web app, fills its own database with the made-up demo data, starts the real server
// on port 4314 with the scripted test model, and drives it with Playwright. No key and no network
// are needed. The `[script:...]` marker that picks the model's script is added to the request on
// its way out, so the pictures show only what a person would have typed.
import { spawn, type ChildProcess } from 'node:child_process'
import { mkdirSync, rmSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { chromium, type Browser, type Page } from '@playwright/test'
import { build } from 'vite'
import { mockScripts, scriptMessage, type MockScriptName } from '../src/server/ai/mock-scripts.ts'
import { DEMO_EMAIL, DEMO_PASSWORD, runSeed } from '../src/server/seed.ts'

const PORT = 4314
const ORIGIN = `http://localhost:${PORT}`
const DATABASE_PATH = 'data/screenshots.db'
const OUT_DIR = 'docs/assets/screenshots'

const sizes = {
  desktop: { width: 1280, height: 800 },
  tablet: { width: 768, height: 1024 },
  phone: { width: 360, height: 780 },
}

type Theme = 'light' | 'dark'

/** What the person types, and the script the test model plays for it. */
const turns: { say: string; script: MockScriptName; wait: string }[] = [
  {
    say: 'Add "Buy milk" and "Call the dentist", then mark the first one done',
    script: mockScripts.createTwoCompleteOne,
    wait: 'Done. I added 2 tasks',
  },
  {
    say: 'Delete the task about the plumber',
    script: mockScripts.delete,
    wait: 'Keep',
  },
]

function removeDatabase(): void {
  for (const suffix of ['', '-wal', '-shm']) rmSync(`${DATABASE_PATH}${suffix}`, { force: true })
}

function startServer(): ChildProcess {
  return spawn(process.execPath, ['--import', 'tsx', 'src/server/index.ts'], {
    stdio: ['ignore', 'inherit', 'inherit'],
    env: {
      ...process.env,
      NODE_ENV: 'test',
      AI_PROVIDER: 'mock',
      // A value set here wins over `.env`, so a real key never reaches these runs.
      AI_API_KEY: '',
      APP_ORIGINS: '',
      PORT: String(PORT),
      DATABASE_PATH,
      SESSION_SECRET: 'screenshots-only-secret-never-used-anywhere-else',
    },
  })
}

async function isUp(): Promise<boolean> {
  try {
    return (await fetch(`${ORIGIN}/api/health`)).ok
  } catch {
    return false
  }
}

async function waitForServer(server: ChildProcess): Promise<void> {
  const deadline = Date.now() + 30_000
  while (Date.now() < deadline) {
    if (server.exitCode !== null) throw new Error('The server stopped before it answered.')
    if (await isUp()) return
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
  throw new Error(`No answer from ${ORIGIN} within 30 seconds.`)
}

async function launchBrowser(): Promise<Browser> {
  try {
    return await chromium.launch()
  } catch {
    // Playwright's own browser is not installed: use the Chrome of this computer.
    return await chromium.launch({ channel: 'chrome' })
  }
}

async function signIn(page: Page): Promise<void> {
  await page.goto(`${ORIGIN}/sign-in`)
  await page.getByLabel('Email').fill(DEMO_EMAIL)
  await page.getByLabel('Password').fill(DEMO_PASSWORD)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.getByRole('heading', { level: 1, name: 'Inbox' }).waitFor()
}

/** Plays the conversation: two receipts for new tasks, one for a done one, then a delete question. */
async function chat(page: Page): Promise<void> {
  let script: MockScriptName = mockScripts.greeting
  await page.route('**/api/chat', async (route) => {
    const body = route.request().postDataJSON() as {
      messages: { role: string; parts: { type: string; text?: string }[] }[]
    }
    const last = body.messages.findLast((message) => message.role === 'user')
    const text = last?.parts.find((part) => part.type === 'text')
    if (text?.text) text.text = scriptMessage(script, undefined, text.text)
    await route.continue({ postData: JSON.stringify(body) })
  })
  const chatPane = page.getByRole('complementary', { name: 'Chat' })
  for (const turn of turns) {
    script = turn.script
    await chatPane.getByRole('textbox', { name: 'Message' }).fill(turn.say)
    await chatPane.getByRole('button', { name: 'Send' }).click()
    await chatPane.getByText(turn.wait).first().waitFor()
  }
}

/** Waits until nothing on the page is still moving or flashing. */
async function settle(page: Page): Promise<void> {
  await page.waitForLoadState('networkidle')
  await page.evaluate(() => document.fonts.ready.then(() => undefined))
  // The row a receipt points at is highlighted for two seconds; wait until that is over.
  await page.waitForFunction(() => !document.querySelector('[data-highlighted]'))
  // A panel that just slid in is painted a little after it arrives: without this pause the picture
  // can show empty cards.
  await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'))
  await page.waitForTimeout(600)
}

async function shot(page: Page, name: string, theme: Theme): Promise<void> {
  await settle(page)
  const path = `${OUT_DIR}/${name}-${theme}.png`
  await page.screenshot({ path, animations: 'disabled' })
  console.log(`wrote ${path}`)
}

async function scrollMainToTop(page: Page): Promise<void> {
  await page.locator('#main').evaluate((main) => {
    main.scrollTop = 0
  })
}

async function scrollMainToBottom(page: Page): Promise<void> {
  // A viewport height change reaches layout a frame later; scrolling before then stops short.
  await page.evaluate(
    () =>
      new Promise((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve(undefined)))
      }),
  )
  await page.locator('#main').evaluate((main) => {
    main.scrollTop = main.scrollHeight
  })
}

async function capture(browser: Browser, theme: Theme): Promise<void> {
  // Every theme starts from the same data, so the two sets show the same thing.
  removeDatabase()
  await runSeed({ DATABASE_PATH })
  const server = startServer()
  const errors: string[] = []
  try {
    await waitForServer(server)
    const context = await browser.newContext({
      viewport: sizes.desktop,
      colorScheme: theme,
      reducedMotion: 'reduce',
    })
    const page = await context.newPage()
    page.on('pageerror', (error) => errors.push(error.message))
    await signIn(page)
    await chat(page)
    await shot(page, 'desktop', theme)

    // A little more height shows the whole editor of the seeded repeating task with its checklist.
    await page.setViewportSize({ width: sizes.desktop.width, height: 960 })
    await page.getByRole('button', { name: 'Edit details of Review weekly priorities' }).click()
    const taskDialog = page.getByRole('dialog', { name: 'Edit task' })
    await taskDialog.getByRole('list', { name: 'Checklist items' }).waitFor()
    await shot(page, 'task-dialog', theme)
    await taskDialog.getByRole('button', { name: 'Cancel' }).click()
    await taskDialog.waitFor({ state: 'detached' })
    await page.setViewportSize(sizes.desktop)
    await scrollMainToTop(page)

    // The palette searches projects, actions and tasks in one list.
    await page.keyboard.press('Control+K')
    const palette = page.getByRole('dialog', { name: 'Command palette' })
    await palette.getByRole('combobox').fill('cl')
    await palette.getByRole('option', { name: /Sort the winter clothes/ }).waitFor()
    await shot(page, 'palette', theme)
    await page.keyboard.press('Escape')
    await palette.waitFor({ state: 'detached' })

    // Select mode shows one toolbar for the chosen tasks.
    await page.getByRole('button', { name: 'Select', exact: true }).click()
    await page.getByRole('checkbox', { name: 'Select Buy oat milk and bread' }).click()
    await page.getByRole('checkbox', { name: 'Select Review weekly priorities' }).click()
    await page.getByRole('toolbar', { name: 'Bulk actions' }).getByText('2 selected').waitFor()
    await scrollMainToTop(page)
    await shot(page, 'bulk', theme)
    await page.getByRole('button', { name: 'Done selecting' }).click()

    // Today shows its progress ring and the tasks due across the day.
    await page
      .locator('#sidebar')
      .getByRole('link', { name: /^Today/ })
      .click()
    await page.getByRole('heading', { level: 1, name: 'Today' }).waitFor()
    await page.getByRole('progressbar', { name: 'Today progress' }).waitFor()
    await scrollMainToTop(page)
    await shot(page, 'today', theme)
    await page
      .locator('#sidebar')
      .getByRole('link', { name: /^Inbox/ })
      .click()
    await page.getByRole('heading', { level: 1, name: 'Inbox' }).waitFor()

    // A narrower window keeps the conversation: the chat becomes a panel that is opened.
    await page.setViewportSize(sizes.tablet)
    await page.getByRole('button', { name: 'Chat', exact: true }).click()
    await shot(page, 'tablet', theme)

    await page.getByRole('button', { name: 'Close chat' }).click()
    await page.setViewportSize(sizes.phone)
    await scrollMainToTop(page)
    await shot(page, 'phone-tasks', theme)
    await page
      .getByRole('navigation', { name: 'Panels' })
      .getByRole('button', { name: 'Chat', exact: true })
      .click()
    // The narrower window wraps the conversation onto more lines, so scroll to its end again, as
    // a person would, to show the whole question.
    await page.getByRole('region', { name: 'Messages' }).evaluate((list) => {
      list.scrollTop = list.scrollHeight
    })
    await shot(page, 'phone-chat', theme)

    // Settings at tablet width, where the sidebar and the settings column fit without the chat. The
    // height is chosen for each picture so a section starts and ends on its own edges.
    await page.setViewportSize({ width: sizes.tablet.width, height: 730 })
    await page.goto(`${ORIGIN}/settings`)
    await page.getByRole('heading', { level: 1, name: 'Settings' }).waitFor()
    await page.getByRole('list', { name: 'Sessions' }).waitFor()
    await scrollMainToTop(page)
    await shot(page, 'settings-account', theme)
    await page.setViewportSize({ width: sizes.tablet.width, height: 630 })
    await scrollMainToBottom(page)
    await shot(page, 'settings-data', theme)
    await context.close()
  } finally {
    server.kill()
    await new Promise((resolve) =>
      server.exitCode === null && server.signalCode === null
        ? server.once('exit', resolve)
        : resolve(undefined),
    )
    removeDatabase()
  }
  if (errors.length > 0) throw new Error(`The page reported errors: ${errors.join('; ')}`)
}

process.chdir(fileURLToPath(new URL('..', import.meta.url)))
if (await isUp()) {
  console.error(`Something already answers on port ${PORT}; stop it first.`)
  process.exit(1)
}
await build()
mkdirSync(OUT_DIR, { recursive: true })
const browser = await launchBrowser()
try {
  await capture(browser, 'light')
  await capture(browser, 'dark')
} finally {
  await browser.close()
}
