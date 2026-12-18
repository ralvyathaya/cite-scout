// Production supplies Workers AI; local fixture development has no remote AI binding.
interface CloudflareBindings {
  AI?: Ai;
  // Sentry is off unless these Worker secrets are set.
  SENTRY_DSN?: string;
  SENTRY_FRONTEND_DSN?: string;
  SENTRY_RELEASE?: string;
  CF_VERSION_METADATA?: { id: string };
}
