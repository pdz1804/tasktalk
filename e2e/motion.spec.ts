import type { Page } from '@playwright/test'
import { holdAnswerAfterFirstWord, holdChatRequest } from './support/chat-gate.ts'
import { expect, test } from './support/fixtures.ts'
import {
  longestMotion,
  motionLog,
  placesBetween,
  positionsWhile,
  watchMotion,
} from './support/motion.ts'
import { answered, chat, checkbox, main, row, rows, say, sidebar } from './support/ui.ts'

/** The longest a completion may take to be drawn. */
const COMPLETION_LIMIT_MS = 250

const link = (page: Page, name: string) =>
  sidebar(page).getByRole('link', { name: new RegExp(`^${name}\\b`) })

test('with reduced motion nothing animates and every duration is under 1 ms', async ({
  page,
  account,
}) => {
  const release = await holdAnswerAfterFirstWord(page)
  await account.api.addTask({ title: 'Feed the cat' })
  await account.api.addTask({ title: 'Sweep' })
  await page.goto('/inbox')
  await expect(rows(page)).toHaveCount(2)
  // Without the wish for less motion the app does move, so the checks below can fail.
  expect(await longestMotion(page)).toBeGreaterThan(0.1)

  await page.emulateMedia({ reducedMotion: 'reduce' })
  await watchMotion(page)
  // A scroll started by a script has no CSS duration to read, so note how a row asks to be scrolled.
  await page.evaluate(() => {
    const original = Element.prototype.scrollIntoView
    Element.prototype.scrollIntoView = function (options) {
      if (this.matches('[data-task]')) {
        document.body.dataset.scroll = (options as ScrollIntoViewOptions).behavior
      }
      original.call(this, options)
    }
  })
  const still = async (where: string) => {
    expect(await longestMotion(page), where).toBeLessThan(0.001)
  }

  await test.step('another view, a completion and a dialog', async () => {
    await link(page, 'Today').click()
    await expect(main(page).getByRole('heading', { name: 'Today', level: 1 })).toBeVisible()
    await still('view')
    await link(page, 'Inbox').click()
    await checkbox(page, 'Complete', 'Sweep').click()
    await still('completion')
    await expect(row(page, 'Sweep')).toHaveCount(0)
    await main(page).getByRole('button', { name: 'Edit details of Feed the cat' }).click()
    await expect(page.getByRole('dialog').getByLabel('Title')).toBeVisible()
    await still('dialog')
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog')).toHaveCount(0)
  })

  await test.step('the chat while it thinks, while it writes and with a receipt', async () => {
    const send = await holdChatRequest(page)
    await say(page, 'greeting')
    await expect(chat(page).getByText('Thinking…')).toBeVisible()
    await still('thinking')
    await send()
    await expect(chat(page).locator('[data-caret]')).toBeVisible()
    await still('streaming')
    await release()
    await answered(page)

    await say(page, 'create-two-complete-one')
    await answered(page)
    // The last receipt flashed a task that has left the list; ask for one that is still there.
    await chat(page)
      .getByRole('button', { name: /^Created 'Call the dentist'/ })
      .click()
    await expect(row(page, 'Call the dentist')).toHaveAttribute('data-highlighted', 'true')
    await still('highlighted row')
    await expect(page.locator('body')).toHaveAttribute('data-scroll', 'auto')
  })

  await test.step('the chat and the menu sliding over the page', async () => {
    await page.setViewportSize({ width: 900, height: 800 })
    const open = page.getByRole('button', { name: 'Chat', exact: true })
    const chatPath = await positionsWhile(page, 'chat', () => open.click())
    expect(placesBetween(chatPath)).toBe(0)
    await still('chat slide-over')
    await page.keyboard.press('Escape')

    await page.setViewportSize({ width: 390, height: 844 })
    const menu = page.getByRole('button', { name: 'Menu' })
    const menuPath = await positionsWhile(page, 'sidebar', () => menu.click())
    expect(placesBetween(menuPath)).toBe(0)
    await still('menu')
  })

  const log = await motionLog(page)
  expect(log.viewTransitions, 'view transitions').toBe(0)
  expect(log.longest, 'longest animation in ms').toBeLessThan(1)
})

test('the menu and the chat slide over several frames, in and out', async ({ page, account }) => {
  await account.api.addTask({ title: 'Feed the cat' })
  const slides = [
    {
      panel: 'sidebar',
      width: 390,
      open: () => page.getByRole('button', { name: 'Menu' }).click(),
    },
    {
      panel: 'chat',
      width: 900,
      open: () => page.getByRole('button', { name: 'Chat', exact: true }).click(),
    },
  ]

  for (const { panel, width, open } of slides) {
    await page.setViewportSize({ width, height: 800 })
    await page.goto('/inbox')
    await expect(rows(page)).toHaveCount(1)
    await expect(page.locator(`#${panel}`)).toBeHidden()

    const opening = await positionsWhile(page, panel, open)
    await expect(page.locator(`#${panel}`)).toBeVisible()
    const closing = await positionsWhile(page, panel, () => page.keyboard.press('Escape'))
    await expect(page.locator(`#${panel}`)).toBeHidden()

    expect(placesBetween(opening), `${panel} opening`).toBeGreaterThanOrEqual(3)
    expect(placesBetween(closing), `${panel} closing`).toBeGreaterThanOrEqual(3)
    console.log(
      `measured, ${panel} slide: ${placesBetween(opening)} places in, ${placesBetween(closing)} out`,
    )
  }
})

test('a second view clicked while the first one fades in is taken', async ({ page, account }) => {
  await account.api.addTask({ title: 'Feed the cat' })
  await page.goto('/inbox')
  await expect(rows(page)).toHaveCount(1)
  // Both places are read before anything moves: a locator's own click waits for the page to hold
  // still, which would hide a click lost during the fade.
  const centre = async (name: string) => {
    const box = (await link(page, name).boundingBox())!
    return [box.x + box.width / 2, box.y + box.height / 2] as const
  }
  const [first, second] = [await centre('Today'), await centre('Upcoming')]
  await page.evaluate(() => {
    const fading = () =>
      document
        .getAnimations()
        .find((animation) =>
          (animation.effect as KeyframeEffect).pseudoElement?.startsWith('::view-transition'),
        )
    const clicks: boolean[] = []
    Object.assign(window, { fading, clicks })
    document.addEventListener('click', () => clicks.push(fading() !== undefined), true)
  })

  await page.mouse.click(...first)
  // About 100 ms into the fade, told by the fade's own clock.
  await page.waitForFunction(() => {
    const { fading } = window as unknown as { fading: () => Animation | undefined }
    return Number(fading()?.currentTime ?? 0) >= 100
  })
  await page.mouse.click(...second)

  await expect(page).toHaveURL('/upcoming')
  await expect(main(page).getByRole('heading', { name: 'Upcoming', level: 1 })).toBeVisible()
  await expect(link(page, 'Upcoming')).toHaveAttribute('aria-current', 'page')
  const clicks = await page.evaluate(() => (window as unknown as { clicks: boolean[] }).clicks)
  expect(clicks, 'whether a fade ran at each click').toEqual([false, true])
})

interface Completion {
  /** What moved on the row, each with its length in milliseconds. */
  moved: Record<string, number>
  /** From the press to the last frame with something still moving on the row. */
  drawnAfter: number
  /** From the press to the row leaving the page. */
  goneAfter: number
}

/** Ticks a task off and times what happens to its row. */
async function complete(page: Page, title: string): Promise<Completion> {
  const box = checkbox(page, 'Complete', title)
  await box.hover()
  // Only the completion is timed, so what the pointer set going has to be over.
  await page.waitForFunction(() => document.getAnimations().length === 0)
  await box.evaluate((element) => {
    const row = element.closest('li')!
    const done = new Promise<Completion>((resolve) => {
      const moved: Record<string, number> = {}
      let start = 0
      let drawnAfter = 0
      const frame = () => {
        if (!row.isConnected) {
          resolve({ moved, drawnAfter, goneAfter: performance.now() - start })
          return
        }
        for (const animation of row.getAnimations({ subtree: true })) {
          const name =
            (animation as CSSTransition).transitionProperty ??
            (animation as CSSAnimation).animationName
          moved[name] = Number(animation.effect!.getComputedTiming().endTime)
          if (animation.playState === 'running') drawnAfter = performance.now() - start
        }
        requestAnimationFrame(frame)
      }
      element.addEventListener(
        'pointerdown',
        () => {
          start = performance.now()
          requestAnimationFrame(frame)
        },
        { once: true },
      )
    })
    Object.assign(window, { done })
  })
  await box.click()
  return page.evaluate(() => (window as unknown as { done: Promise<Completion> }).done)
}

for (const motion of ['no-preference', 'reduce'] as const) {
  test(`a completion is drawn in 250 ms or less (motion: ${motion})`, async ({ page, account }) => {
    await page.emulateMedia({ reducedMotion: motion })
    await account.api.addTask({ title: 'Sweep' })
    await page.goto('/inbox')
    await expect(rows(page)).toHaveCount(1)

    const { moved, drawnAfter, goneAfter } = await complete(page, 'Sweep')

    if (motion === 'no-preference') {
      // The tick, the line through the title and the fade of the row.
      expect(Object.keys(moved)).toEqual(
        expect.arrayContaining(['draw', 'background-size', 'opacity']),
      )
      // The row is kept until its motion has been seen.
      expect(goneAfter).toBeGreaterThanOrEqual(COMPLETION_LIMIT_MS)
    }
    for (const [name, length] of Object.entries(moved)) {
      expect(length, name).toBeLessThanOrEqual(motion === 'reduce' ? 1 : COMPLETION_LIMIT_MS)
    }
    console.log(
      `measured, completion (motion: ${motion}): longest ${Math.max(0, ...Object.values(moved))} ms, ` +
        `last moving frame ${Math.round(drawnAfter)} ms, row gone ${Math.round(goneAfter)} ms`,
    )
  })
}
