// Renders every design mockup for looking at: `npx tsx scripts/render-mockups.ts`.
//
// Each page in `docs/design/mockups/` is opened from disk at three widths in both themes. The
// screenshots (the whole page and one per scene) go to a folder outside the repo. The run fails when
// a page asks the network for anything or scrolls sideways.
import { mkdirSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { chromium, type Browser } from '@playwright/test'

const MOCKUPS = fileURLToPath(new URL('../docs/design/mockups/', import.meta.url))
const OUT_DIR = join(tmpdir(), 'tasktalk-mockups')
const WIDTHS = [360, 768, 1280]
const THEMES = ['light', 'dark'] as const

/** A `file:` URL that names a host is read over the network. */
function isRemoteFile(url: string): boolean {
  const { protocol, host, pathname } = new URL(url)
  return protocol === 'file:' && (host !== '' || pathname.startsWith('//'))
}

async function render(
  browser: Browser,
  file: string,
  width: number,
  theme: (typeof THEMES)[number],
): Promise<string[]> {
  const name = `${file.replace(/\.html$/, '')}-${width}-${theme}`
  const problems: string[] = []
  const context = await browser.newContext({
    viewport: { width, height: 900 },
    colorScheme: theme,
  })
  try {
    await context.route('**/*', (route) => {
      const url = route.request().url()
      if (url.startsWith('file:') || url.startsWith('data:')) return route.continue()
      problems.push(`${name}: network request to ${url}`)
      return route.abort()
    })
    // `route` sees neither WebSockets nor files; a routed socket never reaches its server.
    await context.routeWebSocket(/.*/, (socket) => {
      problems.push(`${name}: WebSocket to ${socket.url()}`)
    })
    context.on('request', (request) => {
      if (isRemoteFile(request.url())) {
        problems.push(`${name}: network request to ${request.url()}`)
      }
    })
    const page = await context.newPage()
    page.on('pageerror', (error) => problems.push(`${name}: ${error.message}`))
    await page.goto(pathToFileURL(join(MOCKUPS, file)).href, { waitUntil: 'load' })
    await page.evaluate(() => document.fonts.ready)

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    )
    if (overflow > 0) problems.push(`${name}: scrolls sideways by ${overflow} px`)

    await page.screenshot({
      path: join(OUT_DIR, `${name}.png`),
      fullPage: true,
      animations: 'disabled',
    })
    for (const scene of await page.locator('[data-scene]').all()) {
      const id = await scene.getAttribute('data-scene')
      await scene.screenshot({
        path: join(OUT_DIR, `${name}-${id}.png`),
        animations: 'disabled',
      })
    }
    // Room for a request that a page puts off until after it has loaded.
    await page.waitForTimeout(500)
  } finally {
    await context.close()
  }
  return problems
}

const files = readdirSync(MOCKUPS)
  .filter((file) => file.endsWith('.html'))
  .sort()
if (files.length === 0) throw new Error('no mockups to render')

rmSync(OUT_DIR, { recursive: true, force: true })
mkdirSync(OUT_DIR, { recursive: true })

const problems: string[] = []
const browser = await chromium.launch()
try {
  for (const file of files) {
    for (const width of WIDTHS) {
      for (const theme of THEMES) problems.push(...(await render(browser, file, width, theme)))
    }
  }
} finally {
  await browser.close()
}

console.log(`Rendered ${files.length} mockups into ${OUT_DIR}`)
if (problems.length > 0) {
  console.error(problems.join('\n'))
  process.exitCode = 1
}
