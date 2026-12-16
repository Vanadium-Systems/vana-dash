import { captureAnalytics } from '@/shared/hooks/use-analytics'
import { transitionsEnabled } from './view-transition'

declare const __APP_VERSION__: string

// A menu click that never commits (same route, redirect) must not be charged to the next navigation.
const MAX_AGE_MS = 10_000

interface Pending {
  to: string
  navType: 'transition' | 'instant'
  startedAt: number
  feedbackMs: number | null
  contentMs: number | null
}

let pending: Pending | null = null

const ID_SEGMENT = /^(?:\d+|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i

/** `/clients/3f2b…?tab=x` becomes `/clients/:id`: ids and query never reach the event. */
export function routeTemplate(path: string): string {
  const pathname = path.split(/[?#]/)[0] ?? ''
  const segments = pathname.split('/').map((segment) => (ID_SEGMENT.test(segment) ? ':id' : segment))
  const joined = segments.join('/')
  return joined.length > 1 ? joined.replace(/\/$/, '') : joined || '/'
}

function emitWhenDone() {
  if (!pending || pending.feedbackMs === null || pending.contentMs === null) return
  const { navType, feedbackMs, contentMs, to } = pending
  pending = null
  captureAnalytics('nav_timing', {
    route: routeTemplate(to),
    nav_type: navType,
    feedback_ms: feedbackMs,
    content_ms: contentMs,
    app_version: typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : 'dev',
  })
}

/** On a menu click, before navigating. */
export function startNavTiming(to: string) {
  performance.mark('nav:click')
  const current: Pending = { to, navType: transitionsEnabled() ? 'transition' : 'instant', startedAt: performance.now(), feedbackMs: null, contentMs: null }
  pending = current
  requestAnimationFrame(() => {
    if (pending !== current) return
    current.feedbackMs = Math.round(performance.now() - current.startedAt)
    emitWhenDone()
  })
}

/** From the layout, in the same place as markRouteCommitted: the new route has rendered. */
export function finishNavTiming(pathname: string) {
  if (!pending) return
  if (performance.now() - pending.startedAt > MAX_AGE_MS || routeTemplate(pending.to) !== routeTemplate(pathname)) {
    pending = null
    return
  }
  pending.contentMs = Math.round(performance.now() - pending.startedAt)
  emitWhenDone()
}
