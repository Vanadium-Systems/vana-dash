import { Fragment, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { isMac } from '@/shared/components/CommandPalette'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/shared/components/ui/dialog'
import { useActiveHotkeys, useHotkeys } from '@/shared/hooks/use-hotkeys'
import { t } from '@/shared/lib/i18n'

const KEY_NAMES: Record<string, string> = isMac
  ? { mod: '⌘', shift: '⇧', alt: '⌥', escape: 'Esc' }
  : { mod: 'Ctrl', shift: 'Shift', alt: 'Alt', escape: 'Esc' }

function keySteps(keys: string): string[][] {
  return keys
    .trim()
    .split(/\s+/)
    .map((step) => step.split('+').map((key) => KEY_NAMES[key.toLowerCase()] ?? key.toUpperCase()))
}

export function ShortcutsHelp() {
  const [open, setOpen] = useState(false)
  const navigate = useNavigate()
  useHotkeys([
    { keys: 'shift+?', label: t('common:shortcuts.help'), onKey: () => setOpen((current) => !current) },
    { keys: 'g h', label: t('common:shortcuts.goHome'), onKey: () => navigate('/') },
    { keys: 'g e', label: t('common:shortcuts.goEmail'), onKey: () => navigate('/email') },
    { keys: 'g m', label: t('common:shortcuts.goMessages'), onKey: () => navigate('/messages') },
    { keys: 'g c', label: t('common:shortcuts.goClients'), onKey: () => navigate('/clients') },
    { keys: 'g a', label: t('common:shortcuts.goAlerts'), onKey: () => navigate('/alerts') },
  ])
  const hotkeys = useActiveHotkeys()

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent aria-describedby={undefined}>
        <DialogHeader>
          <DialogTitle>{t('common:shortcuts.title')}</DialogTitle>
        </DialogHeader>
        <ul className="divide-y text-sm">
          {hotkeys.map((hotkey) => (
            <li key={hotkey.keys + hotkey.label} className="flex items-center justify-between gap-4 py-2">
              <span>{hotkey.label}</span>
              <span className="flex shrink-0 items-center gap-1">
                {keySteps(hotkey.keys).map((caps, stepIdx) => (
                  <Fragment key={`${hotkey.keys}-${stepIdx}`}>
                    {stepIdx > 0 ? <span className="text-xs text-muted-foreground">→</span> : null}
                    {caps.map((cap) => (
                      <kbd key={cap} className="min-w-6 rounded border bg-muted px-1.5 py-0.5 text-center font-sans text-xs">
                        {cap}
                      </kbd>
                    ))}
                  </Fragment>
                ))}
              </span>
            </li>
          ))}
        </ul>
      </DialogContent>
    </Dialog>
  )
}
