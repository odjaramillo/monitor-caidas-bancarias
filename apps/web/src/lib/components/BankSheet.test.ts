import { render } from 'svelte/server';
import { describe, expect, it } from 'vitest';
import { BANKS } from '../banks.js';
import { createSheet } from '../sheet.js';
import { textOf, withoutComments } from '../test-html.js';
import BankSheet from './BankSheet.svelte';

const html = (current?: keyof typeof BANKS) =>
  withoutComments(render(BankSheet, { props: { sheet: createSheet(), current } }).body);

describe('BankSheet', () => {
  it('is a closed dialog with a title and a close button', () => {
    const body = html();

    expect(body).toMatch(/<dialog [^>]*aria-labelledby="sheet-title"/);
    expect(body).not.toMatch(/<dialog [^>]*\bopen\b/);
    expect(body).toMatch(/<h2 id="sheet-title"[^>]*>Elige un banco<\/h2>/);
    expect(body).toMatch(/<button [^>]*aria-label="Cerrar"/);
  });

  it('offers the 10 banks as links to ?banco=, so the link stays the source of truth', () => {
    const body = html();

    for (const [id, name] of Object.entries(BANKS)) {
      expect(body).toMatch(new RegExp(`<a [^>]*href="\\?banco=${id}"[^>]*>[\\s\\S]*?${name}`));
    }
    expect(body.match(/<a /g)).toHaveLength(10);
    // The choice changes the URL in place: the history keeps one entry, and scroll and focus stay.
    expect(body).toMatch(/<ul [^>]*data-sveltekit-replacestate/);
    expect(body).toMatch(/<ul [^>]*data-sveltekit-reset="false"/);
  });

  it('marks the bank of the panel as the current one', () => {
    const body = html('mercantil');

    expect(body.match(/aria-current="true"/g)).toHaveLength(1);
    expect(body).toMatch(/<a [^>]*href="\?banco=mercantil"[^>]*aria-current="true"/);
    expect(textOf(body)).toContain('Banco Digital de los Trabajadores');
  });

  it('marks no bank when the panel has none', () => {
    expect(html()).not.toContain('aria-current');
  });
});
