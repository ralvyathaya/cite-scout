import { cloudflare } from '@cloudflare/vite-plugin';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { existsSync, readdirSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import { brand } from './src/shared/brand.ts';

const FORBIDDEN_ARTIFACTS = ['.dev.vars', '.env', '.env.local', '.env.production'];
const EMPTY_APP_ROOT = '<div id="root"></div>';

function escapeHtmlText(text: string): string {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

function homepageHtml(shell: string): string {
  return shell.replace(
    EMPTY_APP_ROOT,
    () => `<div id="root">
      <main id="main" class="landing">
        <section class="landing-hero blue-field" aria-labelledby="hero-title">
          <div class="landing-copy">
            <h1 id="hero-title">${escapeHtmlText(brand.tagline)} <span>${escapeHtmlText(brand.taglineDetail)}</span></h1>
            <p>${escapeHtmlText(brand.description)}</p>
          </div>
        </section>
      </main>
    </div>`,
  );
}

// Cloudflare serves this asset only at /. Keep index.html as the SPA fallback.
function homepageAsset(): Plugin {
  return {
    name: 'citescout:homepage-asset',
    applyToEnvironment: (environment) => environment.name === 'client',
    transformIndexHtml(html, { server, originalUrl }) {
      return server && originalUrl?.split('?')[0] === '/' ? homepageHtml(html) : html;
    },
    generateBundle: {
      order: 'post',
      handler(_options, bundle) {
        const index = bundle['index.html'];
        if (
          !('index.html' in bundle) ||
          index.type !== 'asset' ||
          typeof index.source !== 'string'
        ) {
          this.error('Missing client HTML shell for the homepage.');
        }
        if (!index.source.includes(EMPTY_APP_ROOT)) {
          this.error('Missing empty React root in the client HTML shell.');
        }
        this.emitFile({
          type: 'asset',
          fileName: '_homepage.html',
          source: homepageHtml(index.source),
        });
      },
    },
  };
}

/**
 * The Cloudflare Vite plugin copies `.dev.vars` into the server build output.
 * Local secrets must never be copied into a deployable artifact, so remove any
 * such file from the build output and fail the build if one survives.
 */
function stripLocalSecrets(): Plugin {
  return {
    name: 'citescout:strip-local-secrets',
    apply: 'build',
    enforce: 'post',
    closeBundle() {
      const outputs = ['dist/citescout', 'dist/client'];
      const survivors: string[] = [];

      for (const output of outputs) {
        const dir = resolve(process.cwd(), output);
        if (!existsSync(dir)) continue;

        for (const entry of readdirSync(dir, { recursive: true, encoding: 'utf8' })) {
          const base = entry.split(/[\\/]/u).pop() ?? '';
          const full = resolve(dir, entry);

          if (FORBIDDEN_ARTIFACTS.includes(base)) {
            rmSync(full, { force: true });
            continue;
          }

          // Defence in depth: a var file renamed by tooling would still carry secrets.
          if (base.endsWith('.vars') || base.endsWith('.dev')) survivors.push(full);
        }
      }

      if (survivors.length > 0) {
        throw new Error(
          `Refusing to build: local secret files reached the artifact: ${survivors.join(', ')}`,
        );
      }
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), cloudflare(), homepageAsset(), stripLocalSecrets()],
  resolve: {
    alias: {
      '@': resolve(import.meta.dirname, './src'),
    },
  },
});
