// The names of the scripts the scripted test model can play, kept apart from the model so the
// end-to-end tests can import them without loading the AI SDK.

export const mockScripts = {
  /** Creates two tasks in one step, completes the first, then says what it did. */
  createTwoCompleteOne: 'create-two-complete-one',
  /** Lists the open tasks and says how many there are. */
  list: 'list',
  /** Finds the first open task and asks to delete it; the answer depends on the approval. */
  delete: 'delete',
  /** The provider fails mid-stream. */
  modelError: 'model-error',
  /** A short greeting with no tool call. */
  greeting: 'greeting',
  /** Tries to update the task with the id after the colon. */
  foreignUpdate: 'foreign-update',
  /** Lists every task, so a test can check that another person's tasks are not there. */
  foreignList: 'foreign-list',
} as const

export type MockScriptName = (typeof mockScripts)[keyof typeof mockScripts]

/** The text a test puts at the start of a message to pick a script. */
export function scriptMarker(name: MockScriptName, argument?: string): string {
  return `[script:${argument === undefined ? name : `${name}:${argument}`}]`
}

/** A message that plays `name`, with the rest of the text after the marker. */
export function scriptMessage(name: MockScriptName, argument?: string, text = ''): string {
  return `${scriptMarker(name, argument)} ${text}`.trim()
}

/** The marker at the start of a message, or undefined when there is none. */
export function parseScriptMarker(
  text: string,
): { name: string; argument: string | undefined } | undefined {
  const match = /^\s*\[script:([^\]\s:]+)(?::([^\]\s]+))?\]/.exec(text)
  if (!match?.[1]) return undefined
  return { name: match[1], argument: match[2] }
}
