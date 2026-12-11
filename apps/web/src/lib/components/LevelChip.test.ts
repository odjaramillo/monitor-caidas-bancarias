import { render } from 'svelte/server';
import { describe, expect, it } from 'vitest';
import { LEVEL_LABELS, type Level } from '../banks.js';
import LevelChip from './LevelChip.svelte';

describe('LevelChip', () => {
  it.each([
    ['normal', 'ok'],
    ['posibles_problemas', 'some'],
    ['muchos_reportes', 'many']
  ] as [Level, string][])(
    'says the level %s as text, with the shape %s and its own level class',
    (level, icon) => {
      const { body } = render(LevelChip, { props: { level } });

      expect(body).toContain(LEVEL_LABELS[level]);
      expect(body).toContain(`data-icon="${icon}"`);
      expect(body).toMatch(new RegExp(`class="[^"]*lv-${level}[^"]*"`));
    }
  );
});
