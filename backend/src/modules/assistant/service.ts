import { and, asc, desc, eq, gt, lt } from 'drizzle-orm'
import type Anthropic from '@anthropic-ai/sdk'
import { db } from '../../shared/db/client.js'
import { assistantConversations, assistantMessages, assistantPendingActions } from '../../shared/db/schema/index.js'
import { loadSessionUser, userName, type SessionUser } from '../../shared/lib/session.js'
import { buildAssistantTools, confirmExecutors, toolFeature, type PendingConfirmation } from './tools/index.js'
import { checkQuota, recordUsage } from './quota.js'
import type { AssistantModelId } from './models.js'
import { localSystemPrompt, systemPrompt } from './system-prompt.js'
import { repairHistory } from './history.js'
import { toNeutralTools, buildActiveProvider, resolveModel, type AssistantProviderId } from './providers/index.js'
import { getCompany } from '../../shared/lib/company.js'
import { errorMessage, HttpError } from '../../shared/lib/http-error.js'
import { tr } from '../../shared/lib/i18n.js'
import { toolFailureText } from './tool-error.js'

export type { AssistantModelId } from './models.js'

const PENDING_ACTION_TTL_MS = 15 * 60 * 1000
const TITLE_MAX_LEN = 60

export async function createConversation(me: SessionUser, model?: AssistantModelId, provider?: AssistantProviderId) {
  const [row] = await db.insert(assistantConversations).values({ ownerUserId: me.id, model, provider }).returning()
  return row!
}

export async function listConversations(me: SessionUser) {
  return db
    .select()
    .from(assistantConversations)
    .where(eq(assistantConversations.ownerUserId, me.id))
    .orderBy(desc(assistantConversations.lastMessageAt))
}

// Ștergerea e fizică, nu soft — conversațiile sunt chat, nu documente; mesajele și acțiunile
// pending pleacă prin cascade (FK onDelete cascade pe ambele tabele).
export async function deleteConversation(me: SessionUser, id: string) {
  const [row] = await db
    .delete(assistantConversations)
    .where(and(eq(assistantConversations.id, id), eq(assistantConversations.ownerUserId, me.id)))
    .returning({ id: assistantConversations.id })
  return row ?? null
}

export async function updateConversationModel(me: SessionUser, id: string, model: AssistantModelId, provider?: AssistantProviderId) {
  const [row] = await db
    .update(assistantConversations)
    .set(provider ? { model, provider, updatedAt: new Date() } : { model, updatedAt: new Date() })
    .where(and(eq(assistantConversations.id, id), eq(assistantConversations.ownerUserId, me.id)))
    .returning()
  return row
}

export async function listConversationMessages(conversationId: string) {
  return db
    .select()
    .from(assistantMessages)
    .where(eq(assistantMessages.conversationId, conversationId))
    .orderBy(asc(assistantMessages.createdAt))
}

export type AssistantSseEvent =
  | { type: 'text_delta'; text: string }
  | { type: 'tool_call'; toolName: string }
  | { type: 'confirm_required'; actionId: string; toolName: string; toolInput: unknown; summary: string }
  | { type: 'entity_refs'; refs: EntityRef[] }
  | { type: 'done'; outputTokens?: number; generationMs?: number }
  | { type: 'error'; code: string; message: string }

/** The error event of a turn: our own errors keep their code, anything else is logged and gets `fallbackCode`. */
export function errorEvent(err: unknown, fallbackCode: string): Extract<AssistantSseEvent, { type: 'error' }> {
  if (err instanceof HttpError) return { type: 'error', code: err.code, message: errorMessage(err.code, err.params, err.statusCode) }
  console.error('[assistant] turn failed', err)
  return { type: 'error', code: fallbackCode, message: errorMessage(fallbackCode) }
}

// Referință la o entitate citată de asistent (Contract A) — chip clickabil în UI.
export interface EntityRef {
  ref: string
  label: string
}

const ENTITY_REF_PATTERN = /\[\[([a-z_-]+:[^\]|]+)\|([^\]]+)\]\]/g

/** Extrage referințele `[[type:id|etichetă]]` dintr-un text — folosit pt. evenimentul SSE
 *  `entity_refs` (mesajul live) și de FE pt. mesajele din istoric (parsare pe client). */
export function extractEntityRefs(text: string): EntityRef[] {
  const refs = new Map<string, EntityRef>()
  for (const match of text.matchAll(ENTITY_REF_PATTERN)) {
    const ref = match[1]!
    if (!refs.has(ref)) refs.set(ref, { ref, label: match[2]! })
  }
  return [...refs.values()]
}

async function persistPendingActions(conversationId: string, pending: PendingConfirmation[]) {
  const events: AssistantSseEvent[] = []
  for (const p of pending) {
    const [row] = await db
      .insert(assistantPendingActions)
      .values({
        conversationId,
        toolName: p.toolName,
        toolInput: p.toolInput,
        toolUseId: p.toolUseId,
        expiresAt: new Date(Date.now() + PENDING_ACTION_TTL_MS),
      })
      .returning()
    events.push({ type: 'confirm_required', actionId: row!.id, toolName: p.toolName, toolInput: p.toolInput, summary: p.summary })
  }
  return events
}

export interface PageContext {
  route: string
  title?: string
  snippet?: string
}

// Runs a conversation turn: persists the user message, orchestrates the tool runner
// ("auto" tools run immediately, "confirm" tools are queued), persists the assistant reply
// and intermediate messages, and yields SSE events.
export async function* runConversationTurn(
  conversationId: string,
  userText: string,
  pageContext?: PageContext,
): AsyncGenerator<AssistantSseEvent> {
  await db.insert(assistantMessages).values({ conversationId, role: 'user', content: [{ type: 'text', text: userText }] })

  // Titlu automat din primul mesaj — doar dacă nu are deja unul (nu suprascriem un titlu
  // setat anterior). Fără asta, lista de conversații ar arăta doar UUID-uri needescifrabile.
  const [conversation] = await db.select().from(assistantConversations).where(eq(assistantConversations.id, conversationId))
  const title = conversation?.title ?? userText.slice(0, TITLE_MAX_LEN)
  await db
    .update(assistantConversations)
    .set({ lastMessageAt: new Date(), title })
    .where(eq(assistantConversations.id, conversationId))

  yield* driveTurn(
    conversationId,
    conversation?.model as AssistantModelId | null,
    conversation?.provider,
    await loadHistoryForApi(conversationId),
    pageContext,
  )
}

// Continuă conversația după ce Stefan a confirmat/respins o acțiune — injectează rezultatul
// ca mesaj de sistem (tool_result-ul deja persistat de handleConfirm/handleReject) și lasă
// modelul să reia natural.
export async function continueAfterAction(conversationId: string): Promise<AsyncGenerator<AssistantSseEvent>> {
  const [conversation] = await db.select().from(assistantConversations).where(eq(assistantConversations.id, conversationId))
  return driveTurn(conversationId, conversation?.model as AssistantModelId | null, conversation?.provider, await loadHistoryForApi(conversationId))
}

/** Someone else's action answers like a missing one, so the id does not leak that it exists. */
export async function ownsConversation(me: SessionUser, conversationId: string) {
  const [row] = await db
    .select({ id: assistantConversations.id })
    .from(assistantConversations)
    .where(and(eq(assistantConversations.id, conversationId), eq(assistantConversations.ownerUserId, me.id)))
  return Boolean(row)
}

/** Autorul conversației, cu funcționalitățile lui recalculate acum (nule dacă n-are user). */
async function conversationOwner(conversationId: string) {
  const [conversation] = await db
    .select({ ownerUserId: assistantConversations.ownerUserId })
    .from(assistantConversations)
    .where(eq(assistantConversations.id, conversationId))
  if (!conversation?.ownerUserId) throw new Error(tr('errors.assistant.conversationNoAuthor'))
  const user = await loadSessionUser(conversation.ownerUserId)
  if (!user) throw new Error(tr('errors.assistant.authorGone'))
  return user
}

async function loadHistoryForApi(conversationId: string) {
  const rows = await listConversationMessages(conversationId)
  return repairHistory(rows.map((r) => ({ role: r.role, content: r.content }) as Anthropic.Beta.Messages.BetaMessageParam))
}

async function* driveTurn(
  conversationId: string,
  model: AssistantModelId | null | undefined,
  providerOverride: string | null | undefined,
  messages: Anthropic.Beta.Messages.BetaMessageParam[],
  pageContext?: PageContext,
): AsyncGenerator<AssistantSseEvent> {
  const pending: PendingConfirmation[] = []
  // Drepturile se recalculează la fiecare tur (C2): dacă între timp i s-a oprit o
  // funcționalitate, tool-ul dispare din lista trimisă modelului.
  const user = await conversationOwner(conversationId)
  const quota = await checkQuota(user)
  if (!quota.ok) {
    yield { type: 'error', code: quota.code, message: quota.message }
    return
  }
  let providerSetup: Awaited<ReturnType<typeof buildActiveProvider>>
  let effectiveModel: string
  try {
    providerSetup = await buildActiveProvider(providerOverride)
    effectiveModel = await resolveModel(model ?? null, providerSetup.id)
  } catch (err) {
    yield errorEvent(err, 'ASSISTANT_PROVIDER_FAILED')
    return
  }
  const { provider, id: providerId } = providerSetup
  // Local models only see what the person types: no tools, so no company data leaves for them.
  const isLocal = providerId === 'local'
  const companyName = (await getCompany()).profile.name
  const tools = isLocal
    ? []
    : toNeutralTools(await buildAssistantTools({ onConfirmRequired: (p) => pending.push(p), conversationId, user }))

  const baseSystem = isLocal ? localSystemPrompt(user, companyName) : systemPrompt(user, companyName)
  const pageContextNote = pageContext
    ? `\n\nThe user is currently viewing route "${pageContext.route}"${pageContext.title ? ` (${pageContext.title})` : ''}.${pageContext.snippet ? `\nVisible page excerpt:\n${pageContext.snippet}` : ''}`
    : ''

  let fullText = ''
  let producedContent = false
  let spentInputTokens = 0
  let spentOutputTokens = 0
  // Speed counter: only the time a turn spends producing text counts, from its first text
  // delta to its turn_end, so tool runs and the wait for the first token do not lower the
  // rate. shortcut: without provider usage a text delta counts as one token (llama-server
  // streams about one token per delta), exact once usage arrives.
  let turnStartedAt: number | null = null
  let turnDeltas = 0
  let timedOutputTokens = 0
  let generationMs = 0
  try {
    for await (const event of provider.streamTurn({
      model: effectiveModel,
      system: baseSystem + pageContextNote,
      tools,
      messages,
      shouldStopAfterTurn: () => pending.length > 0,
    })) {
      if (event.type === 'text_delta') {
        fullText += event.text
        turnStartedAt ??= Date.now()
        turnDeltas += 1
        yield { type: 'text_delta', text: event.text }
      }
      if (event.type === 'tool_call') yield { type: 'tool_call', toolName: event.toolName }
      if (event.type === 'turn_end' && event.content.length > 0) {
        await db.insert(assistantMessages).values({
          conversationId,
          role: 'assistant',
          content: event.content,
          inputTokens: event.usage?.inputTokens ?? null,
          outputTokens: event.usage?.outputTokens ?? null,
        })
        spentInputTokens += event.usage?.inputTokens ?? 0
        spentOutputTokens += event.usage?.outputTokens ?? 0
        producedContent = true
      }
      if (event.type === 'turn_end') {
        if (turnStartedAt !== null) {
          generationMs += Date.now() - turnStartedAt
          timedOutputTokens += event.usage?.outputTokens || turnDeltas
        }
        turnStartedAt = null
        turnDeltas = 0
      }
      if (event.type === 'tool_results' && event.content.length > 0) {
        await db.insert(assistantMessages).values({ conversationId, role: 'user', content: event.content })
      }
    }
  } catch (err) {
    yield errorEvent(err, 'ASSISTANT_PROVIDER_FAILED')
    return
  }
  // Consumul se numără după ce modelul a răspuns (usage vine per tur), ca un tur eșuat să nu
  // consume din plafon. Ridică și alerta de 80% la Stefan, dacă e cazul.
  await recordUsage(user, spentInputTokens, spentOutputTokens)
  if (!producedContent) {
    yield { type: 'error', code: 'ASSISTANT_NO_ANSWER', message: errorMessage('ASSISTANT_NO_ANSWER') }
    return
  }

  for (const event of await persistPendingActions(conversationId, pending)) {
    yield event
  }
  // Referințele entităților citate — după `done`, înainte de închiderea stream-ului (Contract A),
  // ca FE să poată pune chips dedesubtul mesajului live fără să reparseze textul.
  const refs = extractEntityRefs(fullText)
  if (refs.length > 0) yield { type: 'entity_refs', refs }
  yield generationMs > 0 ? { type: 'done', outputTokens: timedOutputTokens, generationMs } : { type: 'done' }
}

export async function confirmPendingAction(
  me: SessionUser,
  actionId: string,
): Promise<{ ok: true; conversationId: string } | { ok: false; code: string; params?: Record<string, string> }> {
  const [action] = await db
    .select()
    .from(assistantPendingActions)
    .where(and(eq(assistantPendingActions.id, actionId), eq(assistantPendingActions.status, 'pending')))
  if (!action?.conversationId || !(await ownsConversation(me, action.conversationId))) {
    return { ok: false, code: 'ASSISTANT_ACTION_GONE' }
  }
  if (action.expiresAt < new Date()) {
    const expired = await db.update(assistantPendingActions).set({ status: 'expired', updatedAt: new Date() })
      .where(and(eq(assistantPendingActions.id, action.id), eq(assistantPendingActions.status, 'pending'))).returning({ id: assistantPendingActions.id })
    return { ok: false, code: expired.length ? 'ASSISTANT_ACTION_EXPIRED' : 'ASSISTANT_ACTION_GONE' }
  }

  const executor = confirmExecutors[action.toolName]
  if (!executor) return { ok: false, code: 'ASSISTANT_TOOL_UNKNOWN', params: { name: action.toolName } }

  const user = await conversationOwner(action.conversationId)
  // Drepturile se verifică din nou aici, nu doar la înregistrare: acțiunea poate avea 15 minute,
  // timp în care funcționalitatea de care depinde i-a fost oprită (C2 — asistentul nu e o
  // ocolire a guard-ului nici pe calea confirmării).
  const feature = toolFeature(action.toolName)
  if (feature && !user.features.includes(feature)) {
    const expired = await db
      .update(assistantPendingActions)
      .set({ status: 'expired', updatedAt: new Date() })
      .where(and(eq(assistantPendingActions.id, action.id), eq(assistantPendingActions.status, 'pending')))
      .returning({ id: assistantPendingActions.id })
    return expired.length ? { ok: false, code: 'ASSISTANT_ACTION_NOT_ALLOWED', params: { feature } } : { ok: false, code: 'ASSISTANT_ACTION_GONE' }
  }

  const claimed = await db.update(assistantPendingActions)
    .set({ status: 'confirmed', updatedAt: new Date() })
    .where(and(eq(assistantPendingActions.id, action.id), eq(assistantPendingActions.status, 'pending'), gt(assistantPendingActions.expiresAt, new Date())))
    .returning({ id: assistantPendingActions.id })
  if (!claimed.length) return { ok: false, code: 'ASSISTANT_ACTION_GONE' }

  let resultText: string
  try {
    // Al doilea argument = contextul acțiunii persistate — tool-urile care se ancorează în
    // conversația curentă (schedule_report) îl folosesc, restul îl ignoră.
    const result = await executor(action.toolInput as never, {
      conversationId: action.conversationId,
      user,
    })
    resultText = tr('errors.assistant.actionDone', { result: JSON.stringify(result) })
  } catch (err) {
    resultText = tr('errors.assistant.actionFailed', { message: toolFailureText(err) })
  }

  await db.insert(assistantMessages).values({
    conversationId: action.conversationId,
    role: 'user',
    content: [
      {
        type: 'tool_result',
        tool_use_id: action.toolUseId,
        content: resultText,
      },
    ],
  })

  return { ok: true, conversationId: action.conversationId }
}

export async function rejectPendingAction(
  me: SessionUser,
  actionId: string,
): Promise<{ ok: true; conversationId: string } | { ok: false; code: string; params?: Record<string, string> }> {
  const [action] = await db
    .select()
    .from(assistantPendingActions)
    .where(and(eq(assistantPendingActions.id, actionId), eq(assistantPendingActions.status, 'pending')))
  if (!action?.conversationId || !(await ownsConversation(me, action.conversationId))) {
    return { ok: false, code: 'ASSISTANT_ACTION_GONE' }
  }

  const author = await conversationOwner(action.conversationId)

  const claimed = await db
    .update(assistantPendingActions)
    .set({ status: 'rejected', updatedAt: new Date() })
    .where(and(eq(assistantPendingActions.id, action.id), eq(assistantPendingActions.status, 'pending')))
    .returning({ id: assistantPendingActions.id })
  if (!claimed.length) return { ok: false, code: 'ASSISTANT_ACTION_GONE' }

  await db.insert(assistantMessages).values({
    conversationId: action.conversationId,
    role: 'user',
    content: [
      {
        type: 'tool_result',
        tool_use_id: action.toolUseId,
        content: tr('errors.assistant.actionRejected', { author: userName(author) }),
      },
    ],
  })

  return { ok: true, conversationId: action.conversationId }
}

// Cron — vezi jobs/assistant-cleanup.ts.
export async function expirePendingActions() {
  const result = await db
    .update(assistantPendingActions)
    .set({ status: 'expired', updatedAt: new Date() })
    .where(and(eq(assistantPendingActions.status, 'pending'), lt(assistantPendingActions.expiresAt, new Date())))
    .returning({ id: assistantPendingActions.id })
  return result.length
}
