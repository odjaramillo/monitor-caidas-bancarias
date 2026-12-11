import { createRawSnippet } from 'svelte';
import { render } from 'svelte/server';
import { describe, expect, it } from 'vitest';
import Layout from './+layout.svelte';
import { prerender } from './+layout.js';

describe('root layout', () => {
  it('prerenders every page, because adapter-static serves only files', () => {
    expect(prerender).toBe(true);
  });

  it('renders the page content and links the favicon', () => {
    const children = createRawSnippet(() => ({ render: () => '<p>page content</p>' }));

    // The root route has no params and no load function, so both stay empty.
    const { body, head } = render(Layout, { props: { children, params: {}, data: {} } });

    expect(body).toContain('<p>page content</p>');
    expect(head).toMatch(/<link rel="icon" href="[^"]+"/);
  });

  it('preloads the one font file, with crossorigin as a font preload needs', () => {
    const children = createRawSnippet(() => ({ render: () => '<p>page content</p>' }));

    const { head } = render(Layout, { props: { children, params: {}, data: {} } });

    expect(head.match(/<link rel="preload"/g)).toHaveLength(1);
    expect(head).toMatch(
      /<link rel="preload" href="[^"]+ubuntu-latin[^"]*\.woff2" as="font" type="font\/woff2" crossorigin="anonymous"/
    );
  });

  it('starts with a skip link to the main content', () => {
    const children = createRawSnippet(() => ({ render: () => '<main id="main">x</main>' }));

    const { body } = render(Layout, { props: { children, params: {}, data: {} } });

    expect(body).toContain('<a class="skip" href="#main">Saltar al contenido</a>');
    expect(body.indexOf('class="skip"')).toBeLessThan(body.indexOf('<main'));
  });
});
