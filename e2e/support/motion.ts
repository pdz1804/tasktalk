import type { Page } from '@playwright/test'

/**
 * The longest transition or animation of any element or its drawn-on layers, in seconds, as the
 * styles ask for it now.
 */
export function longestMotion(page: Page): Promise<number> {
  return page.evaluate(() => {
    let longest = 0
    for (const element of document.querySelectorAll('*')) {
      for (const pseudo of [null, '::before', '::after']) {
        const style = getComputedStyle(element, pseudo)
        for (const value of `${style.transitionDuration}, ${style.animationDuration}`.split(',')) {
          longest = Math.max(longest, parseFloat(value) || 0)
        }
      }
    }
    return longest
  })
}

interface MotionLog {
  /** The longest animation seen on any frame, in milliseconds. */
  longest: number
  viewTransitions: number
}

/**
 * Looks at every running animation on every frame, view transitions included, and counts the view
 * transitions asked for. Call it once the page is loaded; read it with `motionLog`.
 */
export function watchMotion(page: Page): Promise<void> {
  return page.evaluate(() => {
    const log = { longest: 0, viewTransitions: 0 }
    Object.assign(window, { motionLog: log })
    const start = document.startViewTransition?.bind(document)
    if (start) {
      document.startViewTransition = (update) => {
        log.viewTransitions++
        return start(update)
      }
    }
    const frame = () => {
      for (const animation of document.getAnimations()) {
        const duration = Number(animation.effect?.getComputedTiming().duration) || 0
        log.longest = Math.max(log.longest, duration)
      }
      requestAnimationFrame(frame)
    }
    frame()
  })
}

export const motionLog = (page: Page) =>
  page.evaluate(() => (window as unknown as { motionLog: MotionLog }).motionLog)

/** Where the left edge of a panel is on every frame for a second and a half around `act`. */
export async function positionsWhile(
  page: Page,
  id: string,
  act: () => Promise<void>,
): Promise<number[]> {
  await page.evaluate((id) => {
    const panel = document.getElementById(id)!
    const positions: number[] = []
    const sampled = new Promise<number[]>((resolve) => {
      const start = performance.now()
      const frame = () => {
        positions.push(panel.getBoundingClientRect().x)
        if (performance.now() - start < 1500) requestAnimationFrame(frame)
        else resolve(positions)
      }
      frame()
    })
    Object.assign(window, { sampled })
  }, id)
  await act()
  return page.evaluate(() => (window as unknown as { sampled: Promise<number[]> }).sampled)
}

/** The different places a panel was seen in between the two ends of its way. */
export function placesBetween(positions: number[]): number {
  const [first, last] = [positions[0]!, positions.at(-1)!]
  const [low, high] = [Math.min(first, last), Math.max(first, last)]
  const between = positions.filter((x) => x > low + 1 && x < high - 1)
  return new Set(between.map((x) => Math.round(x))).size
}
