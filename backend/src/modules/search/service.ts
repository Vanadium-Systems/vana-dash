import { and, desc, ilike, isNull, ne, or, sql } from 'drizzle-orm'
import { db } from '../../shared/db/client.js'
import { emailThreads, financialRecords, prospectArchives, prospectContactPoints, prospectPeople, prospects, users } from '../../shared/db/schema/index.js'
import { escapeLike, foldDiacritics, PROSPECT_ID, visibleProspectsWhere } from '../../shared/lib/prospect-access.js'
import { getCompanyTimeZone } from '../../shared/lib/company.js'
import type { SessionUser } from '../../shared/lib/session.js'
import { searchFiles } from '../archive/service.js'
import { searchOwnNotes } from '../notes/service.js'
import { searchEvents } from '../calendar/service.js'
import { mailboxAddresses, threadVisibleTo } from '../email/mailboxes.js'
import { tr } from '../../shared/lib/i18n.js'
import { INTL_TAG } from '../../shared/lib/locale.js'
import { currentLocale } from '../../shared/lib/request-context.js'

// Căutarea din Ctrl K (PLAN.md C2, BE-9). Fiecare grupă de rezultate poartă funcționalitatea
// care o deschide: grupa fără funcționalitate nu e interogată deloc (nici goală nu apare), iar
// emailul e filtrat și pe cutiile omului. Serverul decide ce vede omul — Ctrl K nu e o scurgere
// printr-o rută nouă necuplată.

export interface SearchItem {
  id: string
  label: string
  sublabel: string | null
  /** Unde duce rezultatul în UI. */
  to: string
}

export interface SearchGroup {
  group: string
  /** Funcționalitatea care a produs grupa — frontendul o știe deja, nu o ascunde. */
  feature: string
  items: SearchItem[]
}

export interface SearchOptions {
  limit?: number
}

const DEFAULT_LIMIT = 5
const MAX_LIMIT = 10

async function searchInvoices(term: string, limit: number): Promise<SearchGroup | null> {
  const like = `%${term}%`
  const rows = await db
    .select({
      id: financialRecords.id,
      documentNumber: financialRecords.documentNumber,
      counterpartyName: financialRecords.counterpartyName,
      direction: financialRecords.direction,
    })
    .from(financialRecords)
    .where(
      and(
        isNull(financialRecords.deletedAt),
        ne(financialRecords.type, 'proforma'),
        or(ilike(financialRecords.documentNumber, like), ilike(financialRecords.counterpartyName, like)),
      ),
    )
    .orderBy(desc(financialRecords.issuedAt))
    .limit(limit)
  if (rows.length === 0) return null
  return {
    group: tr('search.groups.invoices'),
    feature: 'facturi.view',
    items: rows.map((r) => ({
      id: r.id,
      label: r.documentNumber ?? `#${r.id.slice(0, 8)}`,
      sublabel: [r.direction === 'out' ? tr('search.invoice.issued') : tr('search.invoice.received'), r.counterpartyName].filter(Boolean).join(' · ') || null,
      to: `/accounting/records/${r.id}`,
    })),
  }
}

async function searchProspects(me: SessionUser, term: string, limit: number): Promise<SearchGroup | null> {
  const canCreate = me.features.includes('clienti.prospectare')
  const like = `%${escapeLike(term.toLowerCase())}%`
  const fold = foldDiacritics
  const folded = `%${escapeLike(term.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, ''))}%`
  const rows = await db
    .select({
      id: prospects.id,
      name: prospects.name,
      cif: prospects.cif,
      status: prospects.status,
      ownerName: sql<string | null>`(SELECT coalesce(nullif(u."display_name", ''), u."email") FROM ${users} u WHERE u."id" = ${prospects.assignedUserId})`,
      person: sql<string | null>`(SELECT pp."name" FROM ${prospectPeople} pp WHERE pp."prospect_id" = ${PROSPECT_ID} AND pp."deleted_at" IS NULL AND ${fold(sql`pp."name"`)} LIKE ${folded} LIMIT 1)`,
      contactValue: sql<string | null>`(SELECT cp."value" FROM ${prospectContactPoints} cp WHERE cp."prospect_id" = ${PROSPECT_ID} AND cp."deleted_at" IS NULL AND cp."value_normalized" LIKE ${like} LIMIT 1)`,
    })
    .from(prospects)
    .where(
      and(
        isNull(prospects.deletedAt),
        visibleProspectsWhere(me),
        sql`NOT EXISTS (SELECT 1 FROM ${prospectArchives} WHERE ${prospectArchives.prospectId} = ${PROSPECT_ID} AND ${prospectArchives.userId} = ${me.id})`,
        sql`(${fold(sql`${prospects.name}`)} LIKE ${folded}
          OR ${prospects.cifNormalized} LIKE ${'%' + escapeLike(term.toUpperCase().replace(/^\s*RO|\s/gi, '')) + '%'}
          OR EXISTS (SELECT 1 FROM ${prospectPeople} pp WHERE pp."prospect_id" = ${PROSPECT_ID} AND pp."deleted_at" IS NULL AND ${fold(sql`pp."name"`)} LIKE ${folded})
          OR EXISTS (SELECT 1 FROM ${prospectContactPoints} cp WHERE cp."prospect_id" = ${PROSPECT_ID} AND cp."deleted_at" IS NULL AND cp."value_normalized" LIKE ${like}))`,
      ),
    )
    .orderBy(desc(prospects.updatedAt))
    .limit(limit)
  const items: SearchItem[] = rows.map((r) => ({
    id: r.id,
    label: r.name,
    // The person or contact value that matched goes first, so it is clear why the row appeared.
    sublabel: [r.person ?? r.contactValue, r.cif, r.ownerName ?? tr('search.prospect.free')].filter(Boolean).join(' · ') || null,
    to: `/clients?prospect=${r.id}`,
  }))
  if (canCreate) {
    const isCui = /^(RO)?\s*\d+$/i.test(term)
    const query = isCui ? `new=${encodeURIComponent(term)}&newCui=${encodeURIComponent(term.replace(/^RO\s*/i, ''))}` : `new=${encodeURIComponent(term)}`
    items.push({ id: 'new-prospect', label: tr('search.prospect.new', { term }), sublabel: null, to: `/clients?${query}` })
  }
  if (items.length === 0) return null
  return { group: tr('search.groups.clients'), feature: 'clienti.view', items }
}

// A session built without its company is the platform owner's (see SessionUser.tenant).
async function companyZone(me: SessionUser): Promise<string> {
  return me.tenant?.timeZone ?? (await getCompanyTimeZone())
}

async function searchThreads(me: SessionUser, term: string, limit: number): Promise<SearchGroup | null> {
  // Adresele cutiilor se calculează o dată și se folosesc drept condiție pe fir, la fel ca în
  // lista de emailuri (BE-4) — un fir din cutia altcuia nu apare nici aici.
  const visible = threadVisibleTo(await mailboxAddresses(me))
  const timeZone = await companyZone(me)
  const like = `%${term}%`
  const rows = await db
    .select({ id: emailThreads.id, subject: emailThreads.subject, lastMessageAt: emailThreads.lastMessageAt })
    .from(emailThreads)
    .where(
      and(
        isNull(emailThreads.deletedAt),
        visible,
        or(ilike(emailThreads.subject, like), sql`EXISTS (SELECT 1 FROM unnest(${emailThreads.participants}) p WHERE p ILIKE ${like})`),
      ),
    )
    .orderBy(desc(emailThreads.lastMessageAt))
    .limit(limit)
  if (rows.length === 0) return null
  const intlTag = INTL_TAG[currentLocale()] ?? 'ro-RO'
  return {
    group: tr('search.groups.email'),
    feature: 'email.view',
    items: rows.map((r) => ({
      id: r.id,
      label: r.subject,
      sublabel: r.lastMessageAt.toLocaleString(intlTag, { timeZone, dateStyle: 'short', timeStyle: 'short' }),
      to: `/email?thread=${r.id}`,
    })),
  }
}

// Arhiva și calendarul își păstrează filtrul de acces în modulul lor (spațiu per om, share-uri,
// participanți); aici doar se formatează rezultatul, ca filtrul să nu existe în două locuri.
async function searchArchive(me: SessionUser, term: string, limit: number): Promise<SearchGroup | null> {
  const rows = (await searchFiles(me, term)).slice(0, limit)
  if (rows.length === 0) return null
  return {
    group: tr('search.groups.archive'),
    feature: 'arhiva.view',
    items: rows.map((r) => ({
      id: r.id,
      label: r.name,
      sublabel: r.folderPath.map((f) => f.name).join(' / ') || null,
      to: `/archive?folder=${r.folderId}&file=${r.id}`,
    })),
  }
}

// Notes are personal: the filter on the owner lives in the notes module, next to the query.
async function searchNotes(me: SessionUser, term: string, limit: number): Promise<SearchGroup | null> {
  const rows = await searchOwnNotes(me, term, limit)
  if (rows.length === 0) return null
  return {
    group: tr('search.groups.notes'),
    feature: 'notite.view',
    items: rows.map((r) => ({
      id: r.id,
      label: r.title || r.snippet || tr('search.untitledNote'),
      sublabel: r.title ? r.snippet || null : null,
      to: `/notes?note=${r.id}`,
    })),
  }
}

async function searchCalendar(me: SessionUser, term: string, limit: number): Promise<SearchGroup | null> {
  const rows = await searchEvents(me, term, limit)
  if (rows.length === 0) return null
  const timeZone = await companyZone(me)
  const intlTag = INTL_TAG[currentLocale()] ?? 'ro-RO'
  return {
    group: tr('search.groups.calendar'),
    feature: 'calendar.view',
    items: rows.map((r) => {
      const start = new Date(r.startAt)
      const when = start.toLocaleString(
        intlTag,
        r.allDay
          ? { timeZone, dateStyle: 'medium' }
          : { timeZone, dateStyle: 'medium', timeStyle: 'short' },
      )
      return {
        id: r.id,
        label: r.title,
        // Numele proprietarului doar când nu e calendarul omului — altfel ar fi zgomot.
        sublabel: r.ownerUserId === me.id ? when : `${when} · ${r.ownerName}`,
        // The day in the company's zone, not in UTC: an event at 00:30 would otherwise land on the day before.
        to: `/calendar?date=${start.toLocaleDateString('sv-SE', { timeZone })}&event=${r.id}`,
      }
    }),
  }
}

/** Grupele se interoghează în paralel, fiecare doar dacă omul are funcționalitatea ei. */
export async function search(me: SessionUser, q: string, options: SearchOptions = {}): Promise<SearchGroup[]> {
  const term = q.trim()
  if (term.length < 2) return []
  const limit = Math.min(Math.max(options.limit ?? DEFAULT_LIMIT, 1), MAX_LIMIT)

  const groups = await Promise.all([
    me.features.includes('facturi.view') ? searchInvoices(term, limit) : null,
    me.features.includes('clienti.view') ? searchProspects(me, term, limit) : null,
    me.features.includes('email.view') ? searchThreads(me, term, limit) : null,
    me.features.includes('arhiva.view') ? searchArchive(me, term, limit) : null,
    me.features.includes('calendar.view') ? searchCalendar(me, term, limit) : null,
    me.features.includes('notite.view') ? searchNotes(me, term, limit) : null,
  ])
  return groups.filter((g): g is SearchGroup => g !== null)
}
