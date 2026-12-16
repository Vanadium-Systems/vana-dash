// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ChronologyTab } from './ChronologyTab'
import type { ProspectSheet } from './types'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const held = new Set<string>()
const get = vi.fn()
vi.mock('@/shared/hooks/use-me', () => ({ useMe: () => ({ can: (feature: string) => held.has(feature) }) }))
vi.mock('@/shared/lib/api', () => ({ api: { get: (url: string) => get(url) } }))
vi.mock('./use-sheet', () => ({
  useTimeline: () => ({
    isPending: false,
    hasNextPage: false,
    isFetchingNextPage: false,
    fetchNextPage: vi.fn(),
    data: { pages: [{ entries: [{ id: 'n1', kind: 'note', at: '2026-12-10T10:00:00Z', author: null, data: { body: 'Called back' } }], nextCursor: null }] },
  }),
}))

let container: HTMLDivElement
let root: Root

beforeEach(() => {
  held.clear()
  get.mockReset()
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

const sheet = { id: 'p1', name: 'Acme SRL', canEdit: true, billingClientId: 'b1' } as ProspectSheet

async function render() {
  await act(async () => {
    root.render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter>
          <ChronologyTab sheet={sheet} onWrite={null} onTask={() => {}} />
        </MemoryRouter>
      </QueryClientProvider>,
    )
  })
}

describe('ChronologyTab', () => {
  it('without invoicing or contracts rights asks for neither and shows no invoice button', async () => {
    await render()
    expect(get).not.toHaveBeenCalled()
    expect(container.textContent).toContain('Called back')
    expect(container.textContent).not.toContain('Factură')
  })

  it('with facturi.view asks for the invoices of this client only and lists them with the rest, newest first', async () => {
    held.add('facturi.view')
    get.mockResolvedValue([{ id: 'i1', documentNumber: 'F-12', amount: '119.00', currency: 'RON', issuedAt: '2026-12-12T00:00:00Z', createdAt: '2026-12-12T00:00:00Z' }])
    await render()
    expect(get).toHaveBeenCalledTimes(1)
    expect(get).toHaveBeenCalledWith('/api/invoicing/invoices?billingClientId=b1')
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
    const rows = [...container.querySelectorAll('li')].map((li) => li.textContent ?? '')
    expect(rows[0]).toContain('F-12')
    expect(rows[1]).toContain('Called back')
  })
})
