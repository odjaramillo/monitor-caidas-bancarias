import { render } from 'svelte/server';
import { describe, expect, it } from 'vitest';
import type { Level } from '../banks.js';
import { withoutComments } from '../test-html.js';
import Pipe from './Pipe.svelte';

const pipe = (level: Level) => withoutComments(render(Pipe, { props: { level } }).body);

// A bar of the pipe: an empty i element that has only the scoped class of the component.
const BAR = /<i class="svelte-\w+"><\/i>/g;

describe('Pipe', () => {
  it('is whole in Normal: one bar, no cut', () => {
    const body = pipe('normal');

    expect(body).toMatch(/class="[^"]*pipe-normal[^"]*"/);
    expect(body.match(BAR)).toHaveLength(1);
    expect(body).not.toContain('class="gap');
  });

  it('is dashed in Posibles problemas: four bars', () => {
    const body = pipe('posibles_problemas');

    expect(body).toMatch(/class="[^"]*pipe-posibles_problemas[^"]*"/);
    expect(body.match(BAR)).toHaveLength(4);
    expect(body).not.toContain('class="gap');
  });

  it('is cut in Muchos reportes: two ends facing each other and the hexagon between them', () => {
    const body = pipe('muchos_reportes');

    expect(body).toMatch(/class="[^"]*pipe-muchos_reportes[^"]*"/);
    expect(body).toMatch(/<i class="l svelte-\w+"><\/i>\s*<b class="gap svelte-\w+">/);
    expect(body).toContain('data-icon="many"');
    expect(body).toMatch(/<i class="r svelte-\w+"><\/i>/);
  });

  it('is only a drawing for a screen reader, and carries the coin of every level', () => {
    for (const level of ['normal', 'posibles_problemas', 'muchos_reportes'] as const) {
      const body = pipe(level);

      expect(body).toContain('aria-hidden="true"');
      expect(body).toMatch(/<span class="[^"]*coin[^"]*"><\/span>/);
    }
  });
});
