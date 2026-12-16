import { axe } from 'vitest-axe'

/**
 * Runs axe on rendered markup and fails with the rules that were broken. Colour contrast is left to
 * the end-to-end suite: jsdom has no layout or canvas, so axe cannot measure it here.
 */
export async function expectNoViolations(container: Element): Promise<void> {
  const results = await axe(container, { rules: { 'color-contrast': { enabled: false } } })
  if (results.violations.length > 0) {
    const lines = results.violations.map((v) => `${v.id}: ${v.help} (${v.nodes.length} node(s))`)
    throw new Error(`axe found ${results.violations.length} violation(s):\n${lines.join('\n')}`)
  }
}
