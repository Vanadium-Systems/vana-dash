import { CircleHelp } from 'lucide-react'
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import { Link, useInRouterContext, useLocation } from 'react-router-dom'
import { guideRouteOf } from '@/modules/help/guide-route'
import { useMe } from '@/shared/hooks/use-me'
import { t } from '@/shared/lib/i18n'

interface PageHeaderProps {
  title: string
  // ReactNode, nu doar string — câteva pagini au nevoie de conținut viu sub titlu (breadcrumbs
  // interactive în Arhivă, nu doar text static).
  description?: ReactNode
  actions?: ReactNode
}

/**
 * Pagini contopite sub un singur item de navigație (DESIGN.md: Financiar + Rapoarte, Notițe +
 * Plan + Wishlist, Investiții = Crypto + Acțiuni). Gazda din App.tsx pune titlul secțiunii și
 * tab-urile aici; pagina își păstrează header-ul și acțiunile, fără să știe că e găzduită.
 */
export const PageSectionContext = createContext<{ title: string; nav: ReactNode } | null>(null)

// Primitivă lipsă (16+ module reinventau individual <h1 className="text-2xl font-semibold tracking-title">
// fără subtitlu/acțiuni) — rulată pe toate paginile de nivel top, înlocuiește markup-ul
// hand-rolled ca "bogăția" vizuală a unei pagini să vină din design, nu din accident.
export function PageHeader({ title, description, actions }: PageHeaderProps) {
  const section = useContext(PageSectionContext)
  const inRouter = useInRouterContext()
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-semibold tracking-title">{section?.title ?? title}</h1>
            {inRouter ? <PageGuidesLink /> : null}
          </div>
          {description ? <div className="mt-1 text-sm text-muted-foreground">{description}</div> : null}
        </div>
        {actions ? <div className="flex min-w-0 flex-wrap items-center gap-2">{actions}</div> : null}
      </div>
      {section?.nav}
    </div>
  )
}

/** „?” lângă titlu, doar pe paginile care au ghiduri pentru funcționalitățile omului. */
export function PageGuidesLink() {
  const { pathname } = useLocation()
  const { can } = useMe()
  // The guides are ~90 kB of text: loaded after the first paint, not in the entry chunk.
  const [guides, setGuides] = useState<typeof import('@/modules/help/guides') | null>(null)
  useEffect(() => {
    void import('@/modules/help/guides').then(setGuides)
  }, [])
  const route = guideRouteOf(pathname)
  if (!guides?.visibleGuides(can).some((guide) => guide.route === route)) return null
  return (
    <Link
      to={`/help?pagina=${encodeURIComponent(route)}`}
      aria-label={t('common:guides.forThisPage')}
      title={t('common:guides.forThisPage')}
      className="rounded-md p-1 text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <CircleHelp className="h-4 w-4" aria-hidden="true" />
    </Link>
  )
}
