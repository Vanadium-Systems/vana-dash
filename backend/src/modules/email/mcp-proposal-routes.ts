import { and, eq, inArray, isNull } from 'drizzle-orm'
import type { FastifyInstance } from 'fastify'
import type { ZodTypeProvider } from 'fastify-type-provider-zod'
import { z } from 'zod'
import { patchMessage } from './inbound-service.js'
import { mailboxAddresses, messageVisibleTo } from './mailboxes.js'
import { db } from '../../shared/db/client.js'
import { apiTokens, emailMessages } from '../../shared/db/schema/index.js'
import { recordAudit } from '../../shared/lib/audit.js'
import { tokenFeatures } from '../../shared/lib/api-tokens.js'
import { fail } from '../../shared/lib/http-error.js'
import { MoveEmailProposalSchema } from '../../shared/lib/mcp-proposal-input.js'
import { claimMcpProposal, finishMcpProposal, getMcpProposal, listPendingMcpProposals, readMcpSnapshot, rejectMcpProposal } from '../../shared/lib/mcp-proposal-storage.js'

const Params = z.object({ id: z.string().uuid() })
const Body = z.object({ snapshotHash: z.string().regex(/^[a-f0-9]{64}$/) }).strict()

function preview(toolName: string, input: string | null) {
  if (toolName !== 'move_email' || input === null) return null
  try {
    const parsed = MoveEmailProposalSchema.safeParse(JSON.parse(input))
    return parsed.success ? parsed.data : null
  } catch {
    return null
  }
}

export async function mcpProposalRoutes(app: FastifyInstance) {
  const server = app.withTypeProvider<ZodTypeProvider>()
  server.get('/api/assistant/actions/mcp', { preHandler: [app.authenticate] }, async (req, reply) => {
    // Approval only from a browser session: a token must not approve its own proposals.
    // Proposals and tokens are read for req.me only, so a colleague sees and approves just theirs.
    if (req.apiToken) return fail(reply, 403, 'FORBIDDEN')
    const rows = await listPendingMcpProposals(req.me.id)
    const proposals = rows.flatMap((row) => {
      const payload = preview(row.toolName, readMcpSnapshot(row.toolInput, row.snapshotHash))
      return payload ? [{ id: row.id, toolName: row.toolName, snapshotHash: row.snapshotHash, expiresAt: row.expiresAt, payload }] : []
    })
    const ids = proposals.map((proposal) => proposal.payload.message_id)
    const targets = ids.length ? await db.select({ id: emailMessages.id, subject: emailMessages.subject, fromAddress: emailMessages.fromAddress, folder: emailMessages.folder })
      .from(emailMessages).where(and(inArray(emailMessages.id, ids), isNull(emailMessages.deletedAt), messageVisibleTo(await mailboxAddresses(req.me)))) : []
    const byId = new Map(targets.map(({ id, ...target }) => [id, target]))
    return { success: true, data: proposals.map((proposal) => {
      const target = byId.get(proposal.payload.message_id)
      return target ? { ...proposal, target } : proposal
    }) }
  })

  server.post('/api/assistant/actions/mcp/:id/confirm', {
    preHandler: [app.authenticate], schema: { params: Params, body: Body },
  }, async (req, reply) => {
    // Approval only from a browser session: a token must not approve its own proposals.
    // Proposals and tokens are read for req.me only, so a colleague sees and approves just theirs.
    if (req.apiToken) return fail(reply, 403, 'FORBIDDEN')
    const action = await getMcpProposal(req.me.id, req.params.id)
    if (!action || action.snapshotHash !== req.body.snapshotHash || !preview(action.toolName, readMcpSnapshot(action.toolInput, action.snapshotHash))) {
      return fail(reply, 404, 'ASSISTANT_ACTION_GONE')
    }
    const [token] = await db.select().from(apiTokens).where(and(eq(apiTokens.id, action.mcpTokenId!), eq(apiTokens.userId, req.me.id)))
    if (!token || token.revokedAt || (token.expiresAt && token.expiresAt <= new Date()) || !tokenFeatures(req.me, token.features).includes('email.view')) {
      return fail(reply, 403, 'FORBIDDEN')
    }
    const claimed = await claimMcpProposal(action.id, req.body.snapshotHash)
    if (!claimed) return fail(reply, 409, 'ASSISTANT_ACTION_GONE')
    try {
      const payload = preview(claimed.toolName, claimed.toolInput)
      if (!payload || !(await patchMessage(req.me, payload.message_id, { folder: payload.folder }))) {
        await finishMcpProposal(action.id, 'failed')
        await auditOutcome(app, action.id, 'failed')
        return fail(reply, 404, 'NOT_FOUND')
      }
      await finishMcpProposal(action.id, 'confirmed')
      await auditOutcome(app, action.id, 'confirmed')
      return { success: true, data: { id: action.id, status: 'confirmed' } }
    } catch (err) {
      await finishMcpProposal(action.id, 'failed')
      await auditOutcome(app, action.id, 'failed')
      throw err
    }
  })

  server.post('/api/assistant/actions/mcp/:id/reject', {
    preHandler: [app.authenticate], schema: { params: Params, body: Body },
  }, async (req, reply) => {
    // Approval only from a browser session: a token must not approve its own proposals.
    // Proposals and tokens are read for req.me only, so a colleague sees and approves just theirs.
    if (req.apiToken) return fail(reply, 403, 'FORBIDDEN')
    const action = await getMcpProposal(req.me.id, req.params.id)
    if (!action || action.snapshotHash !== req.body.snapshotHash || !preview(action.toolName, readMcpSnapshot(action.toolInput, action.snapshotHash))) {
      return fail(reply, 404, 'ASSISTANT_ACTION_GONE')
    }
    const rejected = await rejectMcpProposal(action.id, req.body.snapshotHash)
    if (!rejected) return fail(reply, 409, 'ASSISTANT_ACTION_GONE')
    await auditOutcome(app, action.id, 'rejected')
    return { success: true, data: { id: action.id, status: 'rejected' } }
  })
}

async function auditOutcome(app: FastifyInstance, id: string, status: 'confirmed' | 'rejected' | 'failed') {
  try {
    await recordAudit({ action: `assistant.mcp_proposal_${status}`, entityType: 'assistant_pending_action', entityId: id })
  } catch (err) {
    app.log.error({ err, proposalId: id }, 'Could not record proposal outcome')
  }
}
