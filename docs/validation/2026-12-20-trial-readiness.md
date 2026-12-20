# Free trial readiness, 20 December 2026

Local checks used synthetic accounts and provider responses. No customer was enrolled.

## Account rule

An account gets one free trial across the guided Perplexity pilot and ChatGPT Search.
Viewing the demo, creating a workspace and asking about the pilot leave that choice open.
Confirm the participant's consent before enrolling them. Enrollment reserves the pilot.
The 14 days start with its first run. A scheduled follow-up belongs to the same trial.

## Local evidence

| Check | Result |
| --- | --- |
| Unit tests | All 532 passed on a serial rerun with a 30-second local timeout. Seven timed out on the initial parallel run. |
| Worker integration tests | All 452 passed, including both enrollment orders, simultaneous retries, expired access, project removal and account deletion. |
| Operator SQL on in-memory SQLite | Repeating the same enrollment produced one qualification event. An expired GEO receipt blocked a second trial, including an old overlapping grant. |
| `npm run check:v2` | A migrated receipt blocked a stale pilot. A partially successful baseline scheduled two successful prompts at completion plus 72 hours. No follow-up ran a millisecond early. A fully failed baseline scheduled no follow-up. |
| `npm run check:migrations` | Synthetic upgrade through 0018, integrity checks and restore passed. Drizzle reported no further schema changes. |
| Desktop and mobile Playwright | 174 tests passed across public pages, pricing, onboarding, trial, first report, report states and cancellation. |

## Before a live pilot

- Confirm the target environment and obtain approval for the migration, release and spend separately. Keep GEO trial admission closed during the migration and Worker rollout. Apply `0018_one_trial_per_account` before the new Worker and operator script.
- The backfill can only link receipts that still have a project. Review any pre-existing detached receipts before enrolling returning participants. Deleting an account clears the user link while the existing keyed receipts remain.
- Prove the guided pilot with one internal account and an approved cost ceiling. Reconcile actual calls, retries, sources, quota and the follow-up. The guided pilot dispatcher deliberately skips staging. The [GEO report procedure](2026-12-16-first-report-live-test.md) exercises a separate path.
- Keep public checkout closed pending separate Dodo sandbox verification. The local checks do not validate a live provider response, public signup, delivery of a webhook or willingness to pay.
