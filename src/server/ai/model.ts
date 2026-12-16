import { createOpenAI } from '@ai-sdk/openai'
import { createOpenAICompatible } from '@ai-sdk/openai-compatible'
import type { Config } from '../config.ts'
import { createMockModel } from './mock-model.ts'
import type { ChatModel, GetModel } from './model-types.ts'

/**
 * Builds the factory that hands the chat its model.
 *
 * - The scripted model only when the configuration says so (`AI_PROVIDER=mock` under
 *   `NODE_ENV=test`; that rule lives in `loadConfig`, not here).
 * - Otherwise a model needs `AI_API_KEY`. With `AI_BASE_URL` set it is an OpenAI-compatible
 *   service, without it OpenAI itself.
 * - With neither, undefined: the chat reports that no model is configured.
 */
export function createModelFactory(config: Config): GetModel {
  const { apiKey, model, baseUrl, mock } = config.ai
  let built: ChatModel | undefined

  return () => {
    if (built) return built
    if (mock) {
      built = createMockModel()
    } else if (apiKey !== undefined) {
      built =
        baseUrl === undefined
          ? createOpenAI({ apiKey }).chat(model)
          : createOpenAICompatible({
              name: 'openai-compatible',
              apiKey,
              baseURL: baseUrl,
            }).chatModel(model)
    }
    return built
  }
}
