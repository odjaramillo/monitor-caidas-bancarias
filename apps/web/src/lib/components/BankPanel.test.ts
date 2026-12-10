import { render } from 'svelte/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BankId } from '#lib/banks.js';
import { fullStatus } from '#lib/status-fixture.js';
import { buildStatusView } from '#lib/status.js';
import BankPanel from './BankPanel.svelte';

const updatedAtMs = Date.parse('2026-10-28T14:05:30.000Z');

const withAlerts = buildStatusView(
  fullStatus({
    'banesco-mercantil': ['muchos_reportes', 12],
    'venezuela-mercantil': ['posibles_problemas', 1],
    'mercantil-bnc': ['posibles_problemas', 3],
    'plaza-bnc': ['normal', 1]
  })
);

function renderPanel(banco?: BankId, extraProps?: { shareStatus?: 'idle' | 'copied' | 'error' }) {
  // BankPanel receives view and banco directly as props
  const props = { view: withAlerts, banco, ...extraProps };
  return render(BankPanel, { props });
}

function text(html: string): string {
  return html
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ');
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(updatedAtMs + 20_000);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('BankPanel', () => {
  it('shows the bank selector when no bank is chosen', () => {
    const { body } = renderPanel();
    expect(body).toMatch(/<h2[^>]*>Tu banco<\/h2>/);
    expect(body).toMatch(/<label[^>]*for="banco"[^>]*>/);
    expect(body.match(/<option value="[a-z]+"/g)).toHaveLength(10);
    expect(text(body)).toContain('Elige tu banco');
    // No share button when no bank selected
    expect(body).not.toContain('Compartir');
  });

  it('shows the chosen bank with entrada, salida and share button', () => {
    const { body } = renderPanel('mercantil');
    const page = text(body);

    expect(body).toMatch(/<option value="mercantil"[^>]*selected/);
    expect(page).toContain('Mercantil');
    expect(page).toContain('Pagos de los últimos 15 minutos');
    expect(page).toContain('Entrada');
    expect(page).toContain('Salida');
    expect(page).toContain('Compartir');
  });

  it('shows entrada summary with count and level', () => {
    const { body } = renderPanel('mercantil');
    const page = text(body);

    expect(page).toContain('2 de 9 bancos tienen reportes enviando a Mercantil');
    expect(page).toContain('Posibles problemas');
  });

  it('shows salida summary with count and level', () => {
    const { body } = renderPanel('mercantil');
    const page = text(body);

    expect(page).toContain('1 de 9 bancos tiene reportes recibiendo de Mercantil');
    expect(page).toContain('Posibles problemas');
  });

  it('renders PairList for entrada and salida', () => {
    const { body } = renderPanel('mercantil');

    // Two PairList sections (entrada and salida) — Svelte adds a scoped class like `pairs svelte-xxxx`
    const matches = body.match(/<ul class="pairs\b/g);
    expect(matches).not.toBeNull();
    expect(matches).toHaveLength(2);
    // Check that the pair with muchos_reportes appears in entrada
    expect(text(body)).toContain('Banesco → Mercantil');
    expect(text(body)).toContain('Muchos reportes');
    // Check that the pair with posibles_problemas appears in salida
    expect(text(body)).toContain('Mercantil → Banco Nacional de Crédito');
    expect(text(body)).toContain('Posibles problemas');
  });

  it('shows copied state when shareStatus is copied', () => {
    const { body } = renderPanel('mercantil', { shareStatus: 'copied' });
    expect(text(body)).toContain('¡Copiado!');
    expect(text(body)).not.toContain('Compartir');
  });

  it('shows error state when shareStatus is error', () => {
    const { body } = renderPanel('mercantil', { shareStatus: 'error' });
    expect(text(body)).toContain('Error');
    expect(text(body)).not.toContain('Compartir');
  });
});

// Note: The share button click handler (handleShare) and share status
// (copied/error) are tested at the unit level in share.test.ts.
// The component integration with navigator.share/clipboard requires
// DOM APIs not available in the server renderer.
