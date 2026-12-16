import type { Locator, Page } from '@playwright/test'
import { scriptMessage } from '../../src/server/ai/mock-scripts.ts'
import type { MockScriptName } from '../../src/server/ai/mock-scripts.ts'
import { expect } from './fixtures.ts'

export const main = (page: Page) => page.getByRole('main')
export const sidebar = (page: Page) => page.getByRole('complementary', { name: 'Sidebar' })
export const chat = (page: Page) => page.getByRole('complementary', { name: 'Chat' })
export const messageBox = (page: Page) => chat(page).getByRole('textbox', { name: 'Message' })

export const rows = (page: Page) => main(page).locator('li[data-task]')
export const row = (page: Page, title: string) => rows(page).filter({ hasText: title })
export const checkbox = (page: Page, verb: 'Complete' | 'Reopen', title: string) =>
  main(page).getByRole('checkbox', { name: `${verb} ${title}`, exact: true })

/** A sidebar entry with its count of open tasks, which a screen reader hears after the name. */
export const entry = (page: Page, name: string, open: number) =>
  sidebar(page).getByRole('link', { name: new RegExp(`^${name}\\s*, ${open} open$`) })

export async function choose(page: Page, combobox: Locator, option: string): Promise<void> {
  await combobox.click()
  await page.getByRole('option', { name: option, exact: true }).click()
}

/** Sends a chat message that plays one script of the test model. */
export async function say(page: Page, script: MockScriptName, argument?: string, text = '') {
  await messageBox(page).fill(scriptMessage(script, argument, text))
  await messageBox(page).press('Enter')
}

/** Waits until the whole answer has arrived: the Stop button has turned back into Send. */
export async function answered(page: Page): Promise<void> {
  await expect(chat(page).getByRole('button', { name: 'Send' })).toBeVisible()
  await expect(chat(page).getByRole('button', { name: 'Stop' })).toHaveCount(0)
}

/** Presses Tab until the element has focus, as a person without a mouse would. */
export async function tabTo(page: Page, target: Locator): Promise<void> {
  await expect(target).toBeVisible()
  for (let presses = 0; presses < 100; presses++) {
    if (await target.evaluate((element) => element === document.activeElement)) return
    await page.keyboard.press('Tab')
  }
  await expect(target, 'not reachable with Tab').toBeFocused()
}

/**
 * Lists what sticks out of the window or is cut off sideways. Measuring the document alone is not
 * enough: the app shell hides overflow, so content can be lost without the page ever scrolling.
 * Text that is shortened with an ellipsis on purpose does not count.
 */
export function sidewaysOverflow(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const found: string[] = []
    const describe = (element: Element) =>
      `${element.tagName.toLowerCase()} "${(element.textContent ?? '').slice(0, 40)}"`
    if (document.documentElement.scrollWidth > window.innerWidth) found.push('the page scrolls')
    for (const element of document.querySelectorAll('body *')) {
      const style = getComputedStyle(element)
      const box = element.getBoundingClientRect()
      if (style.visibility === 'hidden' || box.width <= 1 || box.height <= 1) continue
      if (element.parentElement?.closest('.truncate, .sr-only')) continue
      if (element.matches('.sr-only')) continue
      if (box.right > window.innerWidth + 0.5 || box.left < -0.5) {
        found.push(`outside the window: ${describe(element)}`)
      }
      const cuts = style.overflowX !== 'visible' && style.textOverflow !== 'ellipsis'
      if (
        cuts &&
        !element.matches('input, textarea') &&
        element.scrollWidth > element.clientWidth
      ) {
        found.push(`cut off or scrolling sideways: ${describe(element)}`)
      }
    }
    return found
  })
}
