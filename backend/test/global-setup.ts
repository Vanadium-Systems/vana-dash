import { execFileSync } from 'node:child_process'
import path from 'node:path'
import postgres from 'postgres'
import type { TestProject } from 'vitest/node'
import { databaseName, TEST_DATABASE_URL, withDatabase, workerDatabase } from './databases.js'

const backendDir = path.resolve(import.meta.dirname, '..')

/** Creates the base when it is missing, then brings it up to date with the migrations and the seed. */
async function prepareBase(admin: postgres.Sql): Promise<void> {
  const name = databaseName(TEST_DATABASE_URL)
  const [found] = await admin`select 1 from pg_database where datname = ${name}`
  if (!found) await admin`create database ${admin(name)}`
  for (const script of ['migrate', 'seed']) {
    execFileSync(path.join(backendDir, 'node_modules/.bin/tsx'), [`src/shared/db/${script}.ts`], {
      cwd: backendDir,
      stdio: ['ignore', 'ignore', 'inherit'],
      env: { ...process.env, DATABASE_URL: TEST_DATABASE_URL, RLS_ENABLED: 'false' },
    })
  }
}

async function dropWorkers(admin: postgres.Sql, workers: number): Promise<void> {
  for (let worker = 1; worker <= workers; worker++) {
    await admin`drop database if exists ${admin(workerDatabase(worker))} with (force)`
  }
}

// Once per test run: the invoices, declarations and contracts read the company sheet from the
// owner's `tenants` row, so the test database gets an invented one when it has none yet.
const TEST_COMPANY = {
  name: 'Test Company SRL',
  cui: 'RO12345678',
  regCom: 'J40/1/2020',
  iban: 'RO49AAAA1B31007593840000',
  bank: 'Test Bank',
  email: 'office@example.com',
  registeredOffice: { county: 'BUCURESTI', city: 'Bucuresti', street: 'Str. Test nr. 1', number: '', details: '', postalCode: '' },
}

export default async function setup(project: TestProject): Promise<(() => Promise<void>) | void> {
  await import('./setup.js')
  const workers = project.config.maxWorkers
  const admin = postgres(withDatabase(TEST_DATABASE_URL, 'postgres'), { max: 1, max_lifetime: null, onnotice: () => {} })
  try {
    await admin`select 1`
  } catch (err) {
    // Unit tests run without a database too; only the tests that need one will fail.
    console.warn(`[global-setup] no database, only the unit tests can pass: ${String(err)}`)
    await admin.end()
    return
  }
  // A second run on the same base would drop the databases this one is using. The lock lives as long
  // as the connection, so a killed run releases it.
  const lock = `vitest:${databaseName(TEST_DATABASE_URL)}`
  const [free] = await admin`select pg_try_advisory_lock(hashtext(${lock})) as ok`
  if (!free!.ok) {
    console.warn('[global-setup] another test run is using this database, waiting for it')
    await admin`select pg_advisory_lock(hashtext(${lock}))`
  }
  // CI prepares its own base, with the grants of the RLS role.
  if (!process.env.TEST_DATABASE_URL) await prepareBase(admin)
  await writeCompany()

  await dropWorkers(admin, workers)
  for (let worker = 1; worker <= workers; worker++) {
    await admin`create database ${admin(workerDatabase(worker))} template ${admin(databaseName(TEST_DATABASE_URL))}`
  }
  return async () => {
    await dropWorkers(admin, workers)
    await admin.end()
  }
}

async function writeCompany(): Promise<void> {
  const { and, eq, sql: raw } = await import('drizzle-orm')
  const { db, sql } = await import('../src/shared/db/client.js')
  const { tenants, dashboardConfig } = await import('../src/shared/db/schema/index.js')
  const { EMPTY_COMPANY_PROFILE } = await import('../src/shared/lib/company.js')
  const { getOwnerTenantId } = await import('../src/shared/lib/tenancy.js')
  const { defaultIdentities } = await import('../src/shared/lib/email-identities.js')
  const { config } = await import('../src/shared/config.js')
  try {
    await db
      .update(tenants)
      .set({ profile: { ...EMPTY_COMPANY_PROFILE, ...TEST_COMPANY } })
      .where(and(eq(tenants.id, getOwnerTenantId()), raw`${tenants.profile} = '{}'::jsonb`))
    // Identities live in dashboard_config, not in code: a clean database (CI) has no row, and the email
    // tests send from `stefan`. A developer's own row is left alone.
    await db
      .insert(dashboardConfig)
      .values({ key: 'email.identities', value: [{ key: 'stefan', label: 'Stefan', fromAddress: config.emailFromStefan }, ...defaultIdentities()] })
      .onConflictDoNothing()
  } finally {
    await sql.end()
  }
}
