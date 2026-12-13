import { z } from 'zod';

export const geoTrialEngine = 'chatgpt_search';
export const geoTrialChecks = 6;
export const geoTrialDays = 7;

export const geoTrialRequestSchema = z.strictObject({
  languageCode: z
    .string()
    .regex(/^[a-z]{2}(?:-[A-Z]{2})?$/)
    .default('en'),
  locationCode: z.number().int().positive().max(1_000_000).default(2840),
});
export type GeoTrialRequest = z.infer<typeof geoTrialRequestSchema>;

export interface GeoTrial {
  state: 'unavailable' | 'eligible' | 'active' | 'expired' | 'stopped';
  engine: typeof geoTrialEngine;
  startsAt: string | null;
  expiresAt: string | null;
  baselineRunId: string | null;
  followUpRunId: string | null;
  followUpAt: string | null;
  checksUsed: number;
  checksLimit: typeof geoTrialChecks;
  reason?: 'capacity' | 'paused' | 'ineligible' | 'unverified';
  followUpState?: 'waiting' | 'scheduled' | 'unavailable';
}
