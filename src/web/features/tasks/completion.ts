const LONGEST_MS = 250
const LONGEST_HOLD_MS = 2_000

/** How long a completed row stays to be seen: the motion token, or nothing without motion. */
export function completionMs(reducedMotion: boolean): number {
  if (reducedMotion) return 0
  const token = getComputedStyle(document.documentElement).getPropertyValue('--dur-done').trim()
  const length = Number.parseFloat(token)
  if (Number.isNaN(length)) return 0
  // A build may rewrite 250ms as .25s.
  return Math.min(token.endsWith('ms') ? length : length * 1000, LONGEST_MS)
}

// Shared by every row: a refresh for one completion must not cut short the motion of another, or
// read the list while the server still has another one open.
let motionEnds = 0
const unanswered = new Set<Promise<void>>()

export function startCompletion(reducedMotion: boolean): void {
  motionEnds = Math.max(motionEnds, performance.now() + completionMs(reducedMotion))
}

/**
 * Holds the lists back until the server has answered, whether it accepts or refuses, but not for
 * longer than the limit: a request that never answers must not keep other rows locked.
 */
export function trackCompletion(request: Promise<unknown>): void {
  const held = new Promise<void>((release) => {
    const limit = setTimeout(release, LONGEST_HOLD_MS)
    const answered = () => {
      clearTimeout(limit)
      release()
    }
    void request.then(answered, answered)
  })
  unanswered.add(held)
  void held.then(() => unanswered.delete(held))
}

/** Resolves once no completion is moving or unanswered, so the lists can be asked again. */
export async function completionsSeen(): Promise<void> {
  for (;;) {
    const left = motionEnds - performance.now()
    if (left > 0) await new Promise((resolve) => setTimeout(resolve, left))
    else if (unanswered.size > 0) await Promise.all(unanswered)
    else return
  }
}
