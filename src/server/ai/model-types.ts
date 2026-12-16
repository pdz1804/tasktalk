import type { LanguageModel } from 'ai'

/** The model kind this server builds: the current language model interface, never a model id. */
export type ChatModel = Extract<LanguageModel, { specificationVersion: 'v4' }>

/** Builds the model for a request; undefined means no model is configured. */
export type GetModel = () => ChatModel | undefined
