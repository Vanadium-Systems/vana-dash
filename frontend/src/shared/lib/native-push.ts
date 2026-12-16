import { Capacitor } from '@capacitor/core'
import { PushNotifications } from '@capacitor/push-notifications'
import { api } from './api'
import { hasNativeCall } from './native-call'

// Native FCM channel for the Android APK: WebView cannot receive browser web-push.
// The token and native call capability are synced on every app start and removed on logout.

const TOKEN_KEY = 'fcm-device-token'

export function isPushNativeAvailable(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('PushNotifications')
}

export async function registerNativeDeviceToken(): Promise<void> {
  if (!isPushNativeAvailable()) return

  // Re-sync cached token and native call capability on every app start (e.g. after an APK update).
  const cachedToken = localStorage.getItem(TOKEN_KEY)
  if (cachedToken) {
    void api.post('/api/push/device', { token: cachedToken, callUi: hasNativeCall }).catch(() => {})
  }

  const { PushNotifications: Push } = await import('@capacitor/push-notifications')

  await new Promise<void>((resolve) => {
    void Push.requestPermissions().then((result) => {
      if (result.receive !== 'granted') {
        resolve()
        return
      }
      let settled = false
      const done = () => {
        if (settled) return
        settled = true
        clearTimeout(timeout)
        void regHandle.then((h) => h.remove())
        void errHandle.then((h) => h.remove())
        resolve()
      }
      const timeout = setTimeout(done, 15_000)
      const regHandle = Push.addListener('registration', (token) => {
        localStorage.setItem(TOKEN_KEY, token.value)
        void api
          .post('/api/push/device', { token: token.value, callUi: hasNativeCall })
          .catch(() => {})
          .finally(done)
      })
      const errHandle = Push.addListener('registrationError', () => {
        done()
      })
      Push.register()
    })
  })
}

/** Calls `open` with the in-app path of a tapped notification. Returns the cleanup. */
export function onNativeNotificationTap(open: (path: string) => void): () => void {
  if (!isPushNativeAvailable()) return () => {}
  const listener = PushNotifications.addListener('pushNotificationActionPerformed', (action) => {
    const url: unknown = action.notification.data?.url
    if (typeof url === 'string' && url.startsWith('/') && !url.startsWith('//')) open(url)
  })
  return () => {
    void listener.then((handle) => handle.remove())
  }
}

export async function unregisterNativeDeviceToken(): Promise<void> {
  const token = localStorage.getItem(TOKEN_KEY)
  localStorage.removeItem(TOKEN_KEY)
  if (!token || !isPushNativeAvailable()) return
  await api.delete('/api/push/device', { token }).catch(() => {})
}

/**
 * Șterge din bara de notificări Android orice notificare cu tag-ul dat (2026-09-03, Stefan:
 * deschidea emailul în aplicație, notificarea rămânea în bară, trebuia ștearsă manual). Tag-ul
 * vine din backend (shared/lib/push.ts, `thread-<id>`) — vezi apelantul din MailboxView.tsx,
 * declanșat la deschiderea unui thread. No-op pe web/dacă native indisponibil — `tag` există
 * doar pe Android (PushNotificationSchema.tag).
 */
export async function dismissDeliveredNotificationsByTag(tag: string): Promise<void> {
  if (!isPushNativeAvailable()) return
  try {
    const { notifications } = await PushNotifications.getDeliveredNotifications()
    const toRemove = notifications.filter((n) => n.tag === tag)
    if (toRemove.length > 0) await PushNotifications.removeDeliveredNotifications({ notifications: toRemove })
  } catch {
    // Best-effort — o notificare rămasă în bară nu trebuie să întrerupă nimic din citirea emailului.
  }
}

/** Clears the notifications of email threads read meanwhile on another device. */
export async function clearReadEmailNotifications(): Promise<void> {
  if (!isPushNativeAvailable()) return
  try {
    const { notifications } = await PushNotifications.getDeliveredNotifications()
    const threadIds = [...new Set(notifications.map((n) => /^thread-([0-9a-f-]{36})$/.exec(n.tag ?? '')?.[1]).filter((id): id is string => Boolean(id)))]
    if (threadIds.length === 0) return
    const { readIds } = await api.get<{ readIds: string[] }>(`/api/email/threads/read-state?ids=${threadIds.slice(0, 100).join(',')}`)
    const toRemove = notifications.filter((n) => readIds.some((id) => n.tag === `thread-${id}`))
    if (toRemove.length > 0) await PushNotifications.removeDeliveredNotifications({ notifications: toRemove })
  } catch {
    // Best effort: a notification left in the shade must not break opening the app.
  }
}

/**
 * Clears the notification of every conversation that has nothing unread any more: read or answered
 * on another device, or its unread message deleted. `unread` is the conversation list; a
 * conversation missing from it (left, removed) counts as read.
 */
export async function clearReadChatNotifications(unread: Map<string, number>): Promise<void> {
  if (!isPushNativeAvailable()) return
  try {
    const { notifications } = await PushNotifications.getDeliveredNotifications()
    const toRemove = notifications.filter((n) => {
      const conversationId = /^chat-([0-9a-f-]{36})$/.exec(n.tag ?? '')?.[1]
      return conversationId !== undefined && (unread.get(conversationId) ?? 0) === 0
    })
    if (toRemove.length > 0) await PushNotifications.removeDeliveredNotifications({ notifications: toRemove })
  } catch {
    // Best effort, as for email.
  }
}

export { PushNotifications }
