import { z } from 'zod'

export const MoveEmailProposalSchema = z.object({
  message_id: z.string().uuid(),
  folder: z.enum(['inbox', 'spam', 'archive', 'trash']),
})
