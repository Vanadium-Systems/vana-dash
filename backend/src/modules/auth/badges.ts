import { and, eq, inArray, isNull, lt, ne, or, sql } from 'drizzle-orm'
import { db } from '../../shared/db/client.js'
import { alerts, conversationMembers, emailMessages, messages, notifications } from '../../shared/db/schema/index.js'
import type { SessionUser } from '../../shared/lib/session.js'
import { mailboxAddresses, messageVisibleTo } from '../../shared/lib/supplier-email-ingest.js'

export interface MeBadges {
  email: number
  chat: number
  alerts: number
  notifications: number
}

async function countUnreadEmail(me: SessionUser): Promise<number> {
  if (!me.features.includes('email.view')) return 0
  const mailboxScope = await mailboxAddresses(me)
  const visible = messageVisibleTo(mailboxScope)
  const [row] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(emailMessages)
    .where(
      and(
        eq(emailMessages.direction, 'in'),
        inArray(emailMessages.folder, ['inbox', 'spam']),
        isNull(emailMessages.deletedAt),
        visible,
        sql`${emailMessages.receivedAt} > COALESCE(
              (SELECT r.last_read_at FROM email_thread_reads r
                WHERE r.thread_id = ${emailMessages.threadId} AND r.user_id = ${me.id} AND r.deleted_at IS NULL),
              '-infinity'::timestamptz)`,
      ),
    )
  return row?.count ?? 0
}

async function countUnreadChat(me: SessionUser): Promise<number> {
  if (!me.features.includes('mesaje.view')) return 0
  const [row] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(conversationMembers)
    .innerJoin(
      messages,
      and(
        eq(messages.conversationId, conversationMembers.conversationId),
        ne(messages.authorUserId, conversationMembers.userId),
        isNull(messages.deletedAt),
        sql`${messages.createdAt} > coalesce(
              (SELECT m.created_at FROM messages m WHERE m.id = ${conversationMembers.lastReadMessageId}),
              ${conversationMembers.createdAt})`,
      ),
    )
    .where(and(eq(conversationMembers.userId, me.id), eq(conversationMembers.muted, false)))
  return row?.count ?? 0
}

async function countActiveAlerts(me: SessionUser): Promise<number> {
  if (!me.features.includes('alerte.view')) return 0
  const now = new Date()
  const [row] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(alerts)
    .where(and(isNull(alerts.acknowledgedAt), or(isNull(alerts.snoozedUntil), lt(alerts.snoozedUntil, now))))
  return row?.count ?? 0
}

async function countUnreadNotifications(me: SessionUser): Promise<number> {
  const [row] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(notifications)
    .where(and(eq(notifications.userId, me.id), isNull(notifications.deletedAt), isNull(notifications.readAt)))
  return row?.count ?? 0
}

/**
 * Aggregated sidebar/header badge counts for the current user.
 * Runs all four SQL COUNT(*) queries in parallel, gating each module by the user's features.
 */
export async function getMeBadges(me: SessionUser): Promise<MeBadges> {
  const [email, chat, alertsCount, notificationsCount] = await Promise.all([
    countUnreadEmail(me),
    countUnreadChat(me),
    countActiveAlerts(me),
    countUnreadNotifications(me),
  ])
  return {
    email,
    chat,
    alerts: alertsCount,
    notifications: notificationsCount,
  }
}
