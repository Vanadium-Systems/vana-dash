// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { CommandPalette } from './CommandPalette'
import { ME_QUERY_KEY } from '@/shared/hooks/use-me'
import { usePageActions } from '@/shared/lib/page-actions'
import type { SessionPayload } from '@/shared/lib/types'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let container: HTMLDivElement
let root: Root
let currentPath = ''
let session: SessionPayload

function LocationProbe() {
  const location = useLocation()
  currentPath = location.pathname + location.search
  return null
}

beforeAll(() => {
  // jsdom does not implement HTMLDialogElement.showModal/close or scrollIntoView.
  HTMLDialogElement.prototype.showModal ??= function () {
    this.setAttribute('open', '')
  }
  HTMLDialogElement.prototype.close ??= function () {
    this.removeAttribute('open')
  }
  Element.prototype.scrollIntoView ??= () => {}
})

function PageWithActions({ run }: { run: () => void }) {
  usePageActions([{ id: 'go-active', label: 'Mergi la: Clienți activi', run }])
  return null
}

function render(page?: React.ReactNode) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  queryClient.setQueryData(ME_QUERY_KEY, session)
  act(() =>
    root.render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={['/']}>
          <Routes>
            <Route path="*" element={<LocationProbe />} />
          </Routes>
          {page}
          <CommandPalette open onOpenChange={() => {}} />
        </MemoryRouter>
      </QueryClientProvider>,
    ),
  )
}

beforeEach(() => {
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  currentPath = ''
  // Admin cu tot catalogul — fiecare test ajustează ce îi trebuie.
  session = {
    user: { id: 'u1', email: 'stefan@vanadium.systems', displayName: 'Stefan', role: { id: 'r1', name: 'Admin', kind: 'admin' }, status: 'active' },
    features: ['facturi.view', 'facturi.emitere', 'email.view', 'calendar.view', 'calendar.editare', 'notite.view', 'setari.view'],
    isPlatformAdmin: true,
    mailboxes: null,
    notificationPrefs: { chat: 'all', emailNew: true, alerts: true },
    navLayout: null,
    updatesSeenAt: null,
    locale: 'ro',
    enabledLocales: ['ro'],
    displayCurrency: 'RON',
    displayCurrencies: ['RON', 'EUR', 'USD'],
  }
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({ success: true, data: [] }) }))
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
  document.body.innerHTML = ''
  vi.unstubAllGlobals()
})

function type(text: string) {
  const input = document.querySelector('input') as HTMLInputElement
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
  act(() => {
    setter.call(input, text)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
  return input
}

function items() {
  return [...document.querySelectorAll('[role="option"]')].map((el) => el.textContent)
}

describe('CommandPalette: task-urile mele', () => {
  const taskPage = {
    success: true,
    data: { rows: [{ id: 't1', prospectId: 'p1', title: 'Sună pentru ofertă', prospectName: 'Acme SRL' }], total: 1, page: 1, pageSize: 5 },
  }

  it('rol non-admin cu clienti.view: task-ul de azi apare și duce la client', async () => {
    session.user.role = { id: 'r2', name: 'Sales', kind: 'custom' }
    session.isPlatformAdmin = false
    session.features = ['clienti.view']
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => taskPage })
    vi.stubGlobal('fetch', fetchMock)
    render()
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50))
    })
    expect(fetchMock).toHaveBeenCalledWith(expect.stringContaining('/api/prospects/tasks?tab=today&scope=mine'), expect.anything())
    const item = [...document.querySelectorAll('[role="option"]')].find((el) => el.textContent?.includes('Sună pentru ofertă'))
    expect(item).toBeDefined()
    act(() => item?.dispatchEvent(new MouseEvent('click', { bubbles: true })))
    expect(currentPath).toBe('/clients/p1')
  })

  it('rol non-admin fără clienti.view: nu cere și nu arată task-uri', async () => {
    session.user.role = { id: 'r2', name: 'Sales', kind: 'custom' }
    session.isPlatformAdmin = false
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => taskPage })
    vi.stubGlobal('fetch', fetchMock)
    render()
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50))
    })
    expect(fetchMock).not.toHaveBeenCalledWith(expect.stringContaining('/api/prospects/tasks'), expect.anything())
    expect(items().join('|')).not.toContain('Sună pentru ofertă')
  })
})

describe('CommandPalette', () => {
  it('tastare + Enter navighează la pagină, fără diacritice în căutare', () => {
    render()
    const input = type('setari')
    act(() => {
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    })
    expect(currentPath).toBe('/settings')
  })

  it('acțiunile duc la pagina cu dialogul deschis', () => {
    render()
    const input = type('factura noua')
    act(() => {
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    })
    expect(currentPath).toBe('/accounting?tab=emise&new=1')
  })

  it('ascunde paginile și acțiunile pe care omul nu le are', () => {
    render()
    expect(items().join('|')).not.toContain('Investiții')
    // `blochează interval` cere calendar.programari, pe care omul nu o are.
    expect(items().join('|')).not.toContain('Blochează interval')
    expect(items().join('|')).toContain('Facturi')
  })

  it('căutarea în date vine de pe server și duce la obiectul găsit', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        success: true,
        data: [
          {
            group: 'Clienți',
            feature: 'clienti.view',
            items: [{ id: 'p1', label: 'Acme SRL', sublabel: 'Ion Pop · RO123', to: '/clients?prospect=p1' }],
          },
        ],
      }),
    })
    session.features = [...session.features, 'clienti.view', 'cautare.view']
    vi.stubGlobal('fetch', fetchMock)
    render()

    type('acme')
    // Debounce de 250ms + cererea serverului; sub su Load, timerele pot întârzia, deci
    // așteptăm în trei pași și întrebăm React Query de fiecare dată.
    for (let i = 0; i < 5 && !items().join('|').includes('Acme'); i++) {
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 150))
      })
    }

    expect(fetchMock).toHaveBeenCalledWith(expect.stringContaining('/api/search?q=acme'), expect.anything())
    expect(items().join('|')).toContain('Acme SRL')

    act(() => document.querySelector('[role="option"]')?.dispatchEvent(new MouseEvent('click', { bubbles: true })))
    expect(currentPath).toBe('/clients?prospect=p1')
  })

  it('without cautare.view it only lists pages and never calls the server', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ success: true, data: [] }) })
    vi.stubGlobal('fetch', fetchMock)
    render()

    type('notite')
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 400))
    })

    expect(fetchMock).not.toHaveBeenCalledWith(expect.stringContaining('/api/search'), expect.anything())
    expect(items().join('|')).toContain('Notițe')
  })

  it('acțiunile paginii deschise apar primele, în „Pe pagina asta”, și rulează', () => {
    const run = vi.fn()
    render(<PageWithActions run={run} />)
    const groups = [...document.querySelectorAll('[role="group"]')]
    expect(groups[0]?.textContent).toContain('Pe pagina asta')
    expect(groups[0]?.textContent).toContain('Mergi la: Clienți activi')
    const item = [...document.querySelectorAll('[role="option"]')].find((el) => el.textContent === 'Mergi la: Clienți activi')
    act(() => item?.dispatchEvent(new MouseEvent('click', { bubbles: true })))
    expect(run).toHaveBeenCalledOnce()
  })

  it('după ce pagina se demontează, acțiunile ei dispar din paletă', () => {
    render(<PageWithActions run={() => {}} />)
    expect(items().join('|')).toContain('Mergi la: Clienți activi')
    render()
    expect(items().join('|')).not.toContain('Mergi la: Clienți activi')
  })
})
