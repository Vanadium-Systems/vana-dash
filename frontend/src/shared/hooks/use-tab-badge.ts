import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef } from 'react'
import { CHAT_CONVERSATIONS_KEY, useChatConversations } from '@/shared/hooks/use-chat'
import { useEmailUnreadCounts } from '@/shared/hooks/use-email-unread-counts'
import { isNative } from '@/shared/lib/native'

const BACKGROUND_POLL_MS = 60_000

/** The app icon with a red count in the corner, as a data URL. */
export function badgedIcon(svg: string, count: number): string {
  const label = count > 99 ? '99+' : String(count)
  const fontSize = [0, 560, 440, 320][label.length]
  const badge =
    '<circle cx="640" cy="640" r="360" fill="#dc2626"/>' +
    `<text x="640" y="640" dy=".36em" text-anchor="middle" font-family="Arial,sans-serif" font-weight="700" font-size="${fontSize}" fill="#fff">${label}</text>`
  return `data:image/svg+xml,${encodeURIComponent(svg.replace(/<\/svg>\s*$/, () => `${badge}</svg>`))}`
}

let iconSvg: Promise<string> | null = null
function loadIcon(): Promise<string> {
  iconSvg ??= fetch('/favicon.svg')
    .then((res) => (res.ok ? res.text() : Promise.reject(new Error(`favicon ${res.status}`))))
    .catch((err: unknown) => {
      iconSvg = null
      throw err
    })
  return iconSvg
}

/** Unread messages and emails on the browser tab: a prefix on the title and a count on the icon. */
export function useTabBadge(): void {
  const queryClient = useQueryClient()
  const conversations = useChatConversations()
  const email = useEmailUnreadCounts()
  const chatUnread = (conversations.data ?? []).reduce((sum, c) => (c.muted ? sum : sum + c.unreadCount), 0)
  const count = chatUnread + (email.data?.notify ?? 0)

  // The title the page was loaded with is the app name.
  const baseTitle = useRef(document.title)
  useEffect(() => {
    const title = baseTitle.current
    document.title = count > 0 ? `(${count}) ${title}` : title
    return () => {
      document.title = title
    }
  }, [count])

  useEffect(() => {
    if (isNative || count === 0) return
    // Every icon link, not only the SVG one: which of them a browser picks differs.
    const links = [...document.querySelectorAll<HTMLLinkElement>('link[rel~="icon"]')]
    const originals = links.map((link) => ({ link, href: link.href, type: link.type }))
    let current = true
    loadIcon().then(
      (svg) => {
        if (!current) return
        const href = badgedIcon(svg, count)
        for (const link of links) {
          link.type = 'image/svg+xml'
          link.href = href
        }
      },
      () => undefined, // The title still carries the count.
    )
    return () => {
      current = false
      for (const { link, href, type } of originals) {
        link.type = type
        link.href = href
      }
    }
  }, [count])

  // A hidden tab closes the chat stream and pauses the email poll, exactly when the count matters.
  useEffect(() => {
    if (isNative) return
    const timer = window.setInterval(() => {
      if (document.visibilityState !== 'hidden') return
      void queryClient.refetchQueries({ queryKey: CHAT_CONVERSATIONS_KEY, exact: true, type: 'active' })
      void queryClient.refetchQueries({ queryKey: ['email', 'unread-counts'], type: 'active' })
    }, BACKGROUND_POLL_MS)
    return () => window.clearInterval(timer)
  }, [queryClient])
}
