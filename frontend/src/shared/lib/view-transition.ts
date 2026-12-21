// Cross-fade between pages through the View Transitions API. Where it is missing (older Android
// WebViews) or motion is reduced, the navigation simply happens, instantly.

import { motionLevel } from './motion'

// The new page is captured once it has rendered; a page whose code is still loading is not
// waited for longer than this, since the screen does not respond while a transition is pending.
const MAX_WAIT_MS = 300

let routeCommitted: (() => void) | null = null

export function transitionsEnabled() {
  // Touch screens navigate at once: waiting for the snapshot made every tap feel late on phones.
  const touch = window.matchMedia('(pointer: coarse)').matches
  return !touch && typeof document.startViewTransition === 'function' && motionLevel() === 'full'
}

export function navigateWithTransition(go: () => void) {
  if (!transitionsEnabled()) {
    // On touch the pressed state is painted first: rendering the new page in the same frame held
    // that paint back for 200 ms on Home.
    if (window.matchMedia('(pointer: coarse)').matches) requestAnimationFrame(() => setTimeout(go, 0))
    else go()
    return
  }
  const transition = document.startViewTransition(
    () =>
      new Promise<void>((resolve) => {
        routeCommitted = resolve
        go()
        setTimeout(resolve, MAX_WAIT_MS)
      }),
  )
  // A second navigation cancels the first one's animation, which rejects `ready` with an AbortError.
  transition.ready.catch(() => undefined)
}

/** Called by the layout once the new route has rendered. */
export function markRouteCommitted() {
  routeCommitted?.()
  routeCommitted = null
}

/** A plain left click; anything else (new tab, new window) is left to the browser. */
export function isPlainClick(e: React.MouseEvent) {
  return e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey
}
