import { useLayoutEffect, useRef } from 'react'
import type { FocusEvent, RefObject } from 'react'

interface Spot {
  element: HTMLElement
  taskId: string
  control: string
  /** Where the row stood, to pick its neighbour once it has left. */
  index: number
}

const rowsOf = (list: HTMLElement) => [...list.querySelectorAll<HTMLElement>('[data-task]')]

function controlIn(row: HTMLElement, control: string): HTMLElement | null {
  const holder = row.querySelector<HTMLElement>(`[data-control="${control}"]`)
  if (!holder) return null
  return holder.matches('button, input') ? holder : holder.querySelector('button, input')
}

/**
 * A saved change can take the focused control off the page: the row moves to another group, or
 * leaves the view. Focus then goes to the same control of the moved row, else of the row now in its
 * place, else to the heading, never to the body.
 *
 * Spread the result on the element around the rows; a row carries `data-task`, each of its controls
 * sits in or on a `data-control`.
 */
export function useKeepFocus(heading: RefObject<HTMLElement | null>) {
  const list = useRef<HTMLDivElement>(null)
  const spot = useRef<Spot | null>(null)

  useLayoutEffect(() => {
    const last = spot.current
    if (!last || last.element.isConnected || document.activeElement !== document.body) return
    spot.current = null
    const rows = list.current ? rowsOf(list.current) : []
    const row =
      rows.find((each) => each.dataset.task === last.taskId) ??
      rows[Math.min(last.index, rows.length - 1)]
    const target = (row && controlIn(row, last.control)) ?? heading.current
    target?.focus()
  })

  return {
    ref: list,
    onFocus: (event: FocusEvent<HTMLElement>) => {
      const element = event.target
      const row = element.closest<HTMLElement>('[data-task]')
      const control = element.closest<HTMLElement>('[data-control]')?.dataset.control
      // A list box opened from a row is drawn elsewhere; the row's own control stays the spot.
      if (!row || !control || !list.current) return
      const index = rowsOf(list.current).indexOf(row)
      spot.current = { element, taskId: row.dataset.task ?? '', control, index }
    },
    onBlur: (event: FocusEvent<HTMLElement>) => {
      const element = event.target
      if (event.relatedTarget) return
      // Still on the page a moment later: the person left it, so there is nothing to give back.
      queueMicrotask(() => {
        if (element.isConnected && spot.current?.element === element) spot.current = null
      })
    },
  }
}
