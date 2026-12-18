import { Menu, PenLine } from 'lucide-react'
import { Button } from '@/shared/components/ui/button'
import { Fab } from '@/shared/components/ui/fab'
import { useMe } from '@/shared/hooks/use-me'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useSearchParams } from 'react-router-dom'
import { BulkSendTab } from './BulkSendTab'
import { openCompose } from './compose/compose-store'
import { ComposeWindows } from './compose/ComposeWindows'
import { DraftsList } from './DraftsList'
import { EmailSidebar, type EmailView } from './EmailSidebar'
import { MailboxView } from './MailboxView'
import { SentTab } from './SentTab'
import { SequencesTab } from './SequencesTab'
import { MySettingsTab } from './MySettingsTab'
import { SettingsTab } from './SettingsTab'
import { TemplatesTab } from './TemplatesTab'
import { PageHeader } from '@/shared/components/PageHeader'
import type { EmailDraft, EmailFolder } from '@/shared/lib/types'
import { useConsumeParam } from '@/shared/hooks/use-consume-param'
import { useDragDismiss } from '@/shared/hooks/use-drag-dismiss'
import { t } from '@/shared/lib/i18n'

function viewFromParams(params: URLSearchParams): EmailView {
  const kind = params.get('view') ?? 'mailbox'
  if (kind === 'drafts' || kind === 'sent' || kind === 'templates' || kind === 'bulk' || kind === 'sequences' || kind === 'settings' || kind === 'mysettings') {
    return { kind }
  }
  const folderParam = params.get('folder') as EmailFolder | 'all' | null
  const starred = params.get('starred') === '1'
  const snoozed = params.get('snoozed') === '1'
  const labelId = params.get('labelId') ?? undefined
  // Default pe Inbox DOAR pt. view-ul gol (fără niciun param) — o navigare explicită spre
  // Marcate/o etichetă nu trebuie să capete implicit folder=inbox, altfel un mesaj arhivat
  // (dar cu stea sau etichetat) dispare din acel view (bug găsit de Stefan, 2026-07-17).
  const folder = folderParam ?? (starred || labelId ? undefined : 'inbox')
  return { kind: 'mailbox', folder, starred, snoozed, labelId }
}

function paramsFromView(view: EmailView): URLSearchParams {
  const p = new URLSearchParams()
  if (view.kind !== 'mailbox') {
    p.set('view', view.kind)
    return p
  }
  if (view.folder) p.set('folder', view.folder)
  if (view.starred) p.set('starred', '1')
  if (view.snoozed) p.set('snoozed', '1')
  if (view.labelId) p.set('labelId', view.labelId)
  return p
}

const SIDEBAR_COLLAPSED_KEY = 'email.sidebar.collapsed'

// Phone only: the folder list slides over the page instead of replacing it. Same mount/closing
// dance as BottomSheet, so the panel stays mounted for the slide out.
function SidebarDrawer({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: string; children: ReactNode }) {
  const [mounted, setMounted] = useState(open)
  const panelRef = useRef<HTMLDivElement>(null)
  const drag = useDragDismiss(panelRef, 'left', onClose)

  useEffect(() => {
    if (open) {
      setMounted(true)
      return
    }
    const fallback = setTimeout(() => setMounted(false), 400)
    return () => clearTimeout(fallback)
  }, [open])

  useEffect(() => {
    if (!open) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [open, onClose])

  if (!mounted) return null
  const state = open ? 'open' : 'closing'
  return createPortal(
    <div className="fixed inset-0 z-50 md:hidden">
      <div data-state={state} className="sheet-backdrop absolute inset-0 bg-black/50 opacity-100" onClick={onClose} />
      <div
        ref={panelRef}
        role="dialog"
        aria-label={title}
        data-state={state}
        className="drawer-panel glass absolute inset-y-0 left-0 w-72 max-w-[85vw] touch-pan-y overflow-y-auto overscroll-contain border-r px-3 pb-[calc(0.75rem+env(safe-area-inset-bottom,0px))] pt-[calc(0.75rem+env(safe-area-inset-top,0px))]"
        onTransitionEnd={(e) => {
          if (e.target === e.currentTarget && !open) setMounted(false)
        }}
        onClick={(e) => e.stopPropagation()}
        {...drag}
      >
        {children}
      </div>
    </div>,
    document.body,
  )
}

export function EmailPage() {
  const [searchParams, setSearchParams] = useSearchParams()
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === '1')
  const { can } = useMe()

  const view = viewFromParams(searchParams)

  const navigate = (next: EmailView) => {
    setSearchParams(paramsFromView(next))
    setSidebarOpen(false)
  }

  // Deschidere directă din alte pagini (ex: click pe email în Prospectare) — /email?to=x@y.ro.
  // Consumat o singură dată la montare, apoi scos din URL ca refresh/back să nu re-deschidă compose.
  useEffect(() => {
    const to = searchParams.get('to')
    if (!to) return
    openCompose({ kind: 'new', to: [to] })
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev)
      next.delete('to')
      return next
    })
    // Consumat o singură dată la montare — dependențele (searchParams/setSearchParams) sunt
    // stabile din react-router, includerea lor ar re-declanșa efectul la fiecare navigare internă.
  }, [])

  useConsumeParam('compose', () => openCompose({ kind: 'new' }))

  const toggleCollapsed = () => {
    const next = !collapsed
    localStorage.setItem(SIDEBAR_COLLAPSED_KEY, next ? '1' : '0')
    setCollapsed(next)
  }

  const handleOpenDraft = (draft: EmailDraft) => openCompose({ kind: 'draft', draft })

  return (
    <div className="space-y-4">
      <PageHeader
        title={t('common:labels.email')}
        actions={
          <Button variant="outline" size="icon" className="md:hidden" aria-label={t('email:sidebar.menu')} aria-expanded={sidebarOpen} onClick={() => setSidebarOpen((v) => !v)}>
            <Menu />
          </Button>
        }
      />

      <div className="flex gap-6">
        <div className="hidden md:block">
          <EmailSidebar
            current={view}
            onNavigate={navigate}
            onCompose={() => openCompose({ kind: 'new' })}
            collapsed={collapsed}
            onToggleCollapsed={toggleCollapsed}
          />
        </div>

        <div className="min-w-0 flex-1">
          {view.kind === 'mailbox' ? <MailboxView view={view} /> : null}
          {view.kind === 'drafts' ? <DraftsList onOpen={handleOpenDraft} /> : null}
          {view.kind === 'sent' ? <SentTab /> : null}
          {view.kind === 'templates' ? <TemplatesTab /> : null}
          {view.kind === 'bulk' ? <BulkSendTab /> : null}
          {view.kind === 'sequences' ? <SequencesTab /> : null}
          {/* A link to the company settings opened by someone without them: nothing to load. */}
          {view.kind === 'settings' && can('email.setari') ? <SettingsTab /> : null}
          {view.kind === 'mysettings' ? <MySettingsTab /> : null}
        </div>
      </div>

      <SidebarDrawer open={sidebarOpen} onClose={() => setSidebarOpen(false)} title={t('email:sidebar.menu')}>
        <EmailSidebar
          current={view}
          onNavigate={navigate}
          onCompose={() => {
            setSidebarOpen(false)
            openCompose({ kind: 'new' })
          }}
        />
      </SidebarDrawer>

      {/* On a phone the sidebar with "Compose" is a tap away behind the menu; the thumb gets it here. */}
      {can('email.trimitere') && view.kind === 'mailbox' && !searchParams.get('thread') ? (
        <Fab icon={<PenLine className="h-5 w-5" />} label={t('email:compose.title')} onClick={() => openCompose({ kind: 'new' })} />
      ) : null}
      <ComposeWindows />
    </div>
  )
}
