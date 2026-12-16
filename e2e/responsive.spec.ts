import type { Locator, Page } from '@playwright/test'
import { expect, test, today } from './support/fixtures.ts'
import { answered, chat, main, rows, say, sidebar, sidewaysOverflow } from './support/ui.ts'

/** The smallest touch target, in pixels. */
const TOUCH = 40

/** Buttons, links and pickers that are smaller than a finger needs. */
async function smallTargets(area: Locator): Promise<string[]> {
  const found: string[] = []
  const targets = area.locator('button, a[href], [role="combobox"]').filter({ visible: true })
  const all = await targets.all()
  expect(all.length, 'no targets to measure').toBeGreaterThan(0)
  for (const target of all) {
    if ((await target.getAttribute('role')) === 'checkbox') continue
    const box = await target.boundingBox()
    if (!box) continue
    if (box.width < TOUCH - 0.5 || box.height < TOUCH - 0.5) {
      found.push(
        `${await target.evaluate((e) => e.outerHTML.slice(0, 120))} ${box.width}x${box.height}`,
      )
    }
  }
  return found
}

/**
 * A checkbox is drawn 20 px and widened by an invisible layer, so its box says nothing. This asks
 * the browser what a finger would hit just inside the edges of a 40 px square around it.
 */
async function missedByTouch(checkbox: Locator): Promise<string[]> {
  await checkbox.scrollIntoViewIfNeeded()
  return checkbox.evaluate((element, size) => {
    const box = element.getBoundingClientRect()
    const x = box.x + box.width / 2
    const y = box.y + box.height / 2
    const reach = size / 2 - 1
    const points = {
      left: [x - reach, y],
      right: [x + reach, y],
      up: [x, y - reach],
      down: [x, y + reach],
    }
    return Object.entries(points).flatMap(([side, [px, py]]) => {
      const hit = document.elementFromPoint(px!, py!)
      return element.contains(hit) ? [] : [`${side}: ${hit?.outerHTML.slice(0, 80)}`]
    })
  }, TOUCH)
}

const box = async (locator: Locator) => (await locator.boundingBox())!

test('the panes follow the width of the window', async ({ page, account }) => {
  await account.api.addTask({ title: 'Water the herbs' })
  await page.goto('/inbox')
  await expect(rows(page)).toHaveCount(1)
  const bottomBar = page.getByRole('navigation', { name: 'Panels' })
  const openChat = page.getByRole('button', { name: 'Chat', exact: true })

  await test.step('1280 px: three panes side by side', async () => {
    await expect(sidebar(page)).toBeVisible()
    await expect(chat(page)).toBeVisible()
    await expect(bottomBar).toBeHidden()
    await expect(openChat).toBeHidden()
    const [side, list, panel] = [
      await box(sidebar(page)),
      await box(main(page)),
      await box(chat(page)),
    ]
    expect(side.x + side.width).toBeLessThanOrEqual(list.x + 0.5)
    expect(list.x + list.width).toBeLessThanOrEqual(panel.x + 0.5)
  })

  await test.step('900 px: the chat slides over the list', async () => {
    await page.setViewportSize({ width: 900, height: 800 })
    await expect(sidebar(page)).toBeVisible()
    await expect(chat(page)).toBeHidden()
    await expect(bottomBar).toBeHidden()
    await openChat.click()
    await expect(chat(page)).toBeVisible()
    await expect
      .poll(async () => (await box(chat(page))).x + (await box(chat(page))).width)
      .toBeLessThanOrEqual(900)
    expect((await box(chat(page))).x).toBeLessThan(
      (await box(main(page))).x + (await box(main(page))).width,
    )
    await chat(page).getByRole('button', { name: 'Close chat' }).click()
    await expect(chat(page)).toBeHidden()
  })

  await test.step('390 px: one pane, a menu and a bottom bar', async () => {
    await page.setViewportSize({ width: 390, height: 844 })
    await expect(sidebar(page)).toBeHidden()
    await expect(chat(page)).toBeHidden()
    await expect(bottomBar).toBeVisible()
    await bottomBar.getByRole('button', { name: 'Chat' }).click()
    await expect(chat(page)).toBeVisible()
    await bottomBar.getByRole('button', { name: 'Tasks' }).click()
    await expect(chat(page)).toBeHidden()
    await page.getByRole('button', { name: 'Menu' }).click()
    await expect(sidebar(page)).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(sidebar(page)).toBeHidden()
  })
})

test('every target of the list and the chat is 40 px at 390 px wide', async ({ page, account }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await account.api.addTask({ title: 'Water the herbs', dueDate: today(), labels: ['home'] })
  await account.api.addTask({ title: 'Sweep' })
  await page.goto('/inbox')
  await expect(rows(page)).toHaveCount(2)
  await main(page).getByRole('searchbox').fill('e')
  await expect(main(page).getByRole('button', { name: 'Clear filters' })).toBeVisible()

  expect(await smallTargets(main(page))).toEqual([])
  for (const checkbox of await main(page).getByRole('checkbox').all()) {
    expect(await missedByTouch(checkbox)).toEqual([])
  }

  const bottomBar = page.getByRole('navigation', { name: 'Panels' })
  expect(await smallTargets(bottomBar)).toEqual([])
  await bottomBar.getByRole('button', { name: 'Chat' }).click()
  await expect(chat(page).getByRole('button', { name: /^Add / })).toBeVisible()
  expect(await smallTargets(chat(page))).toEqual([])
  await say(page, 'create-two-complete-one')
  await answered(page)
  await say(page, 'delete')
  await expect(chat(page).getByRole('button', { name: 'Keep' })).toBeVisible()
  expect(await smallTargets(chat(page))).toEqual([])
})

/** Asks again for a moment: a closing panel takes a few frames to be fully hidden. */
const noOverflow = (page: Page, where: string) =>
  expect
    .configure({ soft: true })
    .poll(() => sidewaysOverflow(page), where)
    .toEqual([])

test('long project, label and task names never scroll sideways at 360 px', async ({
  page,
  account,
}) => {
  // The widest letters, with no place to break a line.
  const projectName = 'W'.repeat(60)
  const label = 'M'.repeat(30)
  const title = 'Q'.repeat(200)
  await page.setViewportSize({ width: 360, height: 780 })
  // The menu slides; measuring it half way would report it as outside the window.
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const project = await account.api.addProject(projectName)
  await account.api.addTask({ title, projectId: project.id, labels: [label], dueDate: today() })

  for (const path of ['/today', `/projects/${project.id}`]) {
    await page.goto(path)
    await expect(rows(page)).toHaveCount(1)
    await noOverflow(page, path)
  }

  await main(page)
    .getByRole('button', { name: `Edit details of ${title}` })
    .click()
  const dialog = page.getByRole('dialog', { name: 'Edit task' })
  await expect(dialog.getByRole('button', { name: `Remove label ${label}` })).toBeVisible()
  await noOverflow(page, 'task dialog')
  await dialog.getByRole('button', { name: 'Delete', exact: true }).click()
  await expect(page.getByRole('dialog', { name: /^Delete/ })).toBeVisible()
  await noOverflow(page, 'delete task question')
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)

  await page.getByRole('button', { name: 'Menu' }).click()
  await expect(sidebar(page).getByRole('link', { name: label })).toBeVisible()
  await noOverflow(page, 'menu')
  await sidebar(page)
    .getByRole('button', { name: `Actions for project ${projectName}` })
    .click()
  await page.getByRole('menuitem', { name: 'Delete' }).click()
  await expect(page.getByRole('dialog', { name: /^Delete/ })).toBeVisible()
  await noOverflow(page, 'delete project question')
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)

  await page.getByRole('button', { name: 'Menu' }).click()
  await sidebar(page).getByRole('link', { name: label }).click()
  await expect(main(page).getByRole('heading', { name: `Label: ${label}` })).toBeVisible()
  await expect(sidebar(page)).toBeHidden()
  await expect(rows(page)).toHaveCount(1)
  await noOverflow(page, 'label view')

  await page
    .getByRole('navigation', { name: 'Panels' })
    .getByRole('button', { name: 'Chat' })
    .click()
  await say(page, 'delete')
  await expect(chat(page).getByRole('button', { name: 'Keep' })).toBeVisible()
  await noOverflow(page, 'chat question')
  await chat(page).getByRole('button', { name: 'Delete' }).click()
  await expect(chat(page).getByRole('list', { name: 'Conversation' })).toContainText('Deleted it.')
  await noOverflow(page, 'chat receipt')
})
