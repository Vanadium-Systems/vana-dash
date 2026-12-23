import { availableParallelism } from 'node:os'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    environment: 'node',
    setupFiles: ['./test/setup.ts'],
    globalSetup: ['./test/global-setup.ts'],
    // The route-by-route tests take 3-5 s when the workers share the CPU.
    testTimeout: 15_000,
    // One database per worker (test/databases.ts).
    maxWorkers: Math.min(6, Math.max(1, availableParallelism() - 1)),
  },
})
