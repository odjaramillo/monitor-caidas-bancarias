import type { FailureType, Level } from './banks.js';

// The icons of the screens. One consistent stroke, drawn on a 24 × 24 grid.
// The data is here, so a test can walk every icon. Icon.svelte draws them.
export interface Shape {
  tag: 'path' | 'circle' | 'rect';
  attrs: Record<string, string | number>;
}

const path = (d: string, attrs: Shape['attrs'] = {}): Shape => ({
  tag: 'path',
  attrs: { d, ...attrs }
});
const circle = (cx: number, cy: number, r: number): Shape => ({
  tag: 'circle',
  attrs: { cx, cy, r }
});
const rect = (x: number, y: number, size: [width: number, height: number], rx: number): Shape => ({
  tag: 'rect',
  attrs: { x, y, width: size[0], height: size[1], rx }
});

// The marks inside a filled icon take the colour of the surface under them (--onmark).
const ON_MARK = { style: 'stroke:var(--onmark,#fff)' };

export const ICONS = {
  ok: [circle(12, 12, 9), path('m8.2 12.4 2.6 2.6 5-5.4')],
  some: [
    path(
      'M10.3 4.6c.7-1.2 2.7-1.2 3.4 0l6.6 11.6c.7 1.3-.2 2.9-1.7 2.9H5.4c-1.5 0-2.4-1.6-1.7-2.9z'
    ),
    path('M12 9.6v3.6'),
    path('M12 16.1h.01')
  ],
  many: [
    path(
      'M10.6 3.1a2.8 2.8 0 0 1 2.8 0l5.9 3.4a2.8 2.8 0 0 1 1.4 2.4v6.2a2.8 2.8 0 0 1-1.4 2.4l-5.9 3.4a2.8 2.8 0 0 1-2.8 0l-5.9-3.4a2.8 2.8 0 0 1-1.4-2.4V8.9a2.8 2.8 0 0 1 1.4-2.4z',
      { fill: 'currentColor' }
    ),
    path('M12 7.8v5', ON_MARK),
    path('M12 16.1h.01', ON_MARK)
  ],
  report: [
    path(
      'M5 5.5h14a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-6.2L8 21v-3.5H5a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2z'
    ),
    path('M12 8.6v5.6M9.2 11.4h5.6')
  ],
  back: [path('M19 12H5m6-6-6 6 6 6')],
  chev: [path('m6 9 6 6 6-6')],
  close: [path('M6 6l12 12M18 6 6 18')],
  swap: [path('M7 4v14m0 0-3-3m3 3 3-3M17 20V6m0 0-3 3m3-3 3 3')],
  stale: [circle(12, 12, 9), path('M12 7v5l3 2'), path('M4.5 4.5l15 15')],
  refresh: [
    path(
      'M20 11a8 8 0 0 0-14.3-4.2L4 8.5M4 4v4.5h4.5M4 13a8 8 0 0 0 14.3 4.2l1.7-1.7M20 20v-4.5h-4.5'
    )
  ],
  cloud: [
    path('M6.5 18.5h10.8a3.7 3.7 0 0 0 .6-7.35A5.8 5.8 0 0 0 6.7 9.9a4.3 4.3 0 0 0-.2 8.6z'),
    path('M4 4l16 16')
  ],
  hour: [
    path('M7 3h10M7 21h10'),
    path('M8 3v3.5c0 1.6 1.2 2.7 2.4 3.6l1.6 1.4 1.6-1.4c1.2-.9 2.4-2 2.4-3.6V3'),
    path('M8 21v-3.5c0-1.6 1.2-2.7 2.4-3.6l1.6-1.4 1.6 1.4c1.2.9 2.4 2 2.4 3.6V21')
  ],
  payout: [
    rect(3, 5, [14, 10], 2.5),
    path('M3 9h14'),
    path('M13 19.5h8m0 0-2.2-2.2m2.2 2.2-2.2 2.2')
  ],
  lost: [circle(5, 12, 2.5), path('M9.5 12h4M17 9.5l4 5M21 9.5l-4 5')],
  app: [rect(6.5, 2.5, [11, 19], 3), path('m10.2 9.2 3.6 3.6M13.8 9.2l-3.6 3.6M10.5 18h3')],
  pos: [
    rect(5, 2.5, [14, 19], 3),
    rect(8, 5.5, [8, 4], 1),
    path('M8.5 13h.01M12 13h.01M15.5 13h.01M8.5 16.5h.01M12 16.5h.01M15.5 16.5h.01')
  ],
  check: [path('m5 12.5 4.5 4.5L19 7.5')],
  eye: [
    path('M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z'),
    circle(12, 12, 3)
  ],
  down: [path('M12 5v14m0 0-5-5m5 5 5-5')],
  right: [path('M5 12h14m-5-5 5 5-5 5')]
} satisfies Record<string, Shape[]>;

export type IconName = keyof typeof ICONS;

// The shape of each level, so the level never depends on colour: a circle with a check, a
// triangle, a filled hexagon.
export const LEVEL_ICONS: Record<Level, IconName> = {
  normal: 'ok',
  posibles_problemas: 'some',
  muchos_reportes: 'many'
};

export const FAILURE_ICONS: Record<FailureType, IconName> = {
  no_sale: 'payout',
  sale_no_llega: 'lost',
  error_app: 'app',
  punto_de_venta: 'pos'
};
