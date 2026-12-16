import { createHash, randomUUID } from 'node:crypto'
import { and, count, eq, gt, gte, isNotNull, sql } from 'drizzle-orm'
import { db } from '../db/client.js'
import { apiTokens, assistantPendingActions as actions } from '../db/schema/index.js'
import { recordAudit } from './audit.js'

const TTL_MS = 15 * 60_000
const WINDOW_MS = 60 * 60_000
const LIMIT = 10

function hash(value: string): string {
  return createHash('sha256').update(value).digest('hex')
}

export function readMcpSnapshot(input: unknown, snapshotHash: string | null): string | null {
  if (!input || typeof input !== 'object' || !('serialized' in input)) return null
  const { serialized } = input
  return typeof serialized === 'string' && hash(serialized) === snapshotHash ? serialized : null
}

export async function createMcpProposal(tokenId: string, toolName: string, payload: unknown) {
  const serialized = JSON.stringify(payload)
  if (serialized === undefined) throw new Error('MCP_PROPOSAL_INVALID_PAYLOAD')
  const snapshotHash = hash(serialized)
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${tokenId}))`)
    const now = new Date()
    const [existing] = await tx.select({ count: count() }).from(actions)
      .where(and(eq(actions.mcpTokenId, tokenId), gte(actions.createdAt, new Date(now.getTime() - WINDOW_MS))))
    if (existing!.count >= LIMIT) throw new Error('MCP_PROPOSAL_RATE_LIMIT')
    const [created] = await tx.insert(actions).values({
      mcpTokenId: tokenId,
      snapshotHash,
      toolName,
      toolInput: { serialized },
      toolUseId: randomUUID(),
      expiresAt: new Date(now.getTime() + TTL_MS),
    }).returning({ id: actions.id, expiresAt: actions.expiresAt, snapshotHash: actions.snapshotHash })
    await recordAudit({ action: 'assistant.mcp_proposal_created', entityType: 'assistant_pending_action', entityId: created!.id, executor: tx, changes: { tool: [null, toolName] } })
    return { id: created!.id, expiresAt: created!.expiresAt, snapshotHash }
  })
}

export async function getMcpProposalStatus(tokenId: string, id: string) {
  const [row] = await db.select({ id: actions.id, status: actions.status, expiresAt: actions.expiresAt })
    .from(actions).where(and(eq(actions.id, id), eq(actions.mcpTokenId, tokenId)))
  if (!row) return null
  return row.status === 'pending' && row.expiresAt <= new Date() ? { ...row, status: 'expired' as const } : row
}

export async function listPendingMcpProposals(ownerUserId: string) {
  return db.select({ action: actions }).from(actions).innerJoin(apiTokens, eq(actions.mcpTokenId, apiTokens.id))
    .where(and(eq(apiTokens.userId, ownerUserId), eq(actions.status, 'pending'), gt(actions.expiresAt, new Date())))
    .then((rows) => rows.map((row) => row.action))
}

export async function getMcpProposal(ownerUserId: string, id: string) {
  const [row] = await db.select({ action: actions }).from(actions).innerJoin(apiTokens, eq(actions.mcpTokenId, apiTokens.id))
    .where(and(eq(actions.id, id), eq(apiTokens.userId, ownerUserId)))
  return row?.action ?? null
}

export async function claimMcpProposal(id: string, snapshotHash: string) {
  return db.transaction(async (tx) => {
    const [row] = await tx.update(actions).set({ status: 'executing', updatedAt: new Date() })
      .where(and(eq(actions.id, id), isNotNull(actions.mcpTokenId), eq(actions.snapshotHash, snapshotHash), eq(actions.status, 'pending'), gt(actions.expiresAt, new Date())))
      .returning({ id: actions.id, toolName: actions.toolName, toolInput: actions.toolInput, mcpTokenId: actions.mcpTokenId })
    if (!row) return null
    const serialized = readMcpSnapshot(row.toolInput, snapshotHash)
    if (serialized === null) throw new Error('MCP_PROPOSAL_SNAPSHOT_MISMATCH')
    return { ...row, toolInput: serialized, mcpTokenId: row.mcpTokenId! }
  })
}

export async function rejectMcpProposal(id: string, snapshotHash: string) {
  const [row] = await db.update(actions).set({ status: 'rejected', updatedAt: new Date() })
    .where(and(eq(actions.id, id), isNotNull(actions.mcpTokenId), eq(actions.snapshotHash, snapshotHash), eq(actions.status, 'pending'), gt(actions.expiresAt, new Date())))
    .returning({ id: actions.id })
  return row ?? null
}

export async function finishMcpProposal(id: string, status: 'confirmed' | 'failed') {
  const [row] = await db.update(actions).set({ status, updatedAt: new Date() })
    .where(and(eq(actions.id, id), isNotNull(actions.mcpTokenId), eq(actions.status, 'executing')))
    .returning({ id: actions.id })
  return row ?? null
}
