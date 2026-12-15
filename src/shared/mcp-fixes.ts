// Shared types for the MCP fix generators (llms.txt, Organization JSON-LD).
// Pure types and constants only: safe to import from server and client code.

export const FIX_TYPES = ['llms_txt', 'organization_jsonld'] as const;
export type FixType = (typeof FIX_TYPES)[number];

export interface BrandFacts {
  brandName: string;
  domain: string;
  category?: string;
  description?: string;
  audience?: string;
  offers?: string[];
  /** Names only, never URLs. */
  competitors?: string[];
  /** https URLs of the brand's own profiles. */
  sameAs?: string[];
  /** BCP 47 style tag, for example "en" or "pt-BR". */
  language?: string;
}

export interface FixCheck {
  id: string;
  how: string;
}

export interface FixOutput {
  fixType: FixType;
  /** 'file' = write `filePath`; 'head_snippet' = paste `content` inside <head>. */
  placement: 'file' | 'head_snippet';
  /** For a snippet this is the label 'snippet:head', not a real path. */
  filePath: string;
  content: string;
  /** Plain steps for a coding agent. */
  instructions: string[];
  checks: FixCheck[];
  warnings: string[];
}

export type FixErrorCode = 'UNSUPPORTED_FIX' | 'INVALID_FACTS';

export type GetFixResult =
  { ok: true; fix: FixOutput } | { ok: false; code: FixErrorCode; message: string };

export interface FixDiff {
  mode: 'create' | 'update' | 'unchanged';
  filePath: string;
  /** Full file text after the fix is applied. */
  newContent: string;
  /** Unified diff, empty when unchanged. */
  diff: string;
}

export const FIX_LIMITS = {
  brandName: 80,
  category: 60,
  description: 300,
  audience: 120,
  offer: 100,
  offers: 10,
  competitor: 60,
  competitors: 10,
  sameAs: 10,
  url: 300,
  existingFile: 200_000,
} as const;
