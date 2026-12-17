import { and, asc, eq, gte, isNotNull, isNull, lt, lte, ne, or } from 'drizzle-orm'
import { db } from '../../shared/db/client.js'
import { alerts, calendarEvents, contracts, financialRecords, prospectTasks, prospects } from '../../shared/db/schema/index.js'
import { listPendingMcpProposals } from '../../shared/lib/mcp-proposal-storage.js'
import type { SessionUser } from '../../shared/lib/session.js'

export type TodayItemKind =
  | 'invoice_due'
  | 'task'
  | 'event'
  | 'email_unanswered'
  | 'booking'
  | 'alert'
  | 'contract_to_sign'
  | 'agent_proposal'

export interface TodayItem {
  kind: TodayItemKind
  id: string
  title: string
  at: string | null
  to: string
  /** Only on kind 'task': what the done dialog needs without a second request. */
  taskKind?: string
  prospectId?: string
  prospectName?: string
}

const CATEGORY_LIMIT = 10

async function listTodayTasks(me: SessionUser, endOfToday: Date): Promise<TodayItem[]> {
  if (!me.features.includes('clienti.view')) return []
  const rows = await db
    .select({
      id: prospectTasks.id,
      title: prospectTasks.title,
      dueAt: prospectTasks.dueAt,
      taskKind: prospectTasks.kind,
      prospectId: prospectTasks.prospectId,
      prospectName: prospects.name,
    })
    .from(prospectTasks)
    .innerJoin(prospects, eq(prospects.id, prospectTasks.prospectId))
    .where(
      and(
        eq(prospectTasks.assigneeUserId, me.id),
        isNull(prospectTasks.doneAt),
        isNull(prospectTasks.skippedAt),
        isNull(prospectTasks.deletedAt),
        lte(prospectTasks.dueAt, endOfToday),
      ),
    )
    .orderBy(asc(prospectTasks.dueAt))
    .limit(CATEGORY_LIMIT)

  return rows.map((row) => ({
    kind: 'task',
    id: row.id,
    title: row.title,
    at: row.dueAt.toISOString(),
    to: '/clients',
    taskKind: row.taskKind,
    prospectId: row.prospectId,
    prospectName: row.prospectName,
  }))
}

async function listTodayEvents(me: SessionUser, startOfToday: Date, endOfToday: Date): Promise<TodayItem[]> {
  if (!me.features.includes('calendar.view')) return []
  const rows = await db
    .select({
      id: calendarEvents.id,
      title: calendarEvents.title,
      startAt: calendarEvents.startAt,
    })
    .from(calendarEvents)
    .where(
      and(
        eq(calendarEvents.ownerUserId, me.id),
        isNull(calendarEvents.deletedAt),
        lte(calendarEvents.startAt, endOfToday),
        gte(calendarEvents.endAt, startOfToday),
      ),
    )
    .orderBy(asc(calendarEvents.startAt))
    .limit(CATEGORY_LIMIT)

  return rows.map((row) => ({
    kind: 'event',
    id: row.id,
    title: row.title,
    at: row.startAt.toISOString(),
    to: '/calendar',
  }))
}

async function listActiveAlerts(me: SessionUser, now: Date): Promise<TodayItem[]> {
  if (!me.features.includes('alerte.view')) return []
  const rows = await db
    .select({
      id: alerts.id,
      message: alerts.message,
      triggeredAt: alerts.triggeredAt,
    })
    .from(alerts)
    .where(
      and(
        isNull(alerts.deletedAt),
        isNull(alerts.acknowledgedAt),
        or(isNull(alerts.snoozedUntil), lt(alerts.snoozedUntil, now)),
      ),
    )
    .orderBy(asc(alerts.triggeredAt))
    .limit(CATEGORY_LIMIT)

  return rows.map((row) => ({
    kind: 'alert',
    id: row.id,
    title: row.message,
    at: row.triggeredAt.toISOString(),
    to: '/alerts',
  }))
}

async function listDueInvoices(me: SessionUser, endOfToday: Date): Promise<TodayItem[]> {
  if (!me.features.includes('facturi.view')) return []
  const rows = await db
    .select({
      id: financialRecords.id,
      documentNumber: financialRecords.documentNumber,
      counterpartyName: financialRecords.counterpartyName,
      description: financialRecords.description,
      dueAt: financialRecords.dueAt,
    })
    .from(financialRecords)
    .where(
      and(
        eq(financialRecords.type, 'invoice'),
        ne(financialRecords.paymentStatus, 'paid'),
        isNull(financialRecords.deletedAt),
        isNotNull(financialRecords.dueAt),
        lte(financialRecords.dueAt, endOfToday),
      ),
    )
    .orderBy(asc(financialRecords.dueAt))
    .limit(CATEGORY_LIMIT)

  return rows.map((row) => {
    const label = [row.documentNumber, row.counterpartyName].filter(Boolean).join(' — ')
    return {
      kind: 'invoice_due',
      id: row.id,
      title: label || row.description || row.id,
      at: row.dueAt ? row.dueAt.toISOString() : null,
      to: '/invoicing',
    }
  })
}

async function listContractsToSign(me: SessionUser): Promise<TodayItem[]> {
  if (!me.features.includes('facturi.contracte')) return []
  const rows = await db
    .select({
      id: contracts.id,
      title: contracts.title,
      counterpartyName: contracts.counterpartyName,
      updatedAt: contracts.updatedAt,
    })
    .from(contracts)
    .where(and(eq(contracts.status, 'to_sign'), isNull(contracts.deletedAt)))
    .orderBy(asc(contracts.updatedAt))
    .limit(CATEGORY_LIMIT)

  return rows.map((row) => ({
    kind: 'contract_to_sign',
    id: row.id,
    title: row.counterpartyName ? `${row.title} — ${row.counterpartyName}` : row.title,
    at: row.updatedAt.toISOString(),
    to: '/invoicing',
  }))
}

async function listPendingProposals(me: SessionUser): Promise<TodayItem[]> {
  if (!me.features.includes('asistent.view')) return []
  const rows = await listPendingMcpProposals(me.id)
  return rows.slice(0, CATEGORY_LIMIT).map((row) => ({
    kind: 'agent_proposal',
    id: row.id,
    title: row.toolName,
    at: row.createdAt.toISOString(),
    to: '/assistant',
  }))
}

/**
 * Aggregated "what I need to do today" list for the current user.
 * Runs all permitted category queries in parallel and returns items sorted chronologically.
 */
export async function getMeToday(me: SessionUser): Promise<{ items: TodayItem[] }> {
  const now = new Date()
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0)
  const endOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999)

  const [tasks, events, activeAlerts, dueInvoices, contractsToSign, proposals] = await Promise.all([
    listTodayTasks(me, endOfToday),
    listTodayEvents(me, startOfToday, endOfToday),
    listActiveAlerts(me, now),
    listDueInvoices(me, endOfToday),
    listContractsToSign(me),
    listPendingProposals(me),
  ])

  const items = [...tasks, ...events, ...activeAlerts, ...dueInvoices, ...contractsToSign, ...proposals]
  items.sort((a, b) => {
    if (a.at === null && b.at === null) return 0
    if (a.at === null) return 1
    if (b.at === null) return -1
    return a.at.localeCompare(b.at)
  })

  return { items }
}
