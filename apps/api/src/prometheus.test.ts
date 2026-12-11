import { describe, expect, it } from 'vitest';
import { createRegistry } from './prometheus.js';

describe('createRegistry', () => {
  it('renders nothing for an empty registry', async () => {
    expect(await createRegistry().render()).toBe('');
  });

  it('renders a counter with its help, its type and one line per label set', async () => {
    const registry = createRegistry();
    const hits = registry.counter({
      name: 'app_hits_total',
      help: 'Hits.',
      labels: ['route', 'code']
    });

    hits.inc({ route: '/a', code: '200' });
    hits.inc({ route: '/a', code: '200' });
    hits.inc({ route: '/b', code: '500' });

    expect(await registry.render()).toBe(
      [
        '# HELP app_hits_total Hits.',
        '# TYPE app_hits_total counter',
        'app_hits_total{route="/a",code="200"} 2',
        'app_hits_total{route="/b",code="500"} 1',
        ''
      ].join('\n')
    );
  });

  it('renders a counter without labels as a bare name', async () => {
    const registry = createRegistry();
    registry.counter({ name: 'app_starts_total', help: 'Starts.' }).inc();

    expect(await registry.render()).toContain('app_starts_total 1\n');
  });

  it('escapes backslashes, quotes and new lines in a label value and in the help', async () => {
    const registry = createRegistry();
    const odd = registry.counter({ name: 'app_odd_total', help: 'A\\B\nC.', labels: ['v'] });

    odd.inc({ v: 'a\\b"c\nd' });

    const text = await registry.render();
    expect(text).toContain('# HELP app_odd_total A\\\\B\\nC.\n');
    expect(text).toContain('app_odd_total{v="a\\\\b\\"c\\nd"} 1\n');
  });

  it('renders a histogram with cumulative buckets, +Inf, sum and count', async () => {
    const registry = createRegistry();
    const seconds = registry.histogram({
      name: 'app_seconds',
      help: 'Time.',
      labels: ['route'],
      buckets: [0.5, 1]
    });

    seconds.observe(0.25, { route: '/a' });
    // A value on the edge of a bucket belongs to that bucket.
    seconds.observe(0.5, { route: '/a' });
    seconds.observe(0.75, { route: '/a' });
    seconds.observe(30, { route: '/a' });

    expect(await registry.render()).toBe(
      [
        '# HELP app_seconds Time.',
        '# TYPE app_seconds histogram',
        'app_seconds_bucket{route="/a",le="0.5"} 2',
        'app_seconds_bucket{route="/a",le="1"} 3',
        'app_seconds_bucket{route="/a",le="+Inf"} 4',
        'app_seconds_sum{route="/a"} 31.5',
        'app_seconds_count{route="/a"} 4',
        ''
      ].join('\n')
    );
  });

  it('keeps one histogram series per label set', async () => {
    const registry = createRegistry();
    const seconds = registry.histogram({
      name: 'app_s',
      help: 'T.',
      labels: ['route'],
      buckets: [1]
    });

    seconds.observe(0.5, { route: '/a' });
    seconds.observe(2, { route: '/b' });

    const text = await registry.render();
    expect(text).toContain('app_s_bucket{route="/a",le="1"} 1\n');
    expect(text).toContain('app_s_bucket{route="/b",le="1"} 0\n');
  });

  it('renders a gauge from its collector, which may be asynchronous', async () => {
    const registry = createRegistry();
    registry.gauge({
      name: 'app_size',
      help: 'Size.',
      collect: () => [{ labels: { state: 'idle' }, value: 2 }, { value: 7 }]
    });
    registry.gauge({ name: 'app_late', help: 'Late.', collect: async () => [{ value: 1.5 }] });

    const text = await registry.render();

    expect(text).toContain('# TYPE app_size gauge\napp_size{state="idle"} 2\napp_size 7\n');
    expect(text).toContain('app_late 1.5\n');
  });

  it('renders only the help and the type of a gauge without samples', async () => {
    const registry = createRegistry();
    registry.gauge({ name: 'app_none', help: 'None.', collect: () => [] });

    expect(await registry.render()).toBe('# HELP app_none None.\n# TYPE app_none gauge\n');
  });

  it('renders each family in the order it was declared', async () => {
    const registry = createRegistry();
    registry.counter({ name: 'app_first_total', help: 'A.' }).inc();
    registry.gauge({ name: 'app_second', help: 'B.', collect: () => [{ value: 1 }] });

    const text = await registry.render();

    expect(text.indexOf('app_first_total')).toBeLessThan(text.indexOf('app_second'));
  });
});
