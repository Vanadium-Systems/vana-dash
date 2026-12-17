import { z } from 'zod'

export const SignalLevelSchema = z.enum(['green', 'yellow', 'red'])
export const SignalKeySchema = z.enum(['cpu', 'ram', 'disk', 'containers', 'jobs_failed', 'backup'])

export const HostMetricsIngestSchema = z
  .object({
    host: z.enum(['dash', 'server-1']).default('dash'),
    cpu_pct: z.number().min(0).max(100),
    ram_pct: z.number().min(0).max(100),
    disk_pct: z.number().min(0).max(100),
    // nume container -> status ('healthy' | 'starting' | 'stopped' | ...).
    containers: z.record(z.string().min(1).max(200), z.string().min(1).max(100)),
    // Security fields: optional, so an older collector keeps working against this backend.
    // The strict() above means a new collector is rejected by an older backend: deploy the backend first.
    sshLogins: z
      .array(z.object({ user: z.string().min(1).max(64), ip: z.string().min(1).max(64), at: z.string().datetime({ offset: true }) }))
      .max(100)
      .optional(),
    listeningPorts: z.array(z.string().min(1).max(100)).max(500).optional(),
    // Cumulative TX bytes of the default-route interface; the backend takes the differences.
    netTxBytes: z.number().int().nonnegative().optional(),
  })
  .strict()

export type HostMetricsIngestBody = z.infer<typeof HostMetricsIngestSchema>

export const HostSecuritySettingsSchema = z.object({
  egressGiBPerHour: z.number().positive().max(100_000),
})

export type HostSecuritySettings = z.infer<typeof HostSecuritySettingsSchema>

export const HealthSignalsQuerySchema = z.object({
  range: z.enum(['1h', '1d', '7d']).default('7d'),
})
