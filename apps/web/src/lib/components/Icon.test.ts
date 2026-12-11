import { render } from 'svelte/server';
import { describe, expect, it } from 'vitest';
import { FAILURE_TYPES, LEVEL_LABELS } from '../banks.js';
import { FAILURE_ICONS, ICONS, LEVEL_ICONS, type IconName } from '../icons.js';
import Icon from './Icon.svelte';

describe('Icon', () => {
  it('draws the shapes of the icon in an svg that a screen reader skips', () => {
    const { body } = render(Icon, { props: { name: 'ok' } });

    expect(body).toMatch(/<svg[^>]*class="[^"]*ic[^"]*"[^>]*data-icon="ok"[^>]*aria-hidden="true"/);
    expect(body).toContain('viewBox="0 0 24 24"');
    expect(body).toMatch(/<circle[^>]*cx="12"[^>]*cy="12"[^>]*r="9"/);
    expect(body).toContain('d="m8.2 12.4 2.6 2.6 5-5.4"');
  });

  it('fills the hexagon of Muchos reportes and keeps its marks readable on the fill', () => {
    const { body } = render(Icon, { props: { name: 'many' } });

    expect(body).toContain('fill="currentColor"');
    expect(body.match(/style="stroke:var\(--onmark,#fff\)"/g)).toHaveLength(2);
  });

  it('draws every icon with at least one shape', () => {
    for (const name of Object.keys(ICONS) as IconName[]) {
      const { body } = render(Icon, { props: { name } });

      expect(body, name).toMatch(/<(path|circle|rect) /);
    }
  });
});

describe('the icons of the levels and the failures', () => {
  it('gives each level its own shape: circle, triangle, hexagon', () => {
    expect(Object.keys(LEVEL_ICONS)).toEqual(Object.keys(LEVEL_LABELS));
    expect(LEVEL_ICONS).toEqual({
      normal: 'ok',
      posibles_problemas: 'some',
      muchos_reportes: 'many'
    });
    expect(new Set(Object.values(LEVEL_ICONS)).size).toBe(3);
  });

  it('gives each failure type of the form its own icon', () => {
    expect(Object.keys(FAILURE_ICONS)).toEqual(Object.keys(FAILURE_TYPES));
    expect(new Set(Object.values(FAILURE_ICONS)).size).toBe(4);
    for (const name of Object.values(FAILURE_ICONS)) expect(ICONS).toHaveProperty(name);
  });
});
