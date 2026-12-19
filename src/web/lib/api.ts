import { hc } from 'hono/client'
import type { AppType } from '../../server/app.ts'
import { localDate } from '../../shared/dates.ts'
import type { ErrorBody, ErrorCode, FieldErrors } from '../../shared/errors.ts'

/**
 * The browser's calendar day as the `today` the server asks for: a query parameter on `/tasks` and
 * `/tasks/counts` and a field in the chat body. Spread it in: `{ query: { ...todayParam() } }`.
 */
export function todayParam(): { today: string } {
  return { today: localDate() }
}

/** What a failed call becomes: one shape for every error body, status and lost connection. */
export class ApiError extends Error {
  readonly status: number
  readonly code: ErrorCode | 'NETWORK' | 'UNKNOWN' | 'TIMEOUT'
  readonly fields: FieldErrors | undefined

  constructor(
    status: number,
    code: ApiError['code'],
    message: string,
    fields?: FieldErrors | undefined,
  ) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
    this.fields = fields
  }
}

const UNREACHABLE = 'Could not reach the server. Check your connection and try again.'

/**
 * A piece of the app that is loaded when needed did not arrive. The browser remembers a failed
 * `import()`, so only a reload of the page fetches it again.
 */
export class ChunkError extends ApiError {
  constructor() {
    super(0, 'NETWORK', UNREACHABLE)
  }
}

/** Wraps an `import()`, so that failing to load reads like any other lost connection. */
export function loadPart<T>(part: Promise<T>): Promise<T> {
  return part.catch(() => {
    throw new ChunkError()
  })
}

/** Fetches a part before it is asked for. A failure is left for whoever needs the part to report. */
export function prefetchWhenIdle(load: () => Promise<unknown>): void {
  const run = () => void load().catch(() => {})
  if (typeof requestIdleCallback === 'function') requestIdleCallback(run)
  else setTimeout(run, 2000)
}

export interface ApiOptions {
  /** The network call; tests pass their own. */
  fetch?: typeof fetch
  /**
   * Called once for every answer that says the session is gone. A sign-in that is refused
   * (`INVALID_CREDENTIALS`) is not that: it reaches the form that sent it.
   */
  onUnauthenticated?: () => void
}

export const CLIENT_DEADLINE_MS = 15_000

function isChatStream(input: RequestInfo | URL): boolean {
  const raw =
    typeof input === 'string' ? input : input instanceof Request ? input.url : input.toString()
  try {
    return new URL(raw, 'http://localhost').pathname === '/api/chat'
  } catch {
    return raw === '/api/chat'
  }
}

async function readBodyBeforeDeadline(
  response: Response,
  deadline: number,
  signal: AbortSignal,
): Promise<ArrayBuffer> {
  if (!response.body) return response.arrayBuffer()
  const reader = response.body.getReader()
  let timer: ReturnType<typeof setTimeout> | undefined
  let onAbort: (() => void) | undefined
  try {
    return await new Promise<ArrayBuffer>((resolve, reject) => {
      const chunks: Uint8Array[] = []
      let size = 0
      const fail = (reason: unknown) => {
        void reader.cancel().catch(() => {})
        reject(reason)
      }
      onAbort = () => fail(new DOMException('Aborted', 'AbortError'))
      if (signal.aborted) {
        onAbort()
        return
      }
      signal.addEventListener('abort', onAbort, { once: true })
      timer = setTimeout(
        () => fail(new ApiError(0, 'TIMEOUT', 'The request took too long. Try again.')),
        deadline,
      )
      const read = (): void => {
        void reader.read().then(({ done, value }) => {
          if (done) {
            const body = new Uint8Array(size)
            let offset = 0
            for (const chunk of chunks) {
              body.set(chunk, offset)
              offset += chunk.byteLength
            }
            resolve(body.buffer)
            return
          }
          chunks.push(value)
          size += value.byteLength
          read()
        }, reject)
      }
      read()
    })
  } finally {
    if (timer !== undefined) clearTimeout(timer)
    if (onAbort) signal.removeEventListener('abort', onAbort)
    reader.releaseLock()
  }
}

// The same codes and shape as `errorBodySchema`, checked by hand: the 401 guard must never wait for
// a part of the app to load. The type makes a new code fail the typecheck until it is listed here.
const knownCodes: Record<ErrorCode, true> = {
  VALIDATION_ERROR: true,
  UNAUTHENTICATED: true,
  INVALID_CREDENTIALS: true,
  FORBIDDEN_ORIGIN: true,
  PROTECTED: true,
  NOT_FOUND: true,
  EMAIL_TAKEN: true,
  LIMIT_REACHED: true,
  CONFLICT: true,
  PAYLOAD_TOO_LARGE: true,
  RATE_LIMITED: true,
  INTERNAL: true,
  MODEL_ERROR: true,
  MODEL_NOT_CONFIGURED: true,
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

function isErrorBody(body: unknown): body is ErrorBody {
  if (!isRecord(body) || !isRecord(body.error)) return false
  const { code, message, fields } = body.error
  return (
    typeof code === 'string' &&
    Object.hasOwn(knownCodes, code) &&
    typeof message === 'string' &&
    (fields === undefined ||
      (isRecord(fields) && Object.values(fields).every((value) => typeof value === 'string')))
  )
}

export interface JsonRequest extends Omit<RequestInit, 'body'> {
  json?: unknown
}

async function readErrorBody(response: Response): Promise<ErrorBody | undefined> {
  try {
    const body: unknown = await response.clone().json()
    return isErrorBody(body) ? body : undefined
  } catch {
    return undefined
  }
}

/** Turns a failed response into an `ApiError`, using the server's error body when it sent one. */
export async function toApiError(response: Response): Promise<ApiError> {
  const body = await readErrorBody(response)
  if (body) {
    const { code, message, fields } = body.error
    return new ApiError(response.status, code, message, fields)
  }
  return new ApiError(response.status, 'UNKNOWN', `The request failed (${response.status}).`)
}

export function createApi(options: ApiOptions = {}) {
  const baseFetch = options.fetch ?? ((...args: Parameters<typeof fetch>) => fetch(...args))

  /**
   * The one place a call leaves the browser: reports a lost session and maps a lost network. The
   * typed client and `apiFetch` go through it, and so can anything that takes a `fetch` option
   * (the chat's `useChat`), so a 401 anywhere leads to sign-in.
   */
  const send: typeof fetch = async (input, init) => {
    const isChat = isChatStream(input)
    const callerSignal = init?.signal ?? (input instanceof Request ? input.signal : undefined)
    const controller = isChat ? undefined : new AbortController()
    const startedAt = Date.now()
    let callerAborted = false
    const abort = () => {
      callerAborted = true
      controller?.abort()
    }
    callerSignal?.addEventListener('abort', abort, { once: true })
    if (callerSignal?.aborted) abort()
    const timeout = controller
      ? setTimeout(() => controller.abort(), CLIENT_DEADLINE_MS)
      : undefined
    let response: Response
    try {
      response = await baseFetch(input, {
        ...init,
        ...(controller ? { signal: controller.signal } : {}),
      })
      const isNullBodyStatus =
        response.status === 204 || response.status === 205 || response.status === 304
      if (controller && !isNullBodyStatus) {
        const remaining = Math.max(0, CLIENT_DEADLINE_MS - (Date.now() - startedAt))
        const body = await readBodyBeforeDeadline(response, remaining, controller.signal)
        response = new Response(body, {
          status: response.status,
          statusText: response.statusText,
          headers: response.headers,
        })
      }
    } catch (error) {
      // A request the caller cancelled is not a network failure.
      if (error instanceof ApiError && error.code === 'TIMEOUT') throw error
      if (callerAborted) throw new DOMException('Aborted', 'AbortError')
      if (controller?.signal.aborted) {
        throw new ApiError(0, 'TIMEOUT', 'The request took too long. Try again.')
      }
      if (error instanceof DOMException && error.name === 'AbortError') throw error
      throw new ApiError(0, 'NETWORK', UNREACHABLE)
    } finally {
      if (timeout !== undefined) clearTimeout(timeout)
      callerSignal?.removeEventListener('abort', abort)
    }
    if (response.status === 401) {
      const body = await readErrorBody(response)
      if (body?.error.code !== 'INVALID_CREDENTIALS') options.onUnauthenticated?.()
    }
    return response
  }

  /** The typed client: every route of the server's `AppType`, with the same date and 401 handling. */
  const client = hc<AppType>('/', { fetch: send })

  /**
   * For a route the typed client does not know yet, such as `/me`. `path` is under `/api`.
   * Resolves with the parsed body (`undefined` for 204) or rejects with an `ApiError`.
   */
  async function apiFetch<T = unknown>(path: string, request: JsonRequest = {}): Promise<T> {
    const { json, headers, ...init } = request
    const merged = new Headers(headers)
    if (json !== undefined) merged.set('Content-Type', 'application/json')
    const response = await send(`/api${path}`, {
      ...init,
      headers: merged,
      ...(json !== undefined ? { body: JSON.stringify(json) } : {}),
    })
    if (!response.ok) throw await toApiError(response)
    if (response.status === 204) return undefined as T
    return (await response.json()) as T
  }

  /** The parsed body of a typed-client call, or an `ApiError` when the answer was a failure. */
  async function unwrap<R extends { ok: boolean; status: number; json(): Promise<unknown> }>(
    response: R,
  ): Promise<Exclude<Awaited<ReturnType<R['json']>>, ErrorBody>> {
    if (!response.ok) throw await toApiError(response as unknown as Response)
    if (response.status === 204) return undefined as never
    return (await response.json()) as never
  }

  return { client, apiFetch, unwrap, send }
}

let unauthenticated: () => void = () => {}

/** The router sets this so a lost session anywhere sends the person to sign in. */
export function setUnauthenticatedHandler(handler: () => void): void {
  unauthenticated = handler
}

export const {
  client: api,
  apiFetch,
  unwrap,
  send: apiSend,
} = createApi({ onUnauthenticated: () => unauthenticated() })
