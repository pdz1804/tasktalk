import type { Page } from '@playwright/test'

/**
 * Keeps the next chat request from reaching the server, so the chat stays as it is while it waits
 * for the first word. Returns the release.
 */
export async function holdChatRequest(page: Page): Promise<() => Promise<void>> {
  let open = () => {}
  const gate = new Promise<void>((resolve) => (open = resolve))
  await page.route('**/api/chat', async (route) => {
    await gate
    await route.continue()
  })
  return async () => {
    open()
    await page.unrouteAll({ behavior: 'wait' })
  }
}

/**
 * Hands the chat each answer up to its first word and keeps the rest back until released, which the
 * scripted model itself never does: it answers without a pause. An answer without words passes as
 * it is. Call it before the page is loaded; returns the release, which holds for later answers too.
 */
export async function holdAnswerAfterFirstWord(page: Page): Promise<() => Promise<void>> {
  await page.addInitScript(() => {
    const send = window.fetch.bind(window)
    const gate = new Promise<void>((resolve) => Object.assign(window, { releaseAnswer: resolve }))
    window.fetch = async (input, init) => {
      const response = await send(input, init)
      const url = input instanceof Request ? input.url : String(input)
      if (!url.endsWith('/api/chat')) return response
      const events = (await response.text()).split(/(?<=\n\n)/)
      const word = events.findIndex((event) => event.includes('"text-delta"'))
      const held = word < 0 ? events.length : word + 1
      const encoder = new TextEncoder()
      const body = new ReadableStream({
        async start(controller) {
          controller.enqueue(encoder.encode(events.slice(0, held).join('')))
          if (word >= 0) await gate
          controller.enqueue(encoder.encode(events.slice(held).join('')))
          controller.close()
        },
      })
      return new Response(body, { status: response.status, headers: response.headers })
    }
  })
  return () =>
    page.evaluate(() => (window as unknown as { releaseAnswer: () => void }).releaseAnswer())
}
