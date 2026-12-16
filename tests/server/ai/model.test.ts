import { describe, expect, it } from 'vitest'
import { ConfigError, loadConfig } from '../../../src/server/config.ts'
import { createModelFactory } from '../../../src/server/ai/index.ts'

const SECRET = 'x'.repeat(40)

function configFor(env: Record<string, string>) {
  const warnings: string[] = []
  const config = loadConfig({ SESSION_SECRET: SECRET, ...env }, { warn: (m) => warnings.push(m) })
  return { config, warnings }
}

describe('model factory', () => {
  it('has no model without a key', () => {
    const { config } = configFor({ NODE_ENV: 'test' })
    expect(createModelFactory(config)()).toBeUndefined()
  })

  it('builds an OpenAI model from the key and the model name', () => {
    const { config } = configFor({ AI_API_KEY: 'sk-test', AI_MODEL: 'gpt-test' })
    const model = createModelFactory(config)()
    expect(model).toMatchObject({ specificationVersion: 'v4', modelId: 'gpt-test' })
    expect(model?.provider).toContain('openai')
  })

  it('uses the default model name when none is set', () => {
    const { config } = configFor({ AI_API_KEY: 'sk-test' })
    expect(createModelFactory(config)()?.modelId).toBe('gpt-4.1-mini')
  })

  it('builds an OpenAI-compatible model when a base URL is set', () => {
    const { config } = configFor({
      AI_API_KEY: 'sk-test',
      AI_BASE_URL: 'http://localhost:11434/v1',
      AI_MODEL: 'llama-test',
    })
    const model = createModelFactory(config)()
    expect(model).toMatchObject({ specificationVersion: 'v4', modelId: 'llama-test' })
    expect(model?.provider).toContain('openai-compatible')
  })

  it('builds the model once', () => {
    const { config } = configFor({ AI_API_KEY: 'sk-test' })
    const getModel = createModelFactory(config)
    expect(getModel()).toBe(getModel())
  })
})

describe('the mock gate', () => {
  it('gives the scripted model under NODE_ENV=test', () => {
    const { config } = configFor({ NODE_ENV: 'test', AI_PROVIDER: 'mock' })
    expect(createModelFactory(config)()).toMatchObject({ provider: 'mock', modelId: 'scripted' })
  })

  it('prefers the scripted model to a key under test', () => {
    const { config } = configFor({ NODE_ENV: 'test', AI_PROVIDER: 'mock', AI_API_KEY: 'sk-test' })
    expect(createModelFactory(config)()?.provider).toBe('mock')
  })

  it('ignores the mock value in development: no model and a warning', () => {
    const { config, warnings } = configFor({ NODE_ENV: 'development', AI_PROVIDER: 'mock' })
    expect(createModelFactory(config)()).toBeUndefined()
    expect(warnings.join(' ')).toContain('AI_PROVIDER=mock is ignored')
  })

  it('ignores the mock value in development even with a key: the real model is used', () => {
    const { config } = configFor({
      NODE_ENV: 'development',
      AI_PROVIDER: 'mock',
      AI_API_KEY: 'sk-test',
    })
    expect(createModelFactory(config)()?.provider).not.toBe('mock')
  })

  it('refuses to start in production with the mock value', () => {
    expect(() =>
      configFor({ NODE_ENV: 'production', AI_PROVIDER: 'mock', AI_API_KEY: 'sk-test' }),
    ).toThrow(ConfigError)
  })
})
