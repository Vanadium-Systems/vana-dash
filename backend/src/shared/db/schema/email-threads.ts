import { boolean, numeric, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core'
import { standardColumns } from './helpers.js'
import { tenantColumns } from './tenant-column.js'

// Group of messages (inbound + outbound replies linked to one thread).
export const emailThreads = pgTable('email_threads', {
  ...tenantColumns,
  ...standardColumns,
  subject: text('subject').notNull(),
  // Distinct addresses seen in the thread.
  participants: text('participants').array().notNull(),
  lastMessageAt: timestamp('last_message_at', { withTimezone: true }).notNull(),
  // Local AI classification and on-demand summary (never sent to cloud providers).
  aiCategory: text('ai_category'),
  aiPriority: text('ai_priority'),
  aiConfidence: numeric('ai_confidence', { precision: 3, scale: 2 }),
  aiNeedsReply: boolean('ai_needs_reply'),
  aiClassifiedMessageId: uuid('ai_classified_message_id'),
  aiSummary: text('ai_summary'),
  aiSummaryLastMessageId: uuid('ai_summary_last_message_id'),
  aiUpdatedAt: timestamp('ai_updated_at', { withTimezone: true }),
})
