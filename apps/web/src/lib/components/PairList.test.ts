import { render } from 'svelte/server';
import { describe, expect, it } from 'vitest';
import { pairOf, withoutComments } from '../test-html.js';
import PairList from './PairList.svelte';

describe('PairList', () => {
  it('lists one card per pair, in the order it receives them', () => {
    const pairs = [
      pairOf('banesco', 'mercantil', 'muchos_reportes', 12),
      pairOf('mercantil', 'banesco', 'posibles_problemas', 3)
    ];

    const body = withoutComments(render(PairList, { props: { pairs } }).body);

    expect(body.match(/<li>/g)).toHaveLength(2);
    expect(body.match(/<article /g)).toHaveLength(2);
    expect(body.indexOf('Banesco → Mercantil')).toBeLessThan(body.indexOf('Mercantil → Banesco'));
  });

  it('lists nothing for no pairs', () => {
    const body = render(PairList, { props: { pairs: [] } }).body;

    expect(body).not.toContain('<li');
  });
});
