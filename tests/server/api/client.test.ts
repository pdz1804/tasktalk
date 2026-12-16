import { DefaultChatTransport } from 'ai'
import { hc } from 'hono/client'
import { afterEach, describe, expect, it } from 'vitest'
import { mockScripts, scriptMessage } from '../../../src/server/ai/index.ts'
import type { AppType } from '../../../src/server/app.ts'
import { createApi } from '../../../src/web/lib/api.ts'
import { closeDatabase } from '../../helpers/db.ts'
import { userMessage } from '../ai/helpers.ts'
import { ORIGIN, TODAY, setup, signUp } from './helpers.ts'

let t: ReturnType<typeof setup>

afterEach(() => closeDatabase(t.database))

describe('the typed client of AppType', () => {
  // The type check of this file is half of the test: a route missing from AppType does not compile.
  it('calls the routes the way the web app does', async () => {
    t = setup()
    const { cookie } = await signUp(t.app, 'ann@example.com')
    const { api } = hc<AppType>(ORIGIN, {
      headers: { Cookie: cookie, Origin: ORIGIN, Host: new URL(ORIGIN).host },
      fetch: (input: RequestInfo | URL, init?: RequestInit) => t.app.request(input, init),
    })

    const project = await (await api.projects.$post({ json: { name: 'Home' } })).json()
    await api.projects[':id'].$patch({ param: { id: project.id }, json: { name: 'House' } })
    const task = await (
      await api.tasks.$post({ json: { title: 'Sweep', projectId: project.id, labels: ['a'] } })
    ).json()
    await api.tasks[':id'].$patch({ param: { id: task.id }, json: { dueDate: TODAY } })

    const listed = await (await api.tasks.$get({ query: { today: TODAY, view: 'today' } })).json()
    expect(listed.map((item) => [item.title, item.projectName])).toEqual([['Sweep', 'House']])
    const counts = await (await api.tasks.counts.$get({ query: { today: TODAY } })).json()
    expect(counts.today).toBe(1)

    await api.tasks[':id'].complete.$post({ param: { id: task.id } })
    await api.tasks[':id'].reopen.$post({ param: { id: task.id } })
    const [label] = await (await api.labels.$get()).json()
    await api.labels[':id'].$delete({ param: { id: label!.id } })
    await api.tasks[':id'].$delete({ param: { id: task.id } })
    await api.projects[':id'].$delete({ param: { id: project.id } })
    expect(await (await api.projects.$get()).json()).toHaveLength(1)
    expect((await (await api.chat.status.$get()).json()).configured).toBe(false)
    expect(t.logged).toEqual([])
  })

  // The server refuses a body that is not declared as JSON, so each way the web app sends one
  // has to declare it.
  it('declares JSON from apiFetch and from the chat transport', async () => {
    t = setup({ AI_PROVIDER: 'mock' })
    const { cookie } = await signUp(t.app, 'ann@example.com')
    const inBrowser = (input: RequestInfo | URL, init?: RequestInit) => {
      const headers = new Headers(init?.headers)
      headers.set('Cookie', cookie)
      headers.set('Origin', ORIGIN)
      headers.set('Host', new URL(ORIGIN).host)
      return Promise.resolve(t.app.request(String(input), { ...init, headers }))
    }

    const { apiFetch } = createApi({ fetch: inBrowser })
    const project = await apiFetch('/projects', { method: 'POST', json: { name: 'Home' } })
    expect(project).toMatchObject({ name: 'Home' })

    const transport = new DefaultChatTransport({
      api: '/api/chat',
      fetch: inBrowser as typeof fetch,
      body: () => ({ today: TODAY }),
    })
    const stream = await transport.sendMessages({
      trigger: 'submit-message',
      chatId: 'chat',
      messageId: undefined,
      messages: [userMessage(scriptMessage(mockScripts.greeting))],
      abortSignal: undefined,
    })
    const types: string[] = []
    for await (const chunk of stream) types.push(chunk.type)
    expect(types).toContain('text-delta')
    expect(t.logged).toEqual([])
  })
})
