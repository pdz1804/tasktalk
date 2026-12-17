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
    const tabletWidth = 900
    await page.setViewportSize({ width: tabletWidth, height: 800 })
    const open = page.getByRole('button', { name: 'Chat', exact: true })
    const chatPanel = page.locator('#chat')
    // At the desktop width the chat was already on screen. Wait for the closed tablet position.
    await expect(chatPanel).toBeHidden()
    await expect
      .poll(() => chatPanel.evaluate((panel) => panel.getBoundingClientRect().left))
      .toBeGreaterThanOrEqual(tabletWidth)
    const chatPath = await positionsWhile(page, 'chat', () => open.click())
    await expect(chatPanel).toBeVisible()
    expect(Math.abs(chatPath[0]! - chatPath.at(-1)!)).toBeGreaterThan(10)
    expect(placesBetween(chatPath)).toBe(0)
    await still('chat slide-over')
    await page.keyboard.press('Escape')
    await expect(chatPanel).toBeHidden()

    await page.setViewportSize({ width: 390, height: 844 })
    const menu = page.getByRole('button', { name: 'Menu' })
    const menuPanel = page.locator('#sidebar')
    await expect(menuPanel).toBeHidden()
    await expect
      .poll(() => menuPanel.evaluate((panel) => panel.getBoundingClientRect().right))
      .toBeLessThanOrEqual(0)
    const menuPath = await positionsWhile(page, 'sidebar', () => menu.click())
    await expect(menuPanel).toBeVisible()
    expect(Math.abs(menuPath[0]! - menuPath.at(-1)!)).toBeGreaterThan(10)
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
  const observed = await page.evaluateHandle(() => {
    const fading = () =>
      document
        .getAnimations()
        .filter((animation) =>
          (animation.effect as KeyframeEffect | null)?.pseudoElement?.startsWith(
            '::view-transition',
          ),
        )
    const state = { held: 0, clicks: [] as boolean[] }
    document.addEventListener('click', () => state.clicks.push(fading().length > 0), true)

    const start = document.startViewTransition.bind(document)
    document.startViewTransition = (update) => {
      document.startViewTransition = start
      const transition = start(update)
      // Keep the live overlay in place across the round trip for the real mouse click.
      void transition.ready.then(
        () => {
          const animations = fading()
          for (const animation of animations) animation.pause()
          state.held = animations.length
        },
        () => {},
      )
      return transition
    }
    return state
  })

  await page.mouse.click(...first)
  await expect.poll(() => observed.evaluate(({ held }) => held)).toBeGreaterThan(0)
  await page.mouse.click(...second)

  await expect(page).toHaveURL('/upcoming')
  await expect(main(page).getByRole('heading', { name: 'Upcoming', level: 1 })).toBeVisible()
  await expect(link(page, 'Upcoming')).toHaveAttribute('aria-current', 'page')
  const clicks = await observed.evaluate(({ clicks }) => clicks)
  await observed.dispose()
  expect(clicks, 'whether a fade ran at each click').toEqual([false, true])
})

interface Completion {
  /** What moved on the row, each with its length in milliseconds. */
  moved: Record<string, number>
  /** From the click to the last frame with something still moving on the row. */
  drawnAfter: number
  /** From the click to the row leaving the page. */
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
          const endTime = Number(animation.effect?.getComputedTiming().endTime ?? 0)
          moved[name] = Math.max(moved[name] ?? 0, endTime)
          if (animation.playState === 'running') drawnAfter = performance.now() - start
        }
        requestAnimationFrame(frame)
      }
      element.addEventListener(
        'click',
        () => {
          start = performance.now()
          requestAnimationFrame(frame)
        },
        { once: true, capture: true },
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
    } else {
      expect(goneAfter).toBeLessThan(COMPLETION_LIMIT_MS)
    }
    for (const [name, length] of Object.entries(moved)) {
      if (motion === 'reduce') expect(length, name).toBeLessThan(1)
      else expect(length, name).toBeLessThanOrEqual(COMPLETION_LIMIT_MS)
    }
    console.log(
      `measured, completion (motion: ${motion}): longest ${Math.max(0, ...Object.values(moved))} ms, ` +
        `last moving frame ${Math.round(drawnAfter)} ms, row gone ${Math.round(goneAfter)} ms`,
    )
  })
}
