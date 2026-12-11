import { buildStatusView, type PairView } from './status.js';
import { fullStatus } from './status-fixture.js';
import type { Level } from './banks.js';

// Test helpers only: no production module imports this file.
// The server render of a component has comments and the scoped class of Svelte in it.

// The markup without the comments that Svelte adds, so a test reads the elements.
export function withoutComments(html: string): string {
  return html.replace(/<!--[\s\S]*?-->/g, '');
}

// The text of the markup, without tags, comments and extra spaces.
export function textOf(html: string): string {
  return withoutComments(html)
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// One pair of a status with every pair of the bank list, as the status screen builds it.
export function pairOf(
  origin: string,
  destination: string,
  level: Level,
  reports: number
): PairView {
  const view = buildStatusView(fullStatus({ [`${origin}-${destination}`]: [level, reports] }));
  return view.all.find((pair) => pair.key === `${origin}-${destination}`)!;
}
