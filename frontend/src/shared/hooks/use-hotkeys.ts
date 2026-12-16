import { useEffect, useRef, useSyncExternalStore } from 'react'

export const SEQUENCE_TIMEOUT_MS = 800

const MODIFIER_KEYS = new Set(['Shift', 'Control', 'Alt', 'Meta'])

export interface Hotkey {
  /** `e`, `shift+?`, `mod+k`, `escape`, `space`, or two-key sequence `g e`. `mod` is Ctrl or Meta. */
  keys: string
  label: string
  onKey: (e: KeyboardEvent) => void
  allowInInputs?: boolean
}

export function matchesHotkey(e: KeyboardEvent, keys: string): boolean {
  const parts = keys.toLowerCase().split('+')
  const named = parts.pop()
  const key = named === 'space' ? ' ' : named
  const wants = (modifier: string) => parts.includes(modifier)
  const mod = e.ctrlKey || e.metaKey
  if (wants('mod') ? !mod : mod) return false
  if (wants('shift') !== e.shiftKey) return false
  if (wants('alt') !== e.altKey) return false
  return e.key.toLowerCase() === key
}

const isTyping = (target: EventTarget | null): boolean =>
  target instanceof HTMLElement && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))

// What is mounted right now, so the help overlay lists exactly the shortcuts that work on this screen.
const registered = new Set<{ bindings: Hotkey[] }>()
const listeners = new Set<() => void>()
let snapshot: Hotkey[] = []

function publish() {
  snapshot = [...registered].flatMap((entry) => entry.bindings)
  listeners.forEach((listener) => listener())
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function useActiveHotkeys(): Hotkey[] {
  return useSyncExternalStore(subscribe, () => snapshot)
}

export function useHotkeys(bindings: Hotkey[], options?: { enabled?: boolean }) {
  const enabled = options?.enabled ?? true
  const entry = useRef({ bindings })
  entry.current.bindings = bindings

  useEffect(() => {
    if (!enabled) return
    const current = entry.current
    registered.add(current)
    publish()
    let pending: { key: string; timer: ReturnType<typeof setTimeout> } | null = null
    const clearPending = () => {
      if (!pending) return
      clearTimeout(pending.timer)
      pending = null
    }

    const onKeyDown = (e: KeyboardEvent) => {
      const typing = isTyping(e.target)
      const active = current.bindings.filter((binding) => binding.allowInInputs || !typing)

      if (pending) {
        const chordHit = active.find((binding) => {
          const steps = binding.keys.trim().split(/\s+/)
          return steps.length === 2 && steps[0] === pending!.key && matchesHotkey(e, steps[1]!)
        })
        if (chordHit) {
          clearPending()
          chordHit.onKey(e)
          return
        }
        if (!MODIFIER_KEYS.has(e.key)) clearPending()
      }

      const sequenceStart = active.find((binding) => {
        const steps = binding.keys.trim().split(/\s+/)
        return steps.length === 2 && matchesHotkey(e, steps[0]!)
      })
      if (sequenceStart) {
        const firstStep = sequenceStart.keys.trim().split(/\s+/)[0]!
        pending = { key: firstStep, timer: setTimeout(() => { pending = null }, SEQUENCE_TIMEOUT_MS) }
        return
      }

      const hit = active.find((binding) => !binding.keys.includes(' ') && matchesHotkey(e, binding.keys))
      hit?.onKey(e)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => {
      clearPending()
      window.removeEventListener('keydown', onKeyDown)
      registered.delete(current)
      publish()
    }
  }, [enabled])
}
