import { dialogBus } from '../../lib/dialog-bus.ts'

/**
 * A dialog gives focus back to what opened it, which for a delete is leaving the page. Once the
 * dialog is gone and has done that, focus goes to `target` when it was left on nothing or on the
 * control that is leaving.
 */
export function focusAfterDialog(leaving: Element | null, target: () => HTMLElement | null): void {
  const move = () => {
    const active = document.activeElement
    if (active === document.body || active === leaving || !active?.isConnected) target()?.focus()
  }
  const stop = dialogBus.subscribe(() => {
    if (dialogBus.get() !== null) return
    stop()
    // Twice: the dialog gives focus back in a timer it only sets once it has been taken down.
    setTimeout(() => setTimeout(move))
  })
}
