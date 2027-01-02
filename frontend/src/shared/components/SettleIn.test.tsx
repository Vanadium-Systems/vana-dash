// @vitest-environment jsdom
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { SettleIn } from './SettleIn'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let root: Root
let container: HTMLDivElement
let answer: (value: string) => void

function Card() {
  const query = useQuery({ queryKey: ['card'], queryFn: () => new Promise<string>((resolve) => (answer = resolve)) })
  return <p>{query.data ?? 'loading'}</p>
}

const busy = () => container.querySelector('[aria-busy]')!.getAttribute('aria-busy')

beforeEach(async () => {
  vi.useFakeTimers()
  container = document.createElement('div')
  root = createRoot(container)
  await act(async () => {
    root.render(
      <QueryClientProvider client={new QueryClient()}>
        <SettleIn>
          <Card />
        </SettleIn>
      </QueryClientProvider>,
    )
  })
})

afterEach(() => {
  act(() => root.unmount())
  vi.useRealTimers()
})

it('shows the cards once the first load is done', async () => {
  await act(() => vi.advanceTimersByTimeAsync(100))
  expect(busy()).toBe('true')
  answer('done')
  await act(() => vi.advanceTimersByTimeAsync(50))
  await act(() => vi.advanceTimersByTimeAsync(50))
  expect(busy()).toBe('false')
})

it('does not wait forever for a slow request', async () => {
  await act(() => vi.advanceTimersByTimeAsync(1600))
  expect(busy()).toBe('false')
})

it('ignores unrelated fetching queries when queryPrefixes is provided', async () => {
  let resolveScoped!: (value: string) => void

  function UnrelatedGlobalQuery() {
    useQuery({ queryKey: ['notifications', 'unread'], queryFn: () => new Promise<string>(() => {}) })
    return null
  }

  function ScopedCard() {
    const query = useQuery({
      queryKey: ['settings', 'ops-jobs'],
      queryFn: () => new Promise<string>((resolve) => (resolveScoped = resolve)),
    })
    return <p>{query.data ?? 'loading'}</p>
  }

  await act(async () => {
    root.render(
      <QueryClientProvider client={new QueryClient()}>
        <UnrelatedGlobalQuery />
        <SettleIn queryPrefixes={['settings']}>
          <ScopedCard />
        </SettleIn>
      </QueryClientProvider>,
    )
  })

  await act(() => vi.advanceTimersByTimeAsync(100))
  expect(busy()).toBe('true')

  resolveScoped('ready')
  await act(() => vi.advanceTimersByTimeAsync(50))
  expect(busy()).toBe('false')
})
