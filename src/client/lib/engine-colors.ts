import type { GeoEngine } from '@/shared/geo';

/**
 * One fixed chart color per AI engine. The hex values live only in the
 * `--engine-*` tokens in src/client/styles.css; this map points at them so
 * charts (fill/stroke) and Tailwind classes (`bg-engine-*`) stay in sync.
 */
export const engineColors: Record<GeoEngine, string> = {
  chatgpt_search: 'var(--engine-chatgpt-search)',
  openai_web_search: 'var(--engine-openai-web-search)',
  google_aio: 'var(--engine-google-aio)',
  claude_web_search: 'var(--engine-claude-web-search)',
  bing_copilot: 'var(--engine-bing-copilot)',
  perplexity: 'var(--engine-perplexity)',
};
