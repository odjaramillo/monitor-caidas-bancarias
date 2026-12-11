import { render } from 'svelte/server';
import { describe, expect, it } from 'vitest';
import BankBubble from './BankBubble.svelte';
import Logo from './Logo.svelte';

describe('BankBubble', () => {
  it('shows the code of the bank and hides it from a screen reader, because the name is next to it', () => {
    const { body } = render(BankBubble, { props: { code: 'BAN' } });

    expect(body).toMatch(/<span class="[^"]*bk[^"]*" aria-hidden="true">BAN<\/span>/);
  });
});

describe('BankBubble that waits for a bank', () => {
  it('draws an empty bubble with a dashed line, as the report form shows an unchosen bank', () => {
    const { body } = render(BankBubble, { props: { code: '?', empty: true } });

    expect(body).toMatch(/<span class="[^"]*bk[^"]*\bempty\b[^"]*" aria-hidden="true">\?<\/span>/);
  });

  it('is not empty by default', () => {
    expect(render(BankBubble, { props: { code: 'BAN' } }).body).not.toMatch(/\bempty\b/);
  });
});

describe('Logo', () => {
  it('is a drawing: two bubbles and the pipe, hidden from a screen reader', () => {
    const { body } = render(Logo, {});

    expect(body).toMatch(/<svg[^>]*viewBox="0 0 48 48"[^>]*aria-hidden="true"/);
    expect(body.match(/<circle /g)).toHaveLength(2);
    expect(body).toContain('stroke="#ffd25e"');
  });
});
