import { useQuery } from '@tanstack/react-query'
import { api } from '@/shared/lib/api'

export interface MeBadges {
  email: number
  chat: number
  alerts: number
  notifications: number
}

export const ME_BADGES_QUERY_KEY = ['me', 'badges'] as const

/** Aggregated badge counts for the authenticated user (email, chat, alerts, notifications). */
export function useBadges() {
  return useQuery({
    queryKey: ME_BADGES_QUERY_KEY,
    queryFn: () => api.get<MeBadges>('/api/me/badges'),
    staleTime: 30_000,
    refetchOnWindowFocus: true,
  })
}
