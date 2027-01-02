// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { ChatBubble } from './ChatBubble'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let container: HTMLDivElement
let root: Root

beforeEach(() => {
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

describe('ChatBubble', () => {
  it('renders user bubble with sharp bottom-right corner and circular user avatar', () => {
    act(() =>
      root.render(
        <MemoryRouter>
          <ChatBubble message={{ id: 'u1', role: 'user', text: 'Hello there' }} />
        </MemoryRouter>,
      ),
    )

    const bubble = container.querySelector('[data-testid="chat-bubble-user"]')
    expect(bubble).not.toBeNull()
    expect(bubble?.className).toContain('rounded-br-sm')
    expect(bubble?.className).not.toContain('rounded-bl-sm')

    const avatar = container.querySelector('[aria-hidden="true"]')
    expect(avatar).not.toBeNull()
    expect(avatar?.className).toContain('rounded-full')
    expect(avatar?.className).toContain('bg-muted')
    expect(avatar?.textContent).toBe('S')
  })

  it('renders assistant bubble with sharp bottom-left corner and circular AI avatar containing svg', () => {
    act(() =>
      root.render(
        <MemoryRouter>
          <ChatBubble message={{ id: 'a1', role: 'assistant', text: 'Answer text' }} />
        </MemoryRouter>,
      ),
    )

    const bubble = container.querySelector('[data-testid="chat-bubble-assistant"]')
    expect(bubble).not.toBeNull()
    expect(bubble?.className).toContain('rounded-bl-sm')
    expect(bubble?.className).not.toContain('rounded-br-sm')

    const avatar = container.querySelector('[aria-hidden="true"]')
    expect(avatar).not.toBeNull()
    expect(avatar?.className).toContain('rounded-full')
    expect(avatar?.className).toContain('bg-muted')
    expect(avatar?.querySelector('svg')).not.toBeNull()
  })

  it('keeps sharp bottom-left corner on assistant bubble while streaming', () => {
    act(() =>
      root.render(
        <MemoryRouter>
          <ChatBubble message={{ id: 'live', role: 'assistant', text: 'Streaming...' }} streaming />
        </MemoryRouter>,
      ),
    )

    const bubble = container.querySelector('[data-testid="chat-bubble-assistant"]')
    expect(bubble).not.toBeNull()
    expect(bubble?.className).toContain('rounded-bl-sm')
    expect(bubble?.className).not.toContain('rounded-br-sm')
    expect(bubble?.textContent).toContain('Streaming...')
  })
})
