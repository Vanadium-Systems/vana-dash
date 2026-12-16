import { describe, expect, it } from 'vitest'
import { routeTemplate } from './nav-timing'

describe('routeTemplate', () => {
  it.each([
    ['/clients/3f2b8c1e-9d4a-4b7e-8a11-0c5d6e7f8a9b', '/clients/:id'],
    ['/clients/3F2B8C1E-9D4A-4B7E-8A11-0C5D6E7F8A9B?tab=x#top', '/clients/:id'],
    ['/messages/42/thread/17', '/messages/:id/thread/:id'],
    ['/email/', '/email'],
    ['/', '/'],
    ['/clients?f=abc&page=2', '/clients'],
    ['/clients/lists/from-search', '/clients/lists/from-search'],
    ['/clients/2024-report', '/clients/2024-report'],
  ])('%s -> %s', (path, expected) => {
    expect(routeTemplate(path)).toBe(expected)
  })
})
