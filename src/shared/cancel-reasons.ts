import { z } from 'zod';

export const cancelReasons = [
  { id: 'too_expensive', label: 'Too expensive' },
  { id: 'not_using', label: 'Not using it enough' },
  { id: 'missing_feature', label: 'Missing a feature' },
  { id: 'results_not_useful', label: 'Results not useful' },
  { id: 'switching_tool', label: 'Switching tool' },
  { id: 'other', label: 'Other' },
] as const;

export type CancelReason = (typeof cancelReasons)[number]['id'];

const ids = cancelReasons.map((reason) => reason.id) as [CancelReason, ...CancelReason[]];

export const cancelReasonSchema = z
  .object({
    reason: z.enum(ids),
    note: z.string().trim().max(500).optional(),
  })
  .strict();
