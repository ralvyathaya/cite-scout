import {
  FIX_TYPES,
  type BrandFacts,
  type FixType,
  type GetFixResult,
} from '../../../shared/mcp-fixes';
import { buildLlmsTxt } from './llms-txt';
import { buildOrganizationJsonLd } from './organization-jsonld';

export { diffForFix, unifiedDiff } from './diff';

const BUILDERS = {
  llms_txt: buildLlmsTxt,
  organization_jsonld: buildOrganizationJsonLd,
} satisfies Record<FixType, (f: BrandFacts) => ReturnType<typeof buildLlmsTxt>>;

export function listFixTypes(): readonly FixType[] {
  return FIX_TYPES;
}

export function getFix(type: string, facts: BrandFacts): GetFixResult {
  if (!Object.prototype.hasOwnProperty.call(BUILDERS, type)) {
    return {
      ok: false,
      code: 'UNSUPPORTED_FIX',
      message: `Fix type is not supported. Supported: ${FIX_TYPES.join(', ')}.`,
    };
  }
  const r = BUILDERS[type as FixType](facts);
  return r.ok ? r : { ok: false, code: 'INVALID_FACTS', message: r.message };
}
