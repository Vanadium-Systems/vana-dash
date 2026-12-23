// The tests write a lot, so they never touch the dev database: DATABASE_URL from .env is ignored and
// the base is `vanadash_test` on the same Postgres, or TEST_DATABASE_URL (CI). Each Vitest worker
// gets its own copy of it (`vanadash_test_w1`, ...), which is what lets the files run in parallel.

export const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL ?? 'postgres://vanadash:vanadash@localhost:5433/vanadash_test'

export function databaseName(url: string): string {
  return new URL(url).pathname.slice(1)
}

export function withDatabase(url: string, name: string): string {
  const next = new URL(url)
  next.pathname = `/${name}`
  return next.toString()
}

export function workerDatabase(worker: string | number): string {
  return `${databaseName(TEST_DATABASE_URL)}_w${worker}`
}
