import { describe, expect, it } from 'vitest'
import { ConfigError, loadConfig, type Config } from '../../src/server/config.ts'

const secret = 'a-session-secret-of-32-characters!'

function load(env: Record<string, string | undefined>): { config: Config; warnings: string[] } {
  const warnings: string[] = []
  const config = loadConfig(env, { warn: (message) => warnings.push(message) })
  return { config, warnings }
}

describe('defaults', () => {
  it('start with nothing set, as development', () => {
    const { config, warnings } = load({})
    expect(config).toMatchObject({
      nodeEnv: 'development',
      port: 4310,
      databasePath: 'data/app.db',
      appOrigins: [],
      ai: { apiKey: undefined, model: 'gpt-4.1-mini', baseUrl: undefined, mock: false },
    })
    expect(config.sessionSecret).toHaveLength(64)
    expect(warnings).toEqual([
      'SESSION_SECRET is not set: a random one is used, so sign-ins end when the server restarts.',
    ])
  })

  it('treat empty and blank values like unset ones, as a copied .env.example has them', () => {
    const { config } = load({
      PORT: '',
      DATABASE_PATH: '  ',
      APP_ORIGINS: '',
      AI_API_KEY: '',
      AI_MODEL: '',
      AI_BASE_URL: '',
      AI_PROVIDER: '',
      SESSION_SECRET: '',
    })
    expect(config.port).toBe(4310)
    expect(config.databasePath).toBe('data/app.db')
    expect(config.appOrigins).toEqual([])
    expect(config.ai).toEqual({
      apiKey: undefined,
      model: 'gpt-4.1-mini',
      baseUrl: undefined,
      mock: false,
    })
  })

  it('make a different random secret for each load', () => {
    expect(load({}).config.sessionSecret).not.toBe(load({}).config.sessionSecret)
  })
})

describe('session secret', () => {
  it('is required in production, at 32 characters or more', () => {
    expect(() => load({ NODE_ENV: 'production' })).toThrow(ConfigError)
    expect(() => load({ NODE_ENV: 'production', SESSION_SECRET: 'x'.repeat(31) })).toThrow(
      /SESSION_SECRET must be set to 32 characters or more/,
    )
    const { config, warnings } = load({ NODE_ENV: 'production', SESSION_SECRET: 'x'.repeat(32) })
    expect(config.sessionSecret).toBe('x'.repeat(32))
    expect(warnings).toEqual([])
  })

  it('is used as given outside production when long enough', () => {
    const { config, warnings } = load({ SESSION_SECRET: secret })
    expect(config.sessionSecret).toBe(secret)
    expect(warnings).toEqual([])
  })

  it('is replaced with a warning outside production when too short', () => {
    const { config, warnings } = load({ SESSION_SECRET: 'short' })
    expect(config.sessionSecret).not.toBe('short')
    expect(warnings).toHaveLength(1)
    expect(warnings[0]).toMatch(/shorter than 32 characters/)
    expect(warnings[0]).not.toContain('short"')
  })
})

describe('mock model gate', () => {
  it('is on only with AI_PROVIDER=mock and NODE_ENV=test', () => {
    const { config, warnings } = load({ NODE_ENV: 'test', AI_PROVIDER: 'mock' })
    expect(config.ai.mock).toBe(true)
    expect(warnings.filter((w) => w.includes('AI_PROVIDER'))).toEqual([])
  })

  it('is refused in production, whatever else is set', () => {
    expect(() =>
      load({ NODE_ENV: 'production', SESSION_SECRET: secret, AI_PROVIDER: 'mock' }),
    ).toThrow(/AI_PROVIDER=mock is not allowed/)
  })

  it('is ignored with a warning in development', () => {
    const { config, warnings } = load({ NODE_ENV: 'development', AI_PROVIDER: 'mock' })
    expect(config.ai.mock).toBe(false)
    expect(warnings).toContain('AI_PROVIDER=mock is ignored unless NODE_ENV is test.')
  })

  it('is ignored with a warning when NODE_ENV is not set at all', () => {
    const { config, warnings } = load({ AI_PROVIDER: 'mock' })
    expect(config.ai.mock).toBe(false)
    expect(warnings).toContain('AI_PROVIDER=mock is ignored unless NODE_ENV is test.')
  })

  it('stays off in test without the variable', () => {
    expect(load({ NODE_ENV: 'test' }).config.ai.mock).toBe(false)
  })

  it('ignores any other provider name with a warning', () => {
    const { config, warnings } = load({ NODE_ENV: 'test', AI_PROVIDER: 'openai' })
    expect(config.ai.mock).toBe(false)
    expect(warnings).toContain('AI_PROVIDER=openai is ignored: the only value is "mock".')
  })
})

describe('NODE_ENV', () => {
  it('accepts the three names and refuses others', () => {
    expect(load({ NODE_ENV: 'test' }).config.nodeEnv).toBe('test')
    expect(load({ NODE_ENV: 'development' }).config.nodeEnv).toBe('development')
    expect(() => load({ NODE_ENV: 'prod' })).toThrow(/NODE_ENV=prod/)
  })
})

describe('PORT', () => {
  it('is read as a whole number from 1 to 65535', () => {
    expect(load({ PORT: '8080' }).config.port).toBe(8080)
    expect(load({ PORT: '65535' }).config.port).toBe(65535)
  })

  it.each(['0', '65536', '-1', '80.5', 'abc', '4310x', '1e3'])('refuses %s', (value) => {
    expect(() => load({ PORT: value })).toThrow(/PORT=.* must be a whole number from 1 to 65535/)
  })
})

describe('DATABASE_PATH', () => {
  it('is taken as given, trimmed', () => {
    expect(load({ DATABASE_PATH: ' data/other.db ' }).config.databasePath).toBe('data/other.db')
    expect(load({ DATABASE_PATH: ':memory:' }).config.databasePath).toBe(':memory:')
  })
})

describe('APP_ORIGINS', () => {
  it('is a comma list, trimmed, normalised to origins and without repeats', () => {
    const { config } = load({
      APP_ORIGINS:
        ' https://tasks.example.org/ , http://localhost:4311,,https://tasks.example.org/path',
    })
    expect(config.appOrigins).toEqual(['https://tasks.example.org', 'http://localhost:4311'])
  })

  it.each(['not a url', 'ftp://example.org', 'example.org', 'https://ok.example.org,nope'])(
    'refuses %s',
    (value) => {
      expect(() => load({ APP_ORIGINS: value })).toThrow(ConfigError)
    },
  )
})

describe('model settings', () => {
  it('are read when set', () => {
    const { config } = load({
      AI_API_KEY: ' key-for-a-test ',
      AI_MODEL: 'some-model',
      AI_BASE_URL: 'https://models.example.org/v1',
    })
    expect(config.ai).toEqual({
      apiKey: 'key-for-a-test',
      model: 'some-model',
      baseUrl: 'https://models.example.org/v1',
      mock: false,
    })
  })

  it('refuse a base URL that is not http or https', () => {
    expect(() => load({ AI_BASE_URL: 'nonsense' })).toThrow(/AI_BASE_URL/)
    expect(() => load({ AI_BASE_URL: 'file:///etc' })).toThrow(/only http and https/)
  })

  it('never put the key in an error message', () => {
    expect(() => load({ AI_API_KEY: 'key-for-a-test', PORT: 'abc' })).toThrow(
      expect.not.objectContaining({ message: expect.stringContaining('key-for-a-test') }),
    )
  })
})
