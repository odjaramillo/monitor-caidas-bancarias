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

describe('Logo', () => {
  it('is a drawing: two bubbles and the pipe, hidden from a screen reader', () => {
    const { body } = render(Logo, {});

    expect(body).toMatch(/<svg[^>]*viewBox="0 0 48 48"[^>]*aria-hidden="true"/);
    expect(body.match(/<circle /g)).toHaveLength(2);
    expect(body).toContain('stroke="#ffd25e"');
  });
});
