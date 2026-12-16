// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { listOutboxItems, putOutboxItem, removeOutboxItem, type OutboxItem } from './outbox-store'

function createFakeIndexedDB() {
  const rows = new Map<string, OutboxItem>()

  function makeReq<T>(getResult: () => T): IDBRequest<T> {
    const req = {
      result: undefined as unknown as T,
      error: null,
      onsuccess: null as ((ev: Event) => void) | null,
      onerror: null as ((ev: Event) => void) | null,
    } as unknown as IDBRequest<T>
    queueMicrotask(() => {
      try {
        ;(req as { result: T }).result = getResult()
        req.onsuccess?.(new Event('success'))
      } catch (err) {
        ;(req as { error: unknown }).error = err
        req.onerror?.(new Event('error'))
      }
    })
    return req
  }

  const fakeStore = {
    put: (item: OutboxItem) =>
      makeReq(() => {
        rows.set(item.clientId, structuredClone(item))
        return item.clientId
      }),
    delete: (key: string) =>
      makeReq(() => {
        rows.delete(key)
        return undefined
      }),
    getAll: () => makeReq(() => [...rows.values()].map((item) => structuredClone(item))),
    index: () => ({
      getAll: (conversationId: string) =>
        makeReq(() => [...rows.values()].filter((item) => item.conversationId === conversationId).map((item) => structuredClone(item))),
    }),
  }

  const fakeDb = {
    objectStoreNames: { contains: () => true },
    createObjectStore: () => ({ createIndex: () => undefined }),
    transaction: () => ({ objectStore: () => fakeStore }),
    close: () => undefined,
  } as unknown as IDBDatabase

  return {
    open: () => makeReq(() => fakeDb),
  } as unknown as IDBFactory
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('outbox-store', () => {
  it('falls back silently when indexedDB is unavailable', async () => {
    vi.stubGlobal('indexedDB', undefined)
    await expect(
      putOutboxItem({
        clientId: 'c1',
        conversationId: 'conv-1',
        text: 'hello',
        createdAt: '2026-12-16T10:00:00.000Z',
      }),
    ).resolves.toBeUndefined()
    await expect(listOutboxItems('conv-1')).resolves.toEqual([])
    await expect(removeOutboxItem('c1')).resolves.toBeUndefined()
  })

  it('persists, filters by conversationId, sorts by createdAt, and removes items', async () => {
    vi.stubGlobal('indexedDB', createFakeIndexedDB())

    await putOutboxItem({
      clientId: 'm2',
      conversationId: 'conv-1',
      text: 'second',
      createdAt: '2026-12-16T10:02:00.000Z',
    })
    await putOutboxItem({
      clientId: 'm1',
      conversationId: 'conv-1',
      text: 'first',
      replyToId: 'r1',
      createdAt: '2026-12-16T10:01:00.000Z',
    })
    await putOutboxItem({
      clientId: 'm3',
      conversationId: 'conv-2',
      text: 'other conversation',
      createdAt: '2026-12-16T10:00:00.000Z',
    })

    const conv1 = await listOutboxItems('conv-1')
    expect(conv1.map((i) => i.clientId)).toEqual(['m1', 'm2'])
    expect(conv1[0]?.replyToId).toBe('r1')

    const all = await listOutboxItems()
    expect(all.map((i) => i.clientId)).toEqual(['m3', 'm1', 'm2'])

    await removeOutboxItem('m1')
    const afterRemove = await listOutboxItems('conv-1')
    expect(afterRemove.map((i) => i.clientId)).toEqual(['m2'])
  })
})
