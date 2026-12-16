import { toast } from 'sonner'
import { t } from '@/shared/lib/i18n'
import { toastError } from '@/shared/lib/errors'

const DEFAULT_UNDO_WINDOW_MS = 5000

const isTypingTarget = (target: EventTarget | null): boolean =>
  target instanceof HTMLElement && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))

let activeCleanup: (() => void) | null = null

export interface ShowUndoToastOptions {
  message: string
  onUndo: () => Promise<unknown> | unknown
  durationMs?: number
}

/**
 * Shows a toast with an "Undo" action and binds Ctrl+Z / Cmd+Z while the toast is active
 * (ignored when focus is inside an input, textarea, select, or contenteditable element).
 */
export function showUndoToast({ message, onUndo, durationMs = DEFAULT_UNDO_WINDOW_MS }: ShowUndoToastOptions): string | number {
  activeCleanup?.()

  let settled = false
  let timer: ReturnType<typeof setTimeout> | null = null
  let toastId: string | number = ''

  const cleanup = () => {
    if (timer !== null) {
      clearTimeout(timer)
      timer = null
    }
    window.removeEventListener('keydown', onKeyDown)
    if (activeCleanup === cleanup) activeCleanup = null
  }

  const runUndo = () => {
    if (settled) return
    settled = true
    cleanup()
    Promise.resolve(onUndo()).then(
      () => toast(t('common:undo.done')),
      (err: unknown) => toastError(err, t('common:undo.failed')),
    )
  }

  const onKeyDown = (e: KeyboardEvent) => {
    if (settled || isTypingTarget(e.target)) return
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'z') {
      e.preventDefault()
      toast.dismiss(toastId)
      runUndo()
    }
  }

  activeCleanup = cleanup
  window.addEventListener('keydown', onKeyDown)
  timer = setTimeout(cleanup, durationMs)

  toastId = toast.success(message, {
    duration: durationMs,
    action: {
      label: t('common:undo.action'),
      onClick: runUndo,
    },
  })

  return toastId
}

/**
 * Runs `effect`, then says what happened with an "Anulează" that runs `undo` (E8). The message names
 * the action ("3 conversații arhivate"), never a generic "Actualizat". Both sides go to the server;
 * nothing is delayed, so closing the tab right after keeps the action. When what to say or how to
 * undo depends on the server's answer (a delete returns the Trash batch), `message` and `undo` get it.
 */
export async function undoToast<T = unknown>(
  message: string | ((result: T) => string),
  effect: () => Promise<T>,
  undo: (result: T) => Promise<unknown>,
): Promise<boolean> {
  let result: T
  try {
    result = await effect()
  } catch (err) {
    toastError(err, t('common:states.changeNotSaved'))
    return false
  }
  showUndoToast({
    message: typeof message === 'function' ? message(result) : message,
    onUndo: () => undo(result),
  })
  return true
}
