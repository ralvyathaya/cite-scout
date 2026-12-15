import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  DataTableShell,
  Kpi,
  KpiStrip,
  Section,
  StateBlock,
  dataTableClasses,
  type StateBlockVariant,
} from '../../src/client/components/app';
import { cn } from '../../src/client/lib/utils';

const banned =
  /\b(?:(?:text|bg|border|ring|fill|stroke)-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d|text-\[\d+px\]|font-(?:bold|extrabold|black)|rounded-(?:xl|2xl|3xl)|shadow-(?:md|lg|xl|2xl)|bg-gradient-|backdrop-blur|bg-surface-hover|text-primary\b)/;

function classesOf(html: string): string {
  return [...html.matchAll(/class="([^"]*)"/g)].map((match) => match[1]).join(' ');
}

describe('Kpi and KpiStrip', () => {
  it('renders the label and value in the KPI type scale, never brand blue', () => {
    const html = renderToStaticMarkup(
      h(
        KpiStrip,
        null,
        h(Kpi, { label: 'Visibility', value: '42%', delta: '+4 pts', deltaTone: 'success' }),
      ),
    );
    expect(html).toContain('<dl');
    expect(html).toMatch(/<dt class="text-meta text-muted-foreground">Visibility<\/dt>/);
    expect(html).toMatch(/class="text-kpi text-foreground tabular-nums">42%</);
    expect(html).toMatch(/class="text-meta tabular-nums text-success">\+4 pts</);
    expect(classesOf(html)).not.toMatch(banned);
  });

  it('renders an em dash and the reason when the value is missing, and drops the delta', () => {
    for (const value of [null, undefined, '']) {
      const html = renderToStaticMarkup(
        h(Kpi, { label: 'Share of voice', value, missingReason: 'No scans yet', delta: '+1' }),
      );
      expect(html).toContain('—');
      expect(html).toContain('No scans yet');
      expect(html).toContain('Not available');
      expect(html).not.toContain('+1');
    }
  });

  it('keeps zero as a real value', () => {
    const html = renderToStaticMarkup(h(Kpi, { label: 'Citations', value: 0 }));
    expect(html).toMatch(/tabular-nums">0</);
    expect(html).not.toContain('—');
  });

  it('shows a footnote', () => {
    const html = renderToStaticMarkup(
      h(Kpi, { label: 'Runs', value: 12, footnote: 'Last 30 days' }),
    );
    expect(html).toContain('Last 30 days');
  });
});

describe('Section', () => {
  it('renders a labelled section with title, description and actions, no border by default', () => {
    const html = renderToStaticMarkup(
      h(
        Section,
        {
          title: 'Sources',
          description: 'Pages AI engines cite.',
          actions: h('button', null, 'Export'),
        },
        'body',
      ),
    );
    const id = /<h2 id="([^"]+)" class="text-section-title text-foreground">Sources<\/h2>/.exec(
      html,
    )?.[1];
    expect(id).toBeTruthy();
    expect(html).toContain(`aria-labelledby="${String(id)}"`);
    expect(html).toContain('Pages AI engines cite.');
    expect(html).toContain('<button>Export</button>');
    expect(html).not.toMatch(/\bborder\b/);
  });

  it('adds one border when bordered and supports h3', () => {
    const html = renderToStaticMarkup(
      h(Section, { title: 'Plan', bordered: true, headingLevel: 3 }),
    );
    expect(html).toContain('rounded-lg border border-border');
    expect(html).toContain('<h3');
  });
});

describe('StateBlock', () => {
  const roles: [StateBlockVariant, string][] = [
    ['empty', 'status'],
    ['paused', 'status'],
    ['success', 'status'],
    ['error', 'alert'],
  ];

  it.each(roles)('%s renders role=%s with title, sentence and both actions', (variant, role) => {
    const html = renderToStaticMarkup(
      h(StateBlock, {
        variant,
        title: 'Title text',
        description: 'One sentence.',
        primaryAction: h('button', null, 'Primary'),
        secondaryAction: h('a', { href: '/x' }, 'Secondary'),
      }),
    );
    expect(html).toMatch(new RegExp(`^<div role="${role}"`));
    expect(html).toContain(`data-variant="${variant}"`);
    expect(html).toContain('Title text');
    expect(html).toContain('One sentence.');
    expect(html).toContain('<button>Primary</button>');
    expect(html).toContain('<a href="/x">Secondary</a>');
    expect(html).toMatch(/<svg[^>]*class="[^"]*size-5/);
    expect(classesOf(html)).not.toMatch(banned);
  });

  it('loading renders skeleton rows with role=status and no actions', () => {
    const html = renderToStaticMarkup(
      h(StateBlock, { variant: 'loading', rows: 4, primaryAction: h('button', null, 'Retry') }),
    );
    expect(html).toMatch(/^<div role="status" aria-busy="true"/);
    expect(html.match(/data-slot="skeleton"/g)).toHaveLength(4);
    expect(html).toContain('Loading');
    expect(html).not.toContain('Retry');
  });
});

describe('cn', () => {
  it('keeps a type-scale size next to a text color', () => {
    expect(cn('text-meta text-muted-foreground')).toBe('text-meta text-muted-foreground');
    expect(cn('text-body', 'text-table')).toBe('text-table');
  });
});

describe('table helpers', () => {
  it('uses surface-subtle row hover, right-aligned numbers and one-line dates', () => {
    expect(dataTableClasses.row).toContain('hover:bg-surface-subtle');
    expect(dataTableClasses.row).not.toContain('surface-hover');
    expect(dataTableClasses.numeric).toBe('text-right tabular-nums');
    expect(dataTableClasses.date).toContain('whitespace-nowrap');
    const html = renderToStaticMarkup(h(DataTableShell, null, h('table')));
    expect(html).toContain('data-slot="data-table-shell"');
    expect(classesOf(html)).not.toMatch(banned);
  });
});
