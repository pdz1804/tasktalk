import { waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { limits } from '../../../src/shared/limits.ts'
import { queryKeys } from '../../../src/web/lib/query.ts'
import {
  failure,
  noContent,
  openSettings,
  section,
  setUpBrowser,
  stubDownloads,
  timedOut,
} from './helpers.tsx'

setUpBrowser()

let restoreDownloads: (() => void) | undefined
afterEach(() => {
  restoreDownloads?.()
  restoreDownloads = undefined
})

const dataSection = () => section('Data')
const fileInput = () => dataSection().getByLabelText('Import file')

const importDoc = {
  formatVersion: 1,
  projects: [{ ref: 1, name: 'Inbox', isInbox: true, createdAt: '2026-01-01T00:00:00.000Z' }],
  labels: [],
  tasks: [],
}

const jsonFile = (name = 'tasks.json', content = JSON.stringify(importDoc)) =>
  new File([content], name, { type: 'application/json' })

function exportResponse(body: string, filename: string, type: string) {
  return new Response(body, {
    headers: {
      'Content-Type': type,
      'Content-Disposition': `attachment; filename="${filename}"`,
      'Cache-Control': 'no-store',
    },
  })
}

describe('data export', () => {
  it('downloads JSON and CSV files with their names from the response', async () => {
    const downloads = stubDownloads()
    restoreDownloads = downloads.restore
    const requested: { format: string | null; keys: string[] }[] = []
    const jsonBody = JSON.stringify({ formatVersion: 1, projects: [], labels: [], tasks: [] })
    const csvBody = 'project,title\r\nInbox,Book flights\r\n'
    const { user, fetch } = await openSettings({
      'GET /api/export': ({ url }) => {
        requested.push({
          format: url.searchParams.get('format'),
          keys: [...url.searchParams.keys()],
        })
        return url.searchParams.get('format') === 'csv'
          ? exportResponse(csvBody, 'tasktalk-tasks.csv', 'text/csv; charset=utf-8')
          : exportResponse(jsonBody, 'tasktalk-export.json', 'application/json; charset=utf-8')
      },
    })

    await user.click(dataSection().getByRole('button', { name: 'Export JSON' }))
    await waitFor(() => expect(downloads.saved).toHaveLength(1))
    expect(downloads.saved[0]).toEqual({ href: 'blob:mock-url', download: 'tasktalk-export.json' })
    expect(await downloads.blobs[0]!.text()).toBe(jsonBody)
    await waitFor(() => expect(downloads.revokedAfterMicrotasks).toEqual([0]))
    await waitFor(() => expect(downloads.revokeObjectURL).toHaveBeenCalledWith('blob:mock-url'))

    await user.click(dataSection().getByRole('button', { name: 'Export CSV' }))
    await waitFor(() => expect(downloads.saved).toHaveLength(2))
    expect(downloads.saved[1]).toEqual({ href: 'blob:mock-url', download: 'tasktalk-tasks.csv' })
    expect(await downloads.blobs[1]!.text()).toBe(csvBody)

    expect(requested).toEqual([
      { format: 'json', keys: ['format'] },
      { format: 'csv', keys: ['format'] },
    ])
    expect(
      fetch.calls.filter((call) => call.method === 'GET' && call.path === '/api/export'),
    ).toHaveLength(2)
    expect(JSON.stringify(fetch.calls.map((call) => call.path))).not.toMatch(/password|secret/)
  })

  it('offers Try again when an export times out and retries the read', async () => {
    const downloads = stubDownloads()
    restoreDownloads = downloads.restore
    let calls = 0
    const { user } = await openSettings({
      'GET /api/export': () => {
        calls += 1
        if (calls === 1) return timedOut()
        return exportResponse('[]', 'tasktalk-export.json', 'application/json')
      },
    })
    await user.click(dataSection().getByRole('button', { name: 'Export JSON' }))
    expect(await dataSection().findByRole('alert')).toHaveTextContent(/export took too long/i)
    expect(downloads.saved).toEqual([])

    await user.click(dataSection().getByRole('button', { name: 'Try again' }))
    await waitFor(() => expect(downloads.saved).toHaveLength(1))
    expect(calls).toBe(2)
    expect(dataSection().queryByRole('alert')).not.toBeInTheDocument()
  })

  it('mentions when a JSON export is larger than the import cap', async () => {
    const downloads = stubDownloads()
    restoreDownloads = downloads.restore
    const large = 'x'.repeat(limits.importBytes + 1)
    const { user } = await openSettings({
      'GET /api/export': () => exportResponse(large, 'tasktalk-export.json', 'application/json'),
    })
    await user.click(dataSection().getByRole('button', { name: 'Export JSON' }))
    expect(await dataSection().findByRole('status')).toHaveTextContent(/larger than the 1 MiB/i)
    expect(downloads.saved).toHaveLength(1)
  })
})

describe('data import', () => {
  it('shows the mapping rules, imports a chosen JSON file and reports the mapping result', async () => {
    const { user, fetch, queryClient } = await openSettings({
      'POST /api/import': noContent,
    })
    const key = queryKeys.tasks.list({ view: 'inbox' })
    queryClient.setQueryData(key, [])
    expect(dataSection().getByText(/matched by name ignoring case/i)).toBeInTheDocument()

    await user.upload(fileInput(), jsonFile())
    expect(await dataSection().findByText('Selected: tasks.json')).toBeInTheDocument()
    await user.click(dataSection().getByRole('button', { name: 'Import' }))

    const result = await dataSection().findByText('Import complete.')
    expect(result.parentElement!).toHaveTextContent(/Inbox was matched to your existing Inbox/i)
    expect(result.parentElement!).toHaveTextContent(/ignoring case/i)
    expect(result.parentElement!).toHaveTextContent(/fresh ids/i)
    expect(result.parentElement!).toHaveTextContent(/checklist state/i)

    const post = fetch.calls.find((call) => call.method === 'POST')
    expect(post?.path).toBe('/api/import')
    expect(post?.headers.get('Content-Type')).toBe('application/json')
    expect(post?.body).toEqual(importDoc)
    expect(queryClient.getQueryState(key)?.isInvalidated).toBe(true)
    expect(dataSection().queryByText(/Selected:/)).not.toBeInTheDocument()
  })

  it('names the collection and row for import errors', async () => {
    const invalid = failure(400, 'VALIDATION_ERROR', 'The import file is not valid.', {
      'tasks.3.title': 'Too long',
      'tasks.2': 'Duplicate task',
      projects: 'Project limit exceeded.',
      file: 'Unsupported format version.',
    })
    const { user } = await openSettings({ 'POST /api/import': invalid })
    await user.upload(fileInput(), jsonFile())
    await user.click(dataSection().getByRole('button', { name: 'Import' }))

    const alert = await dataSection().findByRole('alert')
    expect(alert).toHaveTextContent('The import file is not valid.')
    const items = within(within(alert).getByRole('list', { name: 'Import errors' })).getAllByRole(
      'listitem',
    )
    expect(items.map((item) => item.textContent)).toEqual([
      'tasks row 3 (title): Too long',
      'tasks row 2: Duplicate task',
      'projects: Project limit exceeded.',
      'File: Unsupported format version.',
    ])
  })

  it('refuses an oversized file before reading it and shows the 1 MiB limit', async () => {
    const { user, fetch } = await openSettings()
    const big = new File([new Uint8Array(limits.importBytes + 1)], 'big.json', {
      type: 'application/json',
    })
    await user.upload(fileInput(), big)

    const alert = await dataSection().findByRole('alert')
    expect(alert).toHaveTextContent(/over the 1 MiB/i)
    expect(alert).toHaveTextContent(/Choose a smaller JSON file/i)
    expect(dataSection().getByRole('button', { name: 'Import' })).toBeDisabled()
    expect(fetch.calls.filter((call) => call.method === 'POST')).toEqual([])
  })

  it('shows the same limit when the server refuses a file as too large', async () => {
    const tooLarge = failure(413, 'PAYLOAD_TOO_LARGE', 'That request is too large.')
    const { user, fetch } = await openSettings({ 'POST /api/import': tooLarge })
    await user.upload(fileInput(), jsonFile())
    await user.click(dataSection().getByRole('button', { name: 'Import' }))

    const alert = await dataSection().findByRole('alert')
    expect(alert).toHaveTextContent(/over the 1 MiB/i)
    expect(fetch.calls.filter((call) => call.method === 'POST')).toHaveLength(1)
  })

  it('checks account data after a timeout and only offers upload again after the check', async () => {
    let posts = 0
    const { user, fetch } = await openSettings({
      'GET /api/export': () =>
        Response.json({
          formatVersion: 1,
          projects: [{ ref: 1 }, { ref: 2 }],
          labels: [{ ref: 1 }],
          tasks: [{ ref: 1 }, { ref: 2 }, { ref: 3 }],
        }),
      'POST /api/import': () => {
        posts += 1
        return posts === 1 ? timedOut() : noContent()
      },
    })
    await user.upload(fileInput(), jsonFile())
    await user.click(dataSection().getByRole('button', { name: 'Import' }))

    expect(await dataSection().findByRole('alert')).toHaveTextContent(
      /do not know whether your file was imported/i,
    )
    expect(dataSection().getByText('Selected: tasks.json')).toBeInTheDocument()
    expect(dataSection().queryByRole('button', { name: 'Upload again' })).not.toBeInTheDocument()
    expect(dataSection().queryByRole('button', { name: 'Import' })).not.toBeInTheDocument()
    expect(posts).toBe(1)

    await user.click(dataSection().getByRole('button', { name: 'Try again' }))
    expect(await dataSection().findByText(/3 tasks, 2 projects and 1 label/i)).toBeInTheDocument()
    expect(fetch.calls.some((call) => call.path === '/api/export')).toBe(true)
    expect(posts).toBe(1)

    await user.click(dataSection().getByRole('button', { name: 'Upload again' }))
    expect(await dataSection().findByText('Import complete.')).toBeInTheDocument()
    expect(posts).toBe(2)
  })

  it('keeps Try again available when checking account data after a timeout fails', async () => {
    let exportChecks = 0
    const { user, fetch } = await openSettings({
      'GET /api/export': () => {
        exportChecks += 1
        if (exportChecks === 1) return timedOut()
        return Response.json(importDoc)
      },
      'POST /api/import': timedOut,
    })
    await user.upload(fileInput(), jsonFile())
    await user.click(dataSection().getByRole('button', { name: 'Import' }))
    await dataSection().findByRole('alert')
    await user.click(dataSection().getByRole('button', { name: 'Try again' }))

    expect(
      await dataSection().findByText(
        /Could not check your account data: the request took too long/i,
      ),
    ).toBeInTheDocument()
    expect(fetch.calls.filter((call) => call.method === 'POST')).toHaveLength(1)
    expect(dataSection().getByRole('button', { name: 'Try again' })).toBeEnabled()

    await user.click(dataSection().getByRole('button', { name: 'Try again' }))
    expect(await dataSection().findByRole('button', { name: 'Upload again' })).toBeInTheDocument()
    expect(exportChecks).toBe(2)
  })

  it('enables Import once a valid file is chosen without sending it automatically', async () => {
    const { user, fetch } = await openSettings({ 'POST /api/import': noContent })
    await user.upload(fileInput(), jsonFile())
    expect(dataSection().getByRole('button', { name: 'Import' })).toBeEnabled()
    expect(fetch.calls.filter((call) => call.method === 'POST')).toEqual([])
  })
})
