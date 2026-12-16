import type { ChatReplyPreview } from '@/shared/lib/types'
import type { OutgoingAttachment, RefInput } from './useThreadMessages'

// Persistent outbox for unsent chat messages. Stored in IndexedDB so messages that failed
// offline survive page reloads and can be retried with the same clientId for server dedup.

const DB_NAME = 'vana-chat-outbox'
const STORE_NAME = 'outbox'
const DB_VERSION = 1

export interface OutboxItem {
  clientId: string
  conversationId: string
  text: string
  replyToId?: string
  replyTo?: ChatReplyPreview | null
  attachments?: OutgoingAttachment[]
  refs?: RefInput[]
  createdAt: string
}

function idbRequest<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

async function openOutboxDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return null
  try {
    const req = indexedDB.open(DB_NAME, DB_VERSION)
    req.onupgradeneeded = () => {
      const db = req.result
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, { keyPath: 'clientId' })
        store.createIndex('conversationId', 'conversationId', { unique: false })
      }
    }
    return await idbRequest(req)
  } catch {
    return null
  }
}

export async function putOutboxItem(item: OutboxItem): Promise<void> {
  const db = await openOutboxDb()
  if (!db) return
  try {
    const store = db.transaction(STORE_NAME, 'readwrite').objectStore(STORE_NAME)
    await idbRequest(store.put(item))
  } catch {
    // Silent fallback when IndexedDB is unavailable or quota is exceeded.
  } finally {
    db.close()
  }
}

export async function removeOutboxItem(clientId: string): Promise<void> {
  const db = await openOutboxDb()
  if (!db) return
  try {
    const store = db.transaction(STORE_NAME, 'readwrite').objectStore(STORE_NAME)
    await idbRequest(store.delete(clientId))
  } catch {
    // Silent fallback when IndexedDB is unavailable.
  } finally {
    db.close()
  }
}

export async function listOutboxItems(conversationId?: string): Promise<OutboxItem[]> {
  const db = await openOutboxDb()
  if (!db) return []
  try {
    const store = db.transaction(STORE_NAME, 'readonly').objectStore(STORE_NAME)
    const items = (
      conversationId
        ? await idbRequest(store.index('conversationId').getAll(conversationId))
        : await idbRequest(store.getAll())
    ) as OutboxItem[]
    return items.sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt))
  } catch {
    return []
  } finally {
    db.close()
  }
}
