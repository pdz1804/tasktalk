import { useQueryClient } from '@tanstack/react-query'
import { CircleAlert } from 'lucide-react'
import { useRef, useState } from 'react'
import type { ChangeEvent } from 'react'
import { limits } from '../../../shared/limits.ts'
import { Button } from '../../components/ui/button.tsx'
import { Input } from '../../components/ui/input.tsx'
import { ApiError, apiFetch, apiSend, toApiError } from '../../lib/api.ts'
import { invalidateAll } from '../../lib/query.ts'
import { describeImportFields, isTimeout, messageOf } from './errors.ts'
import type { ImportErrorRow } from './errors.ts'
import { SettingsSection } from './section.tsx'

type ExportFormat = 'json' | 'csv'

const exportFiles: Record<ExportFormat, string> = {
  json: 'tasktalk-export.json',
  csv: 'tasktalk-tasks.csv',
}

function filenameOf(response: Response, fallback: string): string {
  const header = response.headers.get('Content-Disposition') ?? ''
  const match = /filename="([^"]+)"/i.exec(header) ?? /filename=([^;]+)/i.exec(header)
  return match?.[1]?.trim() ?? fallback
}

function save(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.append(link)
  link.click()
  link.remove()
  // The browser starts reading the blob URL after click returns, so revoking in the same tick can
  // cancel the download.
  setTimeout(() => URL.revokeObjectURL(url), 0)
}

const oversizedMessage = (size?: number) =>
  `${size === undefined ? 'That file' : `That file (${size.toLocaleString()} bytes)`} is over the 1 MiB (${limits.importBytes.toLocaleString()} bytes) limit for one import. Choose a smaller JSON file.`

interface AccountData {
  tasks: number
  projects: number
  labels: number
}

const countOf = (value: number, singular: string) =>
  `${value} ${value === 1 ? singular : `${singular}s`}`

export function DataSection() {
  const queryClient = useQueryClient()
  const fileInput = useRef<HTMLInputElement>(null)
  const [busyExport, setBusyExport] = useState<ExportFormat | null>(null)
  const [exportFailure, setExportFailure] = useState<{
    format: ExportFormat
    message: string
  } | null>(null)
  const [exportNotice, setExportNotice] = useState<string | undefined>()
  const [file, setFile] = useState<File | null>(null)
  const [sendingImport, setSendingImport] = useState(false)
  const [importError, setImportError] = useState<{
    message: string
    rows?: ImportErrorRow[]
  } | null>(null)
  const [imported, setImported] = useState(false)
  const [importUnknown, setImportUnknown] = useState(false)
  const [checkError, setCheckError] = useState<string | undefined>()
  const [checkingImport, setCheckingImport] = useState(false)
  const [accountData, setAccountData] = useState<AccountData | null>(null)
  const [canUploadAgain, setCanUploadAgain] = useState(false)

  async function exportData(format: ExportFormat) {
    if (busyExport !== null) return
    setBusyExport(format)
    setExportFailure(null)
    setExportNotice(undefined)
    try {
      const response = await apiSend(`/api/export?format=${format}`, { method: 'GET' })
      if (!response.ok) throw await toApiError(response)
      const blob = await response.blob()
      save(blob, filenameOf(response, exportFiles[format]))
      if (format === 'json' && blob.size > limits.importBytes) {
        setExportNotice(
          `This JSON export is ${blob.size.toLocaleString()} bytes, larger than the 1 MiB (${limits.importBytes.toLocaleString()} bytes) limit for one import. It still downloaded; split or edit it before importing.`,
        )
      }
    } catch (error) {
      setExportFailure({
        format,
        message: isTimeout(error) ? 'The export took too long. Try again.' : messageOf(error),
      })
    } finally {
      setBusyExport(null)
    }
  }

  function chooseFile(event: ChangeEvent<HTMLInputElement>) {
    const next = event.target.files?.[0] ?? null
    setFile(next)
    setImported(false)
    setImportUnknown(false)
    setCanUploadAgain(false)
    setAccountData(null)
    setImportError(null)
    setCheckError(undefined)
    if (next && next.size > limits.importBytes) {
      setImportError({ message: oversizedMessage(next.size) })
    }
  }

  async function upload(chosen: File) {
    if (sendingImport) return
    if (chosen.size > limits.importBytes) {
      setImportError({ message: oversizedMessage(chosen.size) })
      setImportUnknown(false)
      setCanUploadAgain(false)
      return
    }
    setSendingImport(true)
    setImported(false)
    setImportError(null)
    setImportUnknown(false)
    setCheckError(undefined)
    setCanUploadAgain(false)
    setAccountData(null)
    let text: string
    try {
      text = await chosen.text()
    } catch {
      setSendingImport(false)
      setImportError({
        message: 'Could not read that file. Choose a JSON file and try again.',
      })
      return
    }
    try {
      const response = await apiSend('/api/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: text,
      })
      if (!response.ok) throw await toApiError(response)
    } catch (error) {
      setSendingImport(false)
      if (isTimeout(error)) {
        setImportUnknown(true)
        return
      }
      if (error instanceof ApiError && error.code === 'PAYLOAD_TOO_LARGE') {
        setImportError({ message: oversizedMessage() })
        return
      }
      if (error instanceof ApiError && error.fields && Object.keys(error.fields).length > 0) {
        setImportError({ message: error.message, rows: describeImportFields(error.fields) })
        return
      }
      setImportError({ message: messageOf(error) })
      return
    }
    setSendingImport(false)
    setImported(true)
    setFile(null)
    if (fileInput.current) fileInput.current.value = ''
    await invalidateAll(queryClient)
  }

  async function checkImport() {
    if (checkingImport) return
    setCheckingImport(true)
    setCheckError(undefined)
    setImportError(null)
    try {
      const data = await apiFetch<{ projects?: unknown; labels?: unknown; tasks?: unknown }>(
        '/export?format=json',
      )
      const count = (value: unknown) => (Array.isArray(value) ? value.length : 0)
      setAccountData({
        tasks: count(data?.tasks),
        projects: count(data?.projects),
        labels: count(data?.labels),
      })
      setImportUnknown(false)
      setCanUploadAgain(true)
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) return
      setCheckError(
        isTimeout(error)
          ? 'Could not check your account data: the request took too long. Try again.'
          : `Could not check your account data. ${messageOf(error)}`,
      )
    } finally {
      setCheckingImport(false)
    }
  }

  return (
    <SettingsSection
      id="data-heading"
      title="Data"
      description="Export your tasks, projects, labels and checklists, or import a TaskTalk JSON export."
    >
      <div className="flex flex-col gap-3">
        <h3 className="font-display text-lg font-medium">Export</h3>
        <p className="text-fg-muted">
          JSON keeps everything, including checklists and repeat rules. CSV is for spreadsheets.
        </p>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="secondary"
            disabled={busyExport !== null}
            onClick={() => void exportData('json')}
          >
            {busyExport === 'json' ? 'Exporting…' : 'Export JSON'}
          </Button>
          <Button
            variant="secondary"
            disabled={busyExport !== null}
            onClick={() => void exportData('csv')}
          >
            {busyExport === 'csv' ? 'Exporting…' : 'Export CSV'}
          </Button>
        </div>
        {exportFailure && (
          <div className="flex flex-col gap-2">
            <p
              role="alert"
              className="flex items-start gap-2 rounded-control border border-danger bg-danger-soft px-3 py-2 text-danger"
            >
              <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
              {exportFailure.message}
            </p>
            <Button
              type="button"
              variant="secondary"
              className="self-start"
              onClick={() => void exportData(exportFailure.format)}
            >
              Try again
            </Button>
          </div>
        )}
        {exportNotice && (
          <p role="status" className="text-fg-muted">
            {exportNotice}
          </p>
        )}
      </div>

      <div className="mt-6 flex flex-col gap-3">
        <h3 className="font-display text-lg font-medium">Import</h3>
        <p className="text-fg-muted">
          Choose a TaskTalk JSON export (format version 1) up to 1 MiB. Inbox is matched to your
          existing Inbox; projects and labels are matched by name ignoring case, and unmatched ones
          are added. Tasks and checklist items get fresh ids while state, timestamps and checklist
          state are kept.
        </p>
        <div className="flex max-w-md flex-col gap-1.5">
          <label htmlFor="import-file" className="font-display text-base font-medium">
            Import file
          </label>
          <Input
            ref={fileInput}
            id="import-file"
            type="file"
            accept=".json,application/json"
            aria-describedby="import-file-hint"
            disabled={sendingImport}
            onChange={chooseFile}
          />
          <p id="import-file-hint" className="text-fg-muted">
            JSON files only, at most 1 MiB.
          </p>
          {file && <p className="text-fg-muted">Selected: {file.name}</p>}
        </div>
        {importError && (
          <div
            role="alert"
            className="flex flex-col gap-1 rounded-control border border-danger bg-danger-soft px-3 py-2 text-danger"
          >
            <p className="flex items-start gap-2">
              <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
              {importError.message}
            </p>
            {importError.rows && (
              <ul aria-label="Import errors" className="list-disc pl-5">
                {importError.rows.map((row) => (
                  <li key={row.key}>{row.text}</li>
                ))}
              </ul>
            )}
          </div>
        )}
        {importUnknown && (
          <div className="flex flex-col gap-2">
            <p
              role="alert"
              className="flex items-start gap-2 rounded-control border border-danger bg-danger-soft px-3 py-2 text-danger"
            >
              <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
              The upload took too long. We do not know whether your file was imported. Try again to
              check your account before uploading again.
            </p>
            {checkError && (
              <p role="alert" className="text-danger">
                {checkError}
              </p>
            )}
            <Button
              type="button"
              variant="secondary"
              disabled={checkingImport}
              className="self-start"
              onClick={() => void checkImport()}
            >
              {checkingImport ? 'Checking…' : 'Try again'}
            </Button>
          </div>
        )}
        {canUploadAgain && file && (
          <div className="flex flex-col gap-2">
            {accountData && (
              <p role="status" className="text-fg-muted">
                Your account now has {countOf(accountData.tasks, 'task')},{' '}
                {countOf(accountData.projects, 'project')} and{' '}
                {countOf(accountData.labels, 'label')}. Upload the file again only if these numbers
                do not include it.
              </p>
            )}
            <Button
              variant="primary"
              disabled={sendingImport}
              className="self-start"
              onClick={() => void upload(file)}
            >
              {sendingImport ? 'Importing…' : 'Upload again'}
            </Button>
          </div>
        )}
        {!canUploadAgain && !importUnknown && (
          <Button
            variant="primary"
            disabled={!file || file.size > limits.importBytes || sendingImport || checkingImport}
            className="self-start"
            onClick={() => {
              if (file) void upload(file)
            }}
          >
            {sendingImport ? 'Importing…' : 'Import'}
          </Button>
        )}
        {imported && (
          <div role="status" className="rounded-control border border-accent bg-raised p-3 text-fg">
            <p className="font-medium">Import complete.</p>
            <p className="mt-1 text-fg-muted">
              Inbox was matched to your existing Inbox. Projects and labels were matched by name
              ignoring case, and new ones were added. Tasks and checklist items were added with
              fresh ids, keeping their state, timestamps and checklist state.
            </p>
          </div>
        )}
      </div>
    </SettingsSection>
  )
}
