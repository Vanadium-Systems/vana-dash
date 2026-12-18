import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Bot, Check, Maximize2, RotateCcw, Send, Sparkles, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { Button } from '@/shared/components/ui/button'
import { Card, CardContent } from '@/shared/components/ui/card'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/shared/components/ui/dropdown-menu'
import { Textarea } from '@/shared/components/ui/textarea'
import { api } from '@/shared/lib/api'
import { toastError } from '@/shared/lib/errors'
import { formatNumber } from '@/shared/lib/format'
import { rasina } from '@/shared/lib/rasina'
import { cn } from '@/shared/lib/utils'
import { t } from '@/shared/lib/i18n'
import { ChatBubble, ToolLine, type BubbleMessage } from './ChatBubble'
import { useTokenSpeed } from './token-speed'
import { postSse, type AssistantSseEvent } from './sse'

const INPUT_MAX_CHARS = 32_000

interface ConversationRow {
  id: string
}

interface AssistantModel {
  id: string
  label: string
  provider: 'anthropic' | 'openrouter' | 'local'
}

interface PendingConfirm {
  actionId: string
  toolName: string
  summary: string
}

function readPageContext(pathname: string, search: string) {
  const route = (pathname + search).slice(0, 200)
  const title = document.title.slice(0, 150)
  const snippet = (document.querySelector('main')?.innerText ?? '').replace(/\s+/g, ' ').trim().slice(0, 1200)
  return {
    route,
    ...(title ? { title } : {}),
    ...(snippet ? { snippet } : {}),
  }
}

export function AssistantDock() {
  const location = useLocation()
  const queryClient = useQueryClient()
  const [open, setOpen] = useState(false)
  const resin = rasina('assistant')
  const [conversationId, setConversationId] = useState<string | null>(null)
  const [messages, setMessages] = useState<BubbleMessage[]>([])
  const [input, setInput] = useState('')
  const [isStreaming, setIsStreaming] = useState(false)
  const [liveText, setLiveText] = useState('')
  const [liveTools, setLiveTools] = useState<string[]>([])
  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirm | null>(null)
  const speed = useTokenSpeed()
  const tokensPerSecond = speed.tokensPerSecond
  // null = the default provider and model chosen in Settings.
  const [currentModel, setCurrentModel] = useState<string | null>(null)
  const models = useQuery({
    queryKey: ['assistant', 'models'],
    queryFn: () => api.get<AssistantModel[]>('/api/assistant/models'),
    enabled: open,
  })
  const scrollRef = useRef<HTMLDivElement>(null)
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const liveToolsRef = useRef(liveTools)
  liveToolsRef.current = liveTools

  const isAssistantPage = location.pathname === '/assistant' || location.pathname.startsWith('/assistant/')

  // Global keyboard shortcuts: Ctrl+J / Cmd+J toggles the dock, Escape closes it.
  useEffect(() => {
    if (isAssistantPage) return
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'j') {
        e.preventDefault()
        setOpen((prev) => !prev)
      } else if (e.key === 'Escape' && open) {
        e.preventDefault()
        setOpen(false)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [isAssistantPage, open])

  useEffect(() => {
    if (open) {
      textareaRef.current?.focus()
    }
  }, [open])

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' })
  }, [messages, liveText, liveTools, pendingConfirm])

  if (isAssistantPage) return null

  function handleEvent(event: AssistantSseEvent) {
    speed.onEvent(event)
    if (event.type === 'text_delta') {
      setLiveText((text) => text + event.text)
    } else if (event.type === 'tool_call') {
      setLiveTools((tools) => [...tools, event.toolName])
    } else if (event.type === 'confirm_required') {
      setPendingConfirm({ actionId: event.actionId, toolName: event.toolName, summary: event.summary })
    } else if (event.type === 'error') {
      toastError(event.error)
    }
  }

  function finalizeTurn() {
    setLiveText((finalText) => {
      const toolsSnapshot = liveToolsRef.current
      if (finalText.trim() || toolsSnapshot.length > 0) {
        setMessages((msgs) => [
          ...msgs,
          { id: crypto.randomUUID(), role: 'assistant', text: finalText, createdAt: new Date().toISOString(), tools: toolsSnapshot },
        ])
      }
      return ''
    })
    setLiveTools([])
    setIsStreaming(false)
    void queryClient.invalidateQueries({ queryKey: ['assistant', 'conversations'] })
    void queryClient.invalidateQueries({ queryKey: ['assistant', 'scheduled'] })
  }

  function resetConversation() {
    if (isStreaming) return
    setConversationId(null)
    setMessages([])
    setLiveText('')
    setLiveTools([])
    setPendingConfirm(null)
  }

  function resizeTextarea() {
    const el = textareaRef.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, 6 * 24)}px`
  }

  async function changeModel(model: AssistantModel) {
    setCurrentModel(model.id)
    if (!conversationId) return
    try {
      await api.patch(`/api/assistant/conversations/${conversationId}`, { model: model.id, provider: model.provider })
    } catch (err) {
      toastError(err)
    }
  }

  async function sendMessage() {
    const text = input.trim()
    if (!text || isStreaming) return
    setMessages((msgs) => [...msgs, { id: crypto.randomUUID(), role: 'user', text, createdAt: new Date().toISOString() }])
    setInput('')
    resizeTextarea()
    setIsStreaming(true)
    speed.reset()
    try {
      let convId = conversationId
      if (!convId) {
        const provider = models.data?.find((m) => m.id === currentModel)?.provider
        const conv = await api.post<ConversationRow>(
          '/api/assistant/conversations',
          currentModel ? { model: currentModel, ...(provider ? { provider } : {}) } : {},
        )
        convId = conv.id
        setConversationId(convId)
      }
      const pageContext = readPageContext(location.pathname, location.search)
      await postSse(`/api/assistant/conversations/${convId}/messages`, { text, pageContext }, handleEvent)
    } catch (err) {
      toastError(err)
    } finally {
      finalizeTurn()
    }
  }

  async function resolveConfirm(approve: boolean) {
    if (!pendingConfirm) return
    const action = pendingConfirm
    setPendingConfirm(null)
    setIsStreaming(true)
    speed.reset()
    try {
      await postSse(`/api/assistant/actions/${action.actionId}/${approve ? 'confirm' : 'reject'}`, undefined, handleEvent)
    } catch (err) {
      toastError(err)
    } finally {
      finalizeTurn()
    }
  }

  return (
    <>
      {open ? (
        <>
          <div className="fixed inset-0 z-40 bg-black/40 md:hidden" onClick={() => setOpen(false)} aria-hidden="true" />
          <aside
            aria-label={t('assistant:dock.title')}
            className="glass fixed inset-x-2 bottom-2 z-50 flex h-[80dvh] flex-col rounded-xl border shadow-2xl md:inset-x-auto md:bottom-20 md:right-5 md:h-[min(620px,76vh)] md:w-[400px]"
          >
            <div className="flex items-center gap-2 border-b px-3 py-2.5">
              <Sparkles className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
              <span className="text-sm font-medium">{t('assistant:dock.title')}</span>
              <span className="max-w-36 truncate rounded bg-muted px-1.5 py-0.5 font-mono text-xs text-muted-foreground">
                {location.pathname}
              </span>
              <div className="ml-auto flex items-center gap-0.5">
                <DropdownMenu>
                  <DropdownMenuTrigger
                    className="inline-flex h-7 max-w-36 items-center gap-1 rounded-md px-2 text-xs text-muted-foreground hover:bg-accent hover:text-accent-foreground"
                  >
                    <Bot className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">
                      {models.data?.find((m) => m.id === currentModel)?.label ?? t('assistant:defaultModel')}
                    </span>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    {models.data?.map((m) => (
                      <DropdownMenuItem key={`${m.provider}:${m.id}`} onClick={() => void changeModel(m)}>
                        {m.id === currentModel ? <Check className="h-4 w-4" /> : <span className="w-4" />}
                        {m.label}
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuContent>
                </DropdownMenu>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  aria-label={t('assistant:newConversation')}
                  title={t('assistant:newConversation')}
                  disabled={isStreaming}
                  onClick={resetConversation}
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                </Button>
                <Link
                  to="/assistant"
                  onClick={() => setOpen(false)}
                  aria-label={t('assistant:dock.openFull')}
                  title={t('assistant:dock.openFull')}
                  className="inline-flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-accent-foreground"
                >
                  <Maximize2 className="h-3.5 w-3.5" />
                </Link>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  aria-label={t('assistant:dock.close')}
                  title={t('assistant:dock.close')}
                  onClick={() => setOpen(false)}
                >
                  <X className="h-4 w-4" />
                </Button>
              </div>
            </div>

            <div ref={scrollRef} className="flex flex-1 flex-col gap-3 overflow-y-auto p-3">
              {messages.length === 0 && !liveText && !isStreaming ? (
                <div className="flex flex-1 flex-col items-center justify-center px-4 text-center">
                  <p className="text-sm text-muted-foreground">{t('assistant:dock.empty')}</p>
                </div>
              ) : null}

              {messages.map((m) => (
                <ChatBubble key={m.id} message={m} />
              ))}

              {liveText || liveTools.length > 0 ? (
                <div className="flex flex-col gap-1">
                  <ToolLine tools={liveTools} />
                  <ChatBubble message={{ id: 'live', role: 'assistant', text: liveText }} streaming />
                </div>
              ) : null}

              {tokensPerSecond !== null ? (
                <p className="tnum pl-8 text-xs text-muted-foreground">{t('assistant:tokensPerSecond', { value: formatNumber(Math.round(tokensPerSecond * 10) / 10) })}</p>
              ) : null}

              {isStreaming && !liveText && liveTools.length === 0 ? (
                <p className="pl-8 text-xs text-muted-foreground">{t('assistant:thinking')}</p>
              ) : null}

              {pendingConfirm ? (
                <Card className="border-warning-text/40">
                  <CardContent className="space-y-3 pt-4">
                    <p className="text-sm font-medium">{t('assistant:confirmNeeded', { toolName: pendingConfirm.toolName })}</p>
                    <p className="text-sm text-muted-foreground">{pendingConfirm.summary}</p>
                    <div className="flex gap-2">
                      <Button onClick={() => void resolveConfirm(true)}>
                        <Check className="h-4 w-4" /> {t('assistant:approve')}
                      </Button>
                      <Button variant="outline" onClick={() => void resolveConfirm(false)}>
                        <X className="h-4 w-4" /> {t('assistant:reject')}
                      </Button>
                    </div>
                  </CardContent>
                </Card>
              ) : null}
            </div>

            <div className="border-t p-2">
              <div className="flex items-end gap-1 rounded-md border border-input p-1 focus-within:ring-1 focus-within:ring-ring">
                <Textarea
                  ref={textareaRef}
                  className="min-h-0 flex-1 resize-none overflow-hidden border-0 px-2 py-1 focus-visible:ring-0"
                  rows={1}
                  placeholder={t('assistant:placeholder')}
                  value={input}
                  maxLength={INPUT_MAX_CHARS}
                  disabled={isStreaming || Boolean(pendingConfirm)}
                  onChange={(e) => {
                    setInput(e.target.value)
                    resizeTextarea()
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault()
                      void sendMessage()
                    }
                  }}
                />
                <Button
                  type="button"
                  size="icon"
                  aria-label={t('common:actions.send')}
                  disabled={isStreaming || Boolean(pendingConfirm) || !input.trim()}
                  onClick={() => void sendMessage()}
                >
                  <Send className="h-4 w-4" />
                </Button>
              </div>
            </div>
          </aside>
        </>
      ) : null}

      {/* native: floating action button */}
      <button
        type="button"
        aria-label={open ? t('assistant:dock.close') : t('assistant:dock.open')}
        aria-expanded={open}
        title={t('assistant:dock.title')}
        onClick={() => setOpen((prev) => !prev)}
        className="assistant-fab fixed right-4 bottom-[calc(4.75rem+env(safe-area-inset-bottom,0px))] md:bottom-5 md:right-5 z-40 h-12 w-12 rounded-full shadow-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        {/* Inside and not on the button: `.rz` is position: relative, the button is fixed. */}
        <span className={cn('rz rz-s15 lit flex h-full w-full items-center justify-center rounded-full border border-input bg-card text-foreground')} style={resin.style}>
          <Sparkles className="h-5 w-5" />
        </span>
      </button>
    </>
  )
}
