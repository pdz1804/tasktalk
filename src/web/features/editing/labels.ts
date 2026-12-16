import { labelNameSchema } from '../../../shared/labels.ts'
import { limits } from '../../../shared/limits.ts'

export const sameName = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase()

/**
 * The chosen labels with one more name, spelled as the label that already exists. A blank name and
 * a name already chosen change nothing.
 */
export function addLabel(
  chosen: readonly string[],
  raw: string,
  existing: readonly string[],
): { labels: string[] } | { error: string } {
  if (raw.trim() === '') return { labels: [...chosen] }
  const parsed = labelNameSchema.safeParse(raw)
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Enter a label name.' }
  if (chosen.some((name) => sameName(name, parsed.data))) return { labels: [...chosen] }
  if (chosen.length >= limits.labelsPerTask) {
    return { error: `Use at most ${limits.labelsPerTask} labels.` }
  }
  const known = existing.find((name) => sameName(name, parsed.data))
  return { labels: [...chosen, known ?? parsed.data] }
}
