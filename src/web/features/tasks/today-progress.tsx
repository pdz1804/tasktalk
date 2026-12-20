const SIZE = 40
const RADIUS = 16
const STROKE = 4
const CIRCUMFERENCE = 2 * Math.PI * RADIUS

/** Today's share of finished tasks, measured before any list filter hides some of them. */
export function TodayProgress({ done, total }: { done: number; total: number }) {
  const empty = total === 0
  const ratio = empty ? 0 : Math.min(1, Math.max(0, done / total))
  const offset = CIRCUMFERENCE * (1 - ratio)
  return (
    <div
      role="progressbar"
      aria-label="Today progress"
      aria-valuemin={0}
      aria-valuemax={empty ? 1 : total}
      aria-valuenow={done}
      aria-valuetext={empty ? 'No tasks due or done today' : `${done} of ${total}`}
      className="flex items-center gap-2"
    >
      <svg
        viewBox={`0 0 ${SIZE} ${SIZE}`}
        className="size-10 shrink-0 -rotate-90"
        aria-hidden
        focusable="false"
      >
        <circle
          cx={SIZE / 2}
          cy={SIZE / 2}
          r={RADIUS}
          fill="none"
          strokeWidth={STROKE}
          className="stroke-line"
        />
        <circle
          cx={SIZE / 2}
          cy={SIZE / 2}
          r={RADIUS}
          fill="none"
          strokeWidth={STROKE}
          strokeLinecap="round"
          strokeDasharray={CIRCUMFERENCE}
          strokeDashoffset={offset}
          className="stroke-accent transition-[stroke-dashoffset] duration-(--dur-done) ease-(--ease-settle)"
        />
      </svg>
      {empty ? (
        <span className="text-xs text-fg-muted">No tasks due or done today</span>
      ) : (
        <span className="tabular text-xs text-fg-muted">
          {done} of {total}
        </span>
      )}
    </div>
  )
}
