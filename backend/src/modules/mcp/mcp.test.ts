/**
 * POST /mcp over a personal API token: the tool list follows the token's features, tools reuse the
 * normal routes (so history names the token), and the endpoint refuses cookies and browsers.
 */
import argon2 from 'argon2'
import { eq, inArray } from 'drizzle-orm'
import { afterAll, describe, expect, it, vi } from 'vitest'

vi.mock('../../shared/lib/email.js', () => ({ sendEmail: vi.fn(async () => {}) }))

import { buildServer } from '../../app.js'
import { db } from '../../shared/db/client.js'
import { apiTokens, archiveFiles, archiveFolders, assistantPendingActions, auditLog, emailMessages, emailThreads, prospectPeople, prospects, roles, users } from '../../shared/db/schema/index.js'
import { sessionToken } from '../../shared/testing/session-token.js'

const app = await buildServer()
await app.ready()

const passwordHash = await argon2.hash('parola-de-test-123')
const stamp = Date.now()
const userIds: string[] = []
const roleIds: string[] = []

const [adminRole] = await db.select({ id: roles.id }).from(roles).where(eq(roles.name, 'Admin'))
const [adminUser] = await db.select().from(users).where(eq(users.roleId, adminRole!.id)).limit(1)
const adminCookie = await sessionToken(app, adminUser!.id, adminUser!.sessionVersion)

async function createPerson(label: string, features: string[]) {
  const [role] = await db.insert(roles).values({ name: `QA mcp ${label}: ${stamp}`, kind: 'custom', features }).returning()
  roleIds.push(role!.id)
  const [person] = await db
    .insert(users)
    .values({ email: `qa-mcp-${label}-${stamp}@example.com`, passwordHash, displayName: `QA ${label}`, roleId: role!.id })
    .returning()
  userIds.push(person!.id)
  return { person: person!, cookie: await sessionToken(app, person!.id, person!.sessionVersion) }
}

const owner = await createPerson('owner', [
  'clienti.view',
  'clienti.prospectare',
  'alerte.view',
  'echipa.tokenuri',
  'asistent.view',
  'email.view',
  'platforme.view',
  'server.view',
  'facturi.contracte',
  'setari.firma',
  'echipa.istoric',
])

async function mint(name: string, features?: string[], cookie = owner.cookie) {
  const res = await app.inject({
    method: 'POST',
    url: '/api/me/api-tokens',
    cookies: { vana_session: cookie },
    payload: features ? { name, features } : { name },
  })
  expect(res.statusCode).toBe(201)
  return res.json().data.token as string
}

const viewToken = await mint('mcp-view', ['clienti.view'])
const alertsToken = await mint('mcp-alerts', ['alerte.view'])
const writeToken = await mint('mcp-write', ['clienti.view', 'clienti.prospectare'])
const emailToken = await mint('mcp-email', ['email.view'])
const otherEmailToken = await mint('mcp-email-other', ['email.view'])
const assistantToken = await mint('mcp-assistant', ['asistent.view'])
const diagToken = await mint('mcp-diag', ['platforme.view', 'server.view', 'facturi.view', 'facturi.contracte', 'setari.view', 'setari.firma', 'echipa.istoric'], adminCookie)

afterAll(async () => {
  const names = [`Acme MCP ${stamp}`, `Acme MCP research ${stamp}`, `Acme MCP bad ${stamp}`, `Acme MCP free ${stamp}`]
  const created = await db.select({ id: prospects.id }).from(prospects).where(inArray(prospects.name, names))
  const prospectIds = created.map((row) => row.id)
  const tokenIds = (await db.select({ id: apiTokens.id }).from(apiTokens).where(inArray(apiTokens.userId, userIds))).map((row) => row.id)
  if (prospectIds.length) await db.delete(auditLog).where(inArray(auditLog.entityId, prospectIds))
  if (tokenIds.length) await db.delete(auditLog).where(inArray(auditLog.entityId, tokenIds))
  await db.delete(apiTokens).where(inArray(apiTokens.userId, userIds))
  await db.delete(auditLog).where(inArray(auditLog.entityId, userIds))
  // Each person gets an Archive space on first touch; `archive_folders.owner_user_id` is restrict.
  const folderIds = (await db.select({ id: archiveFolders.id }).from(archiveFolders).where(inArray(archiveFolders.ownerUserId, userIds))).map((row) => row.id)
  if (folderIds.length) {
    await db.delete(archiveFiles).where(inArray(archiveFiles.folderId, folderIds))
    await db.delete(archiveFolders).where(inArray(archiveFolders.id, folderIds))
  }
  if (prospectIds.length) await db.delete(prospects).where(inArray(prospects.id, prospectIds))
  await db.delete(users).where(inArray(users.id, userIds))
  await db.delete(roles).where(inArray(roles.id, roleIds))
  await app.close()
})

const META = {
  'io.modelcontextprotocol/protocolVersion': '2026-07-28',
  'io.modelcontextprotocol/clientInfo': { name: 'test', version: '1' },
  'io.modelcontextprotocol/clientCapabilities': {},
}

function rpc(method: string, params: Record<string, unknown> = {}, headers: Record<string, string> = {}) {
  const name = typeof params.name === 'string' ? params.name : undefined
  return app.inject({
    method: 'POST',
    url: '/mcp',
    headers: {
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
      'mcp-protocol-version': '2026-07-28',
      'mcp-method': method,
      ...(name ? { 'mcp-name': name } : {}),
      ...headers,
    },
    payload: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params: { _meta: META, ...params } }),
  })
}

const withToken = (token: string) => ({ authorization: `Bearer ${token}` })

async function toolNames(token: string): Promise<string[]> {
  const res = await rpc('tools/list', {}, withToken(token))
  expect(res.statusCode).toBe(200)
  return (res.json().result.tools as { name: string }[]).map((tool) => tool.name)
}

describe('mcp endpoint', () => {
  it('tools/list for a view-only token has the read tools and none of the write ones', async () => {
    const names = await toolNames(viewToken)
    expect(names).toEqual(expect.arrayContaining(['list_prospects', 'get_prospect', 'api_routes']))
    for (const hidden of ['add_prospect', 'add_prospect_note', 'list_notes']) expect(names).not.toContain(hidden)
  })

  it('lists alerts only for a token with alert access', async () => {
    expect(await toolNames(alertsToken)).toContain('list_alerts')
    expect(await toolNames(viewToken)).not.toContain('list_alerts')
    const allowed = await rpc('tools/call', { name: 'list_alerts', arguments: { query: { status: 'active' } } }, withToken(alertsToken))
    expect(allowed.statusCode).toBe(200)
    expect(allowed.json().result.isError).toBeFalsy()
    expect(Array.isArray(JSON.parse(allowed.json().result.content[0].text))).toBe(true)
    const denied = await rpc('tools/call', { name: 'list_alerts', arguments: {} }, withToken(viewToken))
    expect(denied.json().error ?? denied.json().result?.isError).toBeTruthy()
  })

  it('diagnostic read-only tools are exposed only with their matching features', async () => {
    const diagTools = ['list_sync_logs', 'get_system_status', 'list_contracts', 'list_settings', 'get_audit_log']
    const allowedNames = await toolNames(diagToken)
    const viewNames = await toolNames(viewToken)
    expect(allowedNames).toEqual(expect.arrayContaining(diagTools))
    for (const name of diagTools) {
      expect(viewNames).not.toContain(name)
      const denied = await rpc('tools/call', { name, arguments: {} }, withToken(viewToken))
      expect(denied.json().error ?? denied.json().result?.isError).toBeTruthy()
    }

    const statusRes = await rpc('tools/call', { name: 'get_system_status', arguments: { query: { range: '1d' } } }, withToken(diagToken))
    expect(statusRes.statusCode).toBe(200)
    expect(statusRes.json().result.isError).toBeFalsy()
    expect(JSON.parse(statusRes.json().result.content[0].text)).toHaveProperty('signals')

    const contractsRes = await rpc('tools/call', { name: 'list_contracts', arguments: { query: { pageSize: 10 } } }, withToken(diagToken))
    expect(contractsRes.statusCode).toBe(200)
    expect(contractsRes.json().result.isError).toBeFalsy()
    expect(JSON.parse(contractsRes.json().result.content[0].text)).toHaveProperty('items')

    const settingsRes = await rpc('tools/call', { name: 'list_settings', arguments: {} }, withToken(diagToken))
    expect(settingsRes.statusCode).toBe(200)
    expect(settingsRes.json().result.isError).toBeFalsy()
    expect(JSON.parse(settingsRes.json().result.content[0].text)).toHaveProperty('profile')

    const auditRes = await rpc('tools/call', { name: 'get_audit_log', arguments: { query: { limit: 5 } } }, withToken(diagToken))
    expect(auditRes.statusCode).toBe(200)
    expect(auditRes.json().result.isError).toBeFalsy()
    expect(Array.isArray(JSON.parse(auditRes.json().result.content[0].text))).toBe(true)
  })

  it('refuses assistant action confirmation and rejection to bearer tokens with assistant access', async () => {
    for (const action of ['confirm', 'reject']) {
      const res = await app.inject({
        method: 'POST',
        url: `/api/assistant/actions/00000000-0000-4000-8000-000000000001/${action}`,
        headers: withToken(assistantToken),
      })
      expect(res.statusCode).toBe(403)
      expect(res.json().error.code).toBe('TOKEN_NOT_ALLOWED')
    }
  })

  it('creates a proposal and exposes its status only to the same token', async () => {
    expect(await toolNames(emailToken)).toContain('move_email')
    const deniedNames = await toolNames(viewToken)
    expect(deniedNames).not.toContain('move_email')
    expect(deniedNames).not.toContain('proposal_status')
    const args = { message_id: '00000000-0000-4000-8000-000000000001', folder: 'archive' }
    const denied = await rpc('tools/call', { name: 'move_email', arguments: args }, withToken(viewToken))
    expect(denied.json().error ?? denied.json().result?.isError).toBeTruthy()
    const created = await rpc('tools/call', { name: 'move_email', arguments: args }, withToken(emailToken))
    expect(created.json().result.isError).toBeFalsy()
    const proposal = JSON.parse(created.json().result.content[0].text)
    expect(proposal).toEqual({ status: 'pending_approval', id: expect.any(String), expiresAt: expect.any(String), approvalUrl: '/assistant?proposals=1' })
    const own = await rpc('tools/call', { name: 'proposal_status', arguments: { id: proposal.id } }, withToken(emailToken))
    expect(JSON.parse(own.json().result.content[0].text)).toEqual({ status: 'pending' })
    const other = await rpc('tools/call', { name: 'proposal_status', arguments: { id: proposal.id } }, withToken(otherEmailToken))
    expect(other.json().result.isError).toBe(true)
  })

  it('requires browser approval of the exact proposal and executes at most once', async () => {
    const tokenIds: string[] = []
    const [thread] = await db.insert(emailThreads).values({ subject: 'MCP QA', participants: ['a@example.com'], lastMessageAt: new Date() }).returning()
    const [message] = await db.insert(emailMessages).values({ threadId: thread!.id, direction: 'in', fromAddress: 'a@example.com', toAddress: 'b@example.com', subject: 'MCP QA' }).returning()
    try {
      const mintAdmin = async (name: string) => {
        const response = await app.inject({ method: 'POST', url: '/api/me/api-tokens', cookies: { vana_session: adminCookie }, payload: { name, features: ['email.view'] } })
        expect(response.statusCode).toBe(201)
        tokenIds.push(response.json().data.item.id)
        return response.json().data.token as string
      }
      const token = await mintAdmin('MCP approval QA')
      const propose = async (bearer: string) => {
        const response = await rpc('tools/call', { name: 'move_email', arguments: { message_id: message!.id, folder: 'archive' } }, withToken(bearer))
        expect(response.json().result.isError).toBeFalsy()
        return JSON.parse(response.json().result.content[0].text) as { id: string }
      }
      const proposal = await propose(token)
      expect((await db.select().from(emailMessages).where(eq(emailMessages.id, message!.id)))[0]!.folder).toBe('inbox')
      const stored = await db.select().from(assistantPendingActions).where(eq(assistantPendingActions.id, proposal.id))
      expect(stored).toHaveLength(1)
      const listed = await app.inject({ method: 'GET', url: '/api/assistant/actions/mcp', cookies: { vana_session: adminCookie } })
      expect(listed.statusCode).toBe(200)
      const row = listed.json().data.find((item: { id: string }) => item.id === proposal.id)
      expect(row).toBeDefined()
      expect(row.snapshotHash).toMatch(/^[a-f0-9]{64}$/)
      const confirm = (hash: string, headers = {}) => app.inject({ method: 'POST', url: `/api/assistant/actions/mcp/${proposal.id}/confirm`, cookies: { vana_session: adminCookie }, headers, payload: { snapshotHash: hash } })
      expect((await confirm('0'.repeat(64))).statusCode).toBe(404)
      await db.update(assistantPendingActions).set({ toolInput: { serialized: JSON.stringify({ message_id: message!.id, folder: 'trash' }) } }).where(eq(assistantPendingActions.id, proposal.id))
      expect((await confirm(row.snapshotHash)).statusCode).toBe(404)
      await db.update(assistantPendingActions).set({ toolInput: stored[0]!.toolInput }).where(eq(assistantPendingActions.id, proposal.id))
      const tokenAttempt = await app.inject({ method: 'POST', url: `/api/assistant/actions/mcp/${proposal.id}/confirm`, headers: withToken(token), payload: { snapshotHash: row.snapshotHash } })
      expect(tokenAttempt.statusCode).toBe(403)
      const results = await Promise.all([confirm(row.snapshotHash), confirm(row.snapshotHash)])
      expect(results.filter((result) => result.statusCode === 200)).toHaveLength(1)
      expect((await db.select().from(emailMessages).where(eq(emailMessages.id, message!.id)))[0]!.folder).toBe('archive')
      const revokedToken = await mintAdmin('MCP revoked QA')
      const revokedProposal = await propose(revokedToken)
      const beforeRevoke = await app.inject({ method: 'GET', url: '/api/assistant/actions/mcp', cookies: { vana_session: adminCookie } })
      const revokedRow = beforeRevoke.json().data.find((item: { id: string }) => item.id === revokedProposal.id)
      await db.update(apiTokens).set({ revokedAt: new Date() }).where(eq(apiTokens.id, tokenIds[1]!))
      const rejected = await app.inject({ method: 'POST', url: `/api/assistant/actions/mcp/${revokedProposal.id}/confirm`, cookies: { vana_session: adminCookie }, payload: { snapshotHash: revokedRow.snapshotHash } })
      expect(rejected.statusCode).toBe(403)
    } finally {
      if (tokenIds.length) {
        await db.delete(auditLog).where(inArray(auditLog.entityId, tokenIds))
        await db.delete(apiTokens).where(inArray(apiTokens.id, tokenIds))
      }
      await db.delete(emailThreads).where(eq(emailThreads.id, thread!.id))
    }
  })

  it('no tool reaches the paths refused to tokens', async () => {
    for (const token of [viewToken, writeToken]) {
      const names = await toolNames(token)
      expect(names.filter((name) => /token|team/i.test(name))).toEqual([])
    }
  })

  it('list_prospects returns the route data as JSON text', async () => {
    const res = await rpc('tools/call', { name: 'list_prospects', arguments: {} }, withToken(viewToken))
    expect(res.statusCode).toBe(200)
    const result = res.json().result
    expect(result.isError).toBeFalsy()
    const data = JSON.parse(result.content[0].text)
    expect(data).toHaveProperty('rows')
    expect(data).toHaveProperty('total')
  })

  it('add_prospect creates through the route and the history names the token', async () => {
    expect(await toolNames(writeToken)).toContain('add_prospect')
    const res = await rpc('tools/call', { name: 'add_prospect', arguments: { body: { name: `Acme MCP ${stamp}` } } }, withToken(writeToken))
    expect(res.statusCode).toBe(200)
    const result = res.json().result
    expect(result.isError).toBeFalsy()
    const created = JSON.parse(result.content[0].text)

    const [row] = await db.select().from(auditLog).where(eq(auditLog.entityId, created.id))
    expect(row!.action).toBe('prospect.creat')
    expect(row!.apiTokenId).not.toBeNull()
  })

  it('add_prospect takes the research answers and update_prospect changes them later', async () => {
    const body = {
      name: `Acme MCP research ${stamp}`,
      revenue: 2_000_000,
      revenuePrev: 1_500_000,
      revenueYear: 2025,
      contactName: 'Ion Popescu',
      contactIsDecisionMaker: true,
      researchFines: 'no',
      researchNews: 'sometimes',
      researchGrowth: 'yes',
      researchedAt: '2026-11-16',
    }
    const created = await rpc('tools/call', { name: 'add_prospect', arguments: { body } }, withToken(writeToken))
    expect(created.json().result.isError).toBeFalsy()
    const { id } = JSON.parse(created.json().result.content[0].text) as { id: string }

    const updated = await rpc('tools/call', { name: 'update_prospect', arguments: { id, body: { researchFines: 'yes', researchCompetitor: 'yes', researchCompetitorName: 'Acme Waste' } } }, withToken(writeToken))
    expect(updated.json().result.isError).toBeFalsy()

    const [row] = await db.select().from(prospects).where(eq(prospects.id, id))
    expect(row).toMatchObject({ revenuePrev: '1500000.00', revenueYear: 2025, researchFines: 'yes', researchNews: 'sometimes', researchGrowth: 'yes', researchCompetitor: 'yes', researchCompetitorName: 'Acme Waste', researchedAt: '2026-11-16' })
    const [person] = await db.select().from(prospectPeople).where(eq(prospectPeople.prospectId, id))
    expect(person!.isDecisionMaker).toBe(true)
  })

  it('add_prospect with assignedUserId null leaves the prospect free for the team', async () => {
    const created = await rpc('tools/call', { name: 'add_prospect', arguments: { body: { name: `Acme MCP free ${stamp}`, assignedUserId: null } } }, withToken(writeToken))
    expect(created.json().result.isError).toBeFalsy()
    const { id } = JSON.parse(created.json().result.content[0].text) as { id: string }
    const [row] = await db.select().from(prospects).where(eq(prospects.id, id))
    expect(row).toMatchObject({ assignedUserId: null, claimedAt: null })
  })

  it('update_prospect refuses an answer outside the list', async () => {
    const created = await rpc('tools/call', { name: 'add_prospect', arguments: { body: { name: `Acme MCP bad ${stamp}` } } }, withToken(writeToken))
    const { id } = JSON.parse(created.json().result.content[0].text) as { id: string }
    const res = await rpc('tools/call', { name: 'update_prospect', arguments: { id, body: { researchFines: 'maybe' } } }, withToken(writeToken))
    expect(res.json().result.isError).toBe(true)
  })

  it('add_prospect called on a view-only token fails and creates nothing', async () => {
    const name = `Acme MCP denied ${stamp}`
    const res = await rpc('tools/call', { name: 'add_prospect', arguments: { body: { name } } }, withToken(viewToken))
    const body = res.json()
    // Unregistered tool: a JSON-RPC error or an isError result, never a success.
    expect(Boolean(body.error) || body.result?.isError === true).toBe(true)
    const rows = await db.select({ id: prospects.id }).from(prospects).where(eq(prospects.name, name))
    expect(rows).toEqual([])
  })

  it('a session cookie without a Bearer is 403 TOKEN_REQUIRED', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/mcp',
      cookies: { vana_session: adminCookie },
      headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
      payload: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: { _meta: META } }),
    })
    expect(res.statusCode).toBe(403)
    expect(res.json().error.code).toBe('TOKEN_REQUIRED')
  })

  it('no credentials at all is 401', async () => {
    expect((await rpc('tools/list')).statusCode).toBe(401)
  })

  it('a request with an Origin header is refused', async () => {
    const res = await rpc('tools/list', {}, { ...withToken(viewToken), origin: 'https://example.com' })
    expect(res.statusCode).toBe(403)
    expect(res.json().error.code).toBe('ORIGIN_NOT_ALLOWED')
  })

  it('an mcp-name header that disagrees with params.name is 400 with code -32020', async () => {
    const res = await rpc('tools/call', { name: 'list_prospects', arguments: {} }, { ...withToken(viewToken), 'mcp-name': 'get_prospect' })
    expect(res.statusCode).toBe(400)
    expect(res.json().error.code).toBe(-32020)
  })
})
