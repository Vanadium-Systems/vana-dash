// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { CompanyProfileCard } from './CompanyProfileCard'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const get = vi.hoisted(() => vi.fn())
vi.mock('@/shared/lib/api', () => ({ api: { get, put: vi.fn() } }))

const ADDRESS = { county: '', city: '', street: '', number: '', details: '', postalCode: '' }
const SETTINGS = {
  profile: {
    name: 'Acme SRL', cui: '', vatIntraCode: '', regCom: '', caenCode: '', capitalSocial: '', iban: '', bank: '', phone: '', email: '',
    annualTurnoverRon: '', vatPayer: false, representative: '', declarant: { firstName: '', lastName: '', role: '' },
    registeredOffice: ADDRESS, workLocations: [],
  },
  country: 'RO', timeZone: 'Europe/Bucharest', currency: 'RON', countries: ['RO'],
}

let root: Root
let container: HTMLDivElement

beforeEach(() => {
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

const render = () =>
  act(async () => {
    root.render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <CompanyProfileCard />
      </QueryClientProvider>,
    )
  })
const form = () => container.querySelector('fieldset')!
const fields = () => container.querySelectorAll('input').length

it('has the same fields before and after the answer, and is locked until then', async () => {
  let answer!: (value: typeof SETTINGS) => void
  get.mockReturnValue(new Promise((resolve) => (answer = resolve)))
  await render()
  const before = fields()
  expect(before).toBeGreaterThan(15)
  expect(form().disabled).toBe(true)

  await act(async () => answer(SETTINGS))
  await vi.waitFor(() => expect(container.querySelector<HTMLInputElement>('#company-name')!.value).toBe('Acme SRL'))
  expect(fields()).toBe(before)
  expect(form().disabled).toBe(false)
})

it('stays locked when the profile did not load: saving would erase the company', async () => {
  get.mockRejectedValue(new Error('offline'))
  await render()
  await vi.waitFor(() => expect(form().getAttribute('aria-busy')).toBe('false'))
  expect(form().disabled).toBe(true)
})
