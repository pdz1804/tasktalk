const LONGEST_MS = 250

/** How long a completed row stays to be seen: the motion token, or nothing without motion. */
export function completionMs(reducedMotion: boolean): number {
  if (reducedMotion) return 0
  const token = getComputedStyle(document.documentElement).getPropertyValue('--dur-done').trim()
  const length = Number.parseFloat(token)
  if (Number.isNaN(length)) return 0
  // A build may rewrite 250ms as .25s.
  return Math.min(token.endsWith('ms') ? length : length * 1000, LONGEST_MS)
}

// Shared by every row: a refresh for one completion must not cut short the motion of another.
let motionEnds = 0

export function startCompletion(reducedMotion: boolean): void {
  motionEnds = Math.max(motionEnds, performance.now() + completionMs(reducedMotion))
}

/** Resolves once no completion is moving, so the lists can be asked again. */
export async function completionsSeen(): Promise<void> {
  let left = motionEnds - performance.now()
  while (left > 0) {
    await new Promise((resolve) => setTimeout(resolve, left))
    left = motionEnds - performance.now()
  }
}
