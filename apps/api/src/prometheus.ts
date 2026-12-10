// A small writer of the Prometheus text format, version 0.0.4. The API needs two counters, one
// histogram and a few gauges, so this file replaces a client library (docs/decisiones.md, D28).

export type Labels = Record<string, string>;

export interface Sample {
  labels?: Labels;
  value: number;
}

export interface Counter {
  inc(labels?: Labels): void;
}

export interface Histogram {
  observe(value: number, labels?: Labels): void;
}

interface Family {
  name: string;
  help: string;
  type: 'counter' | 'histogram' | 'gauge';
}

interface Declaration {
  name: string;
  help: string;
  // The label names, in the order they appear in each line. Their values must be a small closed set.
  labels?: string[];
}

export interface Registry {
  counter(declaration: Declaration): Counter;
  histogram(declaration: Declaration & { buckets: number[] }): Histogram;
  // The collector runs at every render, so the value is as fresh as the scrape.
  gauge(declaration: Declaration & { collect: () => Sample[] | Promise<Sample[]> }): void;
  render(): Promise<string>;
}

// Backslash, quote and new line are the three characters that the format escapes in a label value.
function escapeValue(value: string): string {
  return value.replaceAll('\\', '\\\\').replaceAll('"', '\\"').replaceAll('\n', '\\n');
}

function escapeHelp(help: string): string {
  return help.replaceAll('\\', '\\\\').replaceAll('\n', '\\n');
}

// {a="1",b="2"} from the pairs, or an empty text when there are none.
function formatLabels(pairs: [string, string][]): string {
  if (pairs.length === 0) return '';
  return `{${pairs.map(([name, value]) => `${name}="${escapeValue(value)}"`).join(',')}}`;
}

function header({ name, help, type }: Family): string[] {
  return [`# HELP ${name} ${escapeHelp(help)}`, `# TYPE ${name} ${type}`];
}

// One series per distinct tuple of label values. The tuple is the key of the map.
interface Series<T> {
  values: string[];
  state: T;
}

function createSeriesMap<T>(names: string[], create: () => T) {
  const map = new Map<string, Series<T>>();
  return {
    // The same tuple always returns the same state.
    get(labels: Labels = {}): T {
      const values = names.map((name) => labels[name]);
      const key = values.join('\u0000');
      let series = map.get(key);
      if (!series) {
        series = { values, state: create() };
        map.set(key, series);
      }
      return series.state;
    },
    entries(): Series<T>[] {
      return [...map.values()];
    },
    pairs(series: Series<T>, extra: [string, string][] = []): [string, string][] {
      return [
        ...names.map((name, index): [string, string] => [name, series.values[index]]),
        ...extra
      ];
    }
  };
}

function counterFamily({ name, help, labels = [] }: Declaration) {
  const family: Family = { name, help, type: 'counter' };
  const series = createSeriesMap(labels, () => ({ value: 0 }));
  const counter: Counter = {
    inc(values) {
      series.get(values).value += 1;
    }
  };
  const render = () => [
    ...header(family),
    ...series.entries().map((s) => `${name}${formatLabels(series.pairs(s))} ${s.state.value}`)
  ];
  return { counter, render };
}

interface HistogramState {
  // How many observations fell in each bucket alone. The last slot is the one above every bound.
  counts: number[];
  sum: number;
}

function histogramFamily({
  name,
  help,
  labels = [],
  buckets
}: Declaration & { buckets: number[] }) {
  const family: Family = { name, help, type: 'histogram' };
  const series = createSeriesMap<HistogramState>(labels, () => ({
    counts: new Array<number>(buckets.length + 1).fill(0),
    sum: 0
  }));
  const histogram: Histogram = {
    observe(value, values) {
      const state = series.get(values);
      const index = buckets.findIndex((bound) => value <= bound);
      state.counts[index === -1 ? buckets.length : index] += 1;
      state.sum += value;
    }
  };
  const lines = (s: Series<HistogramState>) =>
    histogramLines(name, buckets, s, (extra) => formatLabels(series.pairs(s, extra)));
  const render = () => [...header(family), ...series.entries().flatMap(lines)];
  return { histogram, render };
}

// The cumulative bucket lines of one series, then its sum and its count.
function histogramLines(
  name: string,
  buckets: number[],
  { state }: Series<HistogramState>,
  labelsWith: (extra: [string, string][]) => string
): string[] {
  let cumulative = 0;
  const bounds = [...buckets.map(String), '+Inf'];
  const rows = bounds.map((le, index) => {
    cumulative += state.counts[index];
    return `${name}_bucket${labelsWith([['le', le]])} ${cumulative}`;
  });
  return [
    ...rows,
    `${name}_sum${labelsWith([])} ${state.sum}`,
    `${name}_count${labelsWith([])} ${cumulative}`
  ];
}

// createRegistry returns an empty registry. Families render in the order they were declared.
export function createRegistry(): Registry {
  const renderers: (() => string[] | Promise<string[]>)[] = [];
  return {
    counter(declaration) {
      const { counter, render } = counterFamily(declaration);
      renderers.push(render);
      return counter;
    },
    histogram(declaration) {
      const { histogram, render } = histogramFamily(declaration);
      renderers.push(render);
      return histogram;
    },
    gauge({ name, help, collect }) {
      renderers.push(async () => [
        ...header({ name, help, type: 'gauge' }),
        ...(await collect()).map(
          ({ labels = {}, value }) => `${name}${formatLabels(Object.entries(labels))} ${value}`
        )
      ]);
    },
    async render() {
      const blocks = await Promise.all(renderers.map((render) => render()));
      const lines = blocks.flat();
      return lines.length === 0 ? '' : `${lines.join('\n')}\n`;
    }
  };
}
