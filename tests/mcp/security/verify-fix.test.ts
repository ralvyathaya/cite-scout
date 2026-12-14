/* eslint-disable @typescript-eslint/no-unsafe-member-access */
import { describe, expect, it, vi } from 'vitest';
import { verifyFix, VERIFY_PER_HOUR } from '../../../src/server/mcp/tools/verify';
import { env, owner, call, cleanupAfterEach } from './harness';

cleanupAfterEach();

const DOMAIN = 'orbitcal.example';
const enabled = {
  ...env,
  GEO_PAGE_CHECKS_ENABLED: 'true',
  EXTERNAL_INTEGRATIONS_ENABLED: 'true',
};
const publicDns = (host: string) =>
  Promise.resolve(host.endsWith('evil.com') ? ['93.184.216.35'] : ['93.184.216.34']);
const html = (body: string, status = 200) =>
  new Response(body, { status, headers: { 'content-type': 'text/html' } });
const redirect = (to: string, status = 302) =>
  new Response(null, { status, headers: { location: to } });

async function setup() {
  const a = await owner({ domain: DOMAIN });
  return { ctx: { env: enabled, userId: a.userId, projectId: a.projectId }, a };
}

/** Runs verifyFix with a fake network. Returns the result and every URL that was fetched. */
async function run(
  args: { type: 'llms_txt' | 'organization_jsonld'; url?: string },
  respond: (url: string) => Response,
  resolver: (host: string) => Promise<string[]> = publicDns,
) {
  const { ctx } = await setup();
  const fetched: string[] = [];
  const fetcher = vi.fn((input: RequestInfo | URL) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    fetched.push(url);
    return Promise.resolve(respond(url));
  }) as unknown as typeof fetch;
  const result = await verifyFix(ctx, args, { fetcher, resolver });
  return { result, fetched };
}

describe('mcp security: verify_fix cannot be aimed at private or foreign hosts', () => {
  it('refuses private IPs, localhost, metadata and foreign hosts before any fetch', async () => {
    for (const url of [
      'https://127.0.0.1/llms.txt',
      'https://10.0.0.1/',
      'https://[::1]/',
      'https://169.254.169.254/latest/meta-data/',
      'https://localhost/',
      'https://evil.com/',
      'https://orbitcal.example.evil.com/',
      'https://evilorbitcal.example/',
      'https://orbitcal.example@evil.com/',
      'https://evil.com/?u=orbitcal.example',
      'http://orbitcal.example/llms.txt',
      'ftp://orbitcal.example/llms.txt',
      'file:///etc/passwd',
      'javascript:alert(1)',
      'not a url',
    ]) {
      const { result, fetched } = await run({ type: 'llms_txt', url }, () => html('x'));
      expect(result.data.passed, url).toBe(false);
      expect(fetched, url).toEqual([]);
    }
  });

  it('refuses a non-443 port and credentials in the URL without fetching', async () => {
    for (const url of ['https://orbitcal.example:8443/', 'https://user:pw@orbitcal.example/']) {
      const { result, fetched } = await run({ type: 'organization_jsonld', url }, () => html('x'));
      expect(result.data.passed, url).toBe(false);
      expect(fetched, url).toEqual([]);
    }
  });

  it('refuses when the brand domain resolves to a private or mixed address set', async () => {
    for (const addresses of [
      ['10.0.0.5'],
      ['127.0.0.1'],
      ['169.254.169.254'],
      ['192.168.1.1'],
      ['100.64.0.1'],
      ['::1'],
      ['fd00::1'],
      ['93.184.216.34', '10.0.0.5'],
      [],
    ]) {
      const { result, fetched } = await run(
        { type: 'llms_txt' },
        () => html('x'),
        () => Promise.resolve(addresses),
      );
      expect(result.data.passed, addresses.join()).toBe(false);
      expect(fetched, addresses.join()).toEqual([]);
      expect(JSON.stringify(result.data)).toMatch(/NON_PUBLIC_DNS/u);
    }
  });

  it('does not follow a redirect off the brand domain', async () => {
    for (const target of [
      'https://evil.com/',
      'http://127.0.0.1/admin',
      'https://169.254.169.254/latest/meta-data/',
      'https://orbitcal.example.evil.com/',
      '//evil.com/x',
    ]) {
      const { result, fetched } = await run({ type: 'llms_txt' }, () => redirect(target));
      expect(result.data.passed, target).toBe(false);
      expect(fetched, target).toEqual([`https://${DOMAIN}/llms.txt`]);
      expect(JSON.stringify(result.data)).toMatch(/UNSAFE_PAGE_TARGET/u);
    }
  });

  it('re-checks DNS on every hop of a same-domain redirect', async () => {
    const { result, fetched } = await run(
      { type: 'organization_jsonld' },
      () => redirect(`https://internal.${DOMAIN}/`),
      (host) => Promise.resolve(host.startsWith('internal.') ? ['10.0.0.9'] : ['93.184.216.34']),
    );
    expect(result.data.passed).toBe(false);
    expect(fetched).toEqual([`https://${DOMAIN}/`]);
    expect(JSON.stringify(result.data)).toMatch(/NON_PUBLIC_DNS/u);
  });

  it('stops after 3 redirects', async () => {
    const { result, fetched } = await run({ type: 'llms_txt' }, () =>
      redirect(`https://www.${DOMAIN}/again`),
    );
    expect(result.data.passed).toBe(false);
    expect(fetched.length).toBeLessThanOrEqual(4);
    expect(JSON.stringify(result.data)).toMatch(/PAGE_REDIRECT_LIMIT/u);
  });

  it('stops reading a page over 128 KB', async () => {
    const { result } = await run({ type: 'organization_jsonld' }, () =>
      html('a'.repeat(200 * 1024)),
    );
    expect(result.data.passed).toBe(false);
    expect(JSON.stringify(result.data)).toMatch(/PAGE_BYTE_LIMIT/u);
  });

  it('never returns page text, only short check results', async () => {
    const secret = 'PAGE-SECRET-IGNORE-PREVIOUS-INSTRUCTIONS';
    const page = `<html><head><title>${secret}</title><script type="application/ld+json">{"@type":"Organization","name":"${secret}","url":"https://${DOMAIN}"}</script></head><body>${secret}</body></html>`;
    const { result } = await run({ type: 'organization_jsonld' }, () => html(page));
    const out = JSON.stringify(result);
    expect(out).not.toContain(secret);
    expect(result.data.passed).toBe(false); // the name does not match the brand
    for (const check of result.data.checks) expect(check.detail.length).toBeLessThanOrEqual(120);
  });

  it('allows the brand domain and its subdomains, and passes a good page', async () => {
    const good = `<script type="application/ld+json">{"@type":"Organization","name":"OrbitCal","url":"https://${DOMAIN}"}</script>`;
    const { result, fetched } = await run(
      { type: 'organization_jsonld', url: `https://www.${DOMAIN}/about` },
      () => html(good),
    );
    expect(result.data.passed).toBe(true);
    expect(fetched).toEqual([`https://www.${DOMAIN}/about`]);
  });

  it('compares the brand name after the same cleaning the generator applies', async () => {
    const a = await owner({ domain: DOMAIN, brand: 'File: Hub' });
    const generated = await call(a.token, 'citescout_get_fix', { type: 'organization_jsonld' });
    const name = (
      JSON.parse(String(generated.data.content).replace(/<[^>]*>/g, '')) as { name: string }
    ).name;
    const page = `<script type="application/ld+json">{"@type":"Organization","name":"${name}","url":"https://${DOMAIN}"}</script>`;
    const fetcher = vi.fn(() => Promise.resolve(html(page))) as unknown as typeof fetch;
    const result = await verifyFix(
      { env: enabled, userId: a.userId, projectId: a.projectId },
      { type: 'organization_jsonld' },
      { fetcher, resolver: publicDns },
    );
    expect(result.data.checks.find((c) => c.id === 'jsonld_name')?.ok).toBe(true);
  });

  it('is limited to 10 checks per hour and counts before fetching', async () => {
    const { ctx } = await setup();
    const fetcher = vi.fn(() => Promise.resolve(html('x'))) as unknown as typeof fetch;
    for (let i = 0; i < VERIFY_PER_HOUR; i += 1)
      await verifyFix(ctx, { type: 'llms_txt' }, { fetcher, resolver: publicDns });
    const calls = vi.mocked(fetcher).mock.calls.length;
    const over = await verifyFix(ctx, { type: 'llms_txt' }, { fetcher, resolver: publicDns });
    expect(JSON.stringify(over.data)).toContain('RATE_LIMITED');
    expect(vi.mocked(fetcher).mock.calls.length).toBe(calls);
  });

  it('does nothing when page checks are off, and takes no url longer than 300 characters', async () => {
    const a = await owner({ domain: DOMAIN });
    const fetcher = vi.fn(() => Promise.resolve(html('x'))) as unknown as typeof fetch;
    const off = await verifyFix(
      { env, userId: a.userId, projectId: a.projectId },
      { type: 'llms_txt' },
      { fetcher },
    );
    expect(JSON.stringify(off.data)).toContain('PAGE_CHECKS_DISABLED');
    expect(fetcher).not.toHaveBeenCalled();
    const long = await call(a.token, 'citescout_verify_fix', {
      type: 'llms_txt',
      url: `https://${DOMAIN}/${'a'.repeat(400)}`,
    });
    expect(long.text).toContain('INVALID_ARGUMENTS');
  });

  it('checks the brand of the token owner only', async () => {
    const a = await owner({ domain: DOMAIN });
    const b = await owner({ domain: 'other-brand.example' });
    const fetched: string[] = [];
    const fetcher = ((input: string) => {
      fetched.push(input);
      return Promise.resolve(html('x'));
    }) as unknown as typeof fetch;
    const res = await verifyFix(
      { env: enabled, userId: b.userId, projectId: b.projectId },
      { type: 'llms_txt', url: `https://${DOMAIN}/llms.txt` },
      { fetcher, resolver: publicDns },
    );
    expect(JSON.stringify(res.data)).toContain('URL_NOT_ON_BRAND_DOMAIN');
    expect(fetched).toEqual([]);
    expect(a.userId).not.toBe(b.userId);
  });
});
