import { hc } from 'hono/client'
import type { AppType } from '../../server/app.ts'
import { localDate } from '../../shared/dates.ts'
import { errorBodySchema } from '../../shared/errors.ts'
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
  readonly code: ErrorCode | 'NETWORK' | 'UNKNOWN'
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

export interface ApiOptions {
  /** The network call; tests pass their own. */
  fetch?: typeof fetch
  /**
   * Called once for every answer that says the session is gone. A sign-in that is refused
   * (`INVALID_CREDENTIALS`) is not that: it reaches the form that sent it.
   */
  onUnauthenticated?: () => void
}

export interface JsonRequest extends Omit<RequestInit, 'body'> {
  json?: unknown
}

async function readErrorBody(response: Response): Promise<ErrorBody | undefined> {
  try {
    const parsed = errorBodySchema.safeParse(await response.clone().json())
    return parsed.success ? parsed.data : undefined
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
    let response: Response
    try {
      response = await baseFetch(input, init)
    } catch (error) {
      // A request the caller cancelled is not a network failure.
      if (error instanceof DOMException && error.name === 'AbortError') throw error
      throw new ApiError(
        0,
        'NETWORK',
        'Could not reach the server. Check your connection and try again.',
      )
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
