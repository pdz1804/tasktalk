import { randomBytes } from 'node:crypto'

export const DEFAULT_PORT = 4310
export const DEFAULT_DATABASE_PATH = 'data/app.db'
export const DEFAULT_AI_MODEL = 'gpt-4.1-mini'
export const MIN_SESSION_SECRET_LENGTH = 32

export type NodeEnv = 'development' | 'test' | 'production'

export interface Config {
  nodeEnv: NodeEnv
  port: number
  databasePath: string
  /** Extra origins allowed to make changes, normalised to `scheme://host[:port]`. */
  appOrigins: string[]
  sessionSecret: string
  ai: {
    apiKey: string | undefined
    model: string
    baseUrl: string | undefined
    /**
     * True only when `AI_PROVIDER=mock` and `NODE_ENV=test`. This is the single place that rule
     * lives; the model factory only reads it.
     */
    mock: boolean
  }
}

/** A setting the operator got wrong. The message says which one and how to fix it. */
export class ConfigError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ConfigError'
  }
}

export interface LoadConfigOptions {
  /** Receives each warning. Defaults to `console.warn`. */
  warn?: (message: string) => void
}

export function loadConfig(
  env: Record<string, string | undefined> = process.env,
  { warn = (message) => console.warn(message) }: LoadConfigOptions = {},
): Config {
  const nodeEnv = parseNodeEnv(read(env, 'NODE_ENV'))
  const production = nodeEnv === 'production'

  const provider = read(env, 'AI_PROVIDER')
  let mock = false
  if (provider === 'mock') {
    if (production) {
      throw new ConfigError(
        'AI_PROVIDER=mock is not allowed when NODE_ENV is production: remove it from the environment.',
      )
    }
    mock = nodeEnv === 'test'
    if (!mock) warn('AI_PROVIDER=mock is ignored unless NODE_ENV is test.')
  } else if (provider !== undefined) {
    warn(`AI_PROVIDER=${provider} is ignored: the only value is "mock".`)
  }

  const baseUrl = read(env, 'AI_BASE_URL')
  if (baseUrl !== undefined) parseUrl('AI_BASE_URL', baseUrl)

  return {
    nodeEnv,
    port: parsePort(read(env, 'PORT')),
    databasePath: read(env, 'DATABASE_PATH') ?? DEFAULT_DATABASE_PATH,
    appOrigins: parseOrigins(read(env, 'APP_ORIGINS')),
    sessionSecret: parseSessionSecret(read(env, 'SESSION_SECRET'), production, warn),
    ai: {
      apiKey: read(env, 'AI_API_KEY'),
      model: read(env, 'AI_MODEL') ?? DEFAULT_AI_MODEL,
      baseUrl,
      mock,
    },
  }
}

/** Trimmed value of a variable; an empty or blank one counts as not set. */
function read(env: Record<string, string | undefined>, name: string): string | undefined {
  const value = env[name]?.trim()
  return value ? value : undefined
}

function parseNodeEnv(value: string | undefined): NodeEnv {
  if (value === undefined) return 'development'
  if (value === 'development' || value === 'test' || value === 'production') return value
  throw new ConfigError(`NODE_ENV=${value} is not one of development, test or production.`)
}

function parsePort(value: string | undefined): number {
  if (value === undefined) return DEFAULT_PORT
  const port = Number(value)
  if (!/^\d+$/.test(value) || port < 1 || port > 65535) {
    throw new ConfigError(`PORT=${value} must be a whole number from 1 to 65535.`)
  }
  return port
}

function parseSessionSecret(
  value: string | undefined,
  production: boolean,
  warn: (message: string) => void,
): string {
  if (value !== undefined && value.length >= MIN_SESSION_SECRET_LENGTH) return value
  if (production) {
    throw new ConfigError(
      `SESSION_SECRET must be set to ${MIN_SESSION_SECRET_LENGTH} characters or more when NODE_ENV is production.`,
    )
  }
  if (value !== undefined) {
    warn(
      `SESSION_SECRET is shorter than ${MIN_SESSION_SECRET_LENGTH} characters: a random one is used for this run.`,
    )
  } else {
    warn(
      'SESSION_SECRET is not set: a random one is used, so sign-ins end when the server restarts.',
    )
  }
  return randomBytes(32).toString('hex')
}

function parseOrigins(value: string | undefined): string[] {
  if (value === undefined) return []
  const origins = value
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean)
    .map((item) => parseUrl('APP_ORIGINS', item).origin)
  return [...new Set(origins)]
}

function parseUrl(name: string, value: string): URL {
  let url: URL
  try {
    url = new URL(value)
  } catch {
    throw new ConfigError(
      `${name} contains "${value}", which is not a URL such as https://example.org.`,
    )
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new ConfigError(`${name} contains "${value}": only http and https are allowed.`)
  }
  return url
}
