<script lang="ts">
  import { LEVEL_LABELS, type BankId } from '../banks.js';
  import { LEVEL_ICONS } from '../icons.js';
  import { buildMatrix } from '../matrix.js';
  import type { PairView, StatusView } from '../status.js';
  import Icon from './Icon.svelte';

  // open: the pair that "Tu banco" shows open. The matrix rings it.
  let { view, banco, open }: { view: StatusView; banco: BankId | undefined; open?: PairView } =
    $props();

  const legend = Object.entries(LEVEL_LABELS);

  let matrix = $derived(buildMatrix(view.all));
</script>

<!-- The 100 pairs at a glance: origin in rows, destination in columns.
     The code of a bank, in a row or a column, opens that bank in "Tu banco".
     On a phone the cells are only to read, because ten columns are too narrow to press. -->
<section class="matrix" aria-labelledby="h-all">
  <h2 id="h-all">Todos los pares</h2>
  <div class="card">
    <p class="hint">
      Filas: banco de origen. Columnas: banco de destino. Toca un banco para ver su entrada y su
      salida.
    </p>
    <div class="axis" aria-hidden="true">
      <span>Origen <Icon name="down" /></span>
      <span>Destino <Icon name="right" /></span>
    </div>
    <table aria-labelledby="h-all">
      <thead>
        <tr>
          <th scope="col"><span class="sr-only">Origen / destino</span></th>
          {#each matrix.banks as column (column.id)}
            <th scope="col">
              <a href="?banco={column.id}#tu-banco" aria-current={column.id === banco || undefined}>
                <span class="code" aria-hidden="true">{column.code}</span>
                <span class="sr-only">{column.name}</span>
              </a>
            </th>
          {/each}
        </tr>
      </thead>
      <tbody>
        {#each matrix.rows as row (row.bank.id)}
          <tr class:sel={row.bank.id === banco}>
            <th scope="row">
              <a
                href="?banco={row.bank.id}#tu-banco"
                aria-current={row.bank.id === banco || undefined}
              >
                <span aria-hidden="true">{row.bank.code}</span>
                <span class="sr-only">{row.bank.name}</span>
              </a>
            </th>
            {#each row.cells as cell, index (cell.key)}
              {@const column = matrix.banks[index]}
              <td
                class:sel={column.id === banco}
                class:pick={cell.key === open?.key}
                class:diag={column.id === row.bank.id}
              >
                {#if cell.kind === 'pair'}
                  <!-- Out of the tab order: the codes of the row and the column are the keys. -->
                  <a class="cell c-{cell.level}" href="?banco={row.bank.id}#tu-banco" tabindex="-1">
                    {#if cell.level !== 'normal' || cell.reports > 0}
                      <span aria-hidden="true">{cell.reports}</span>
                    {/if}
                    <span class="sr-only">{cell.label}</span>
                  </a>
                {:else}
                  <span class="sr-only">{cell.label}</span>
                {/if}
              </td>
            {/each}
          </tr>
        {/each}
      </tbody>
    </table>
    <ul class="legend" aria-label="Leyenda de niveles">
      {#each legend as [level, label] (level)}
        <li class="lv-{level}">
          <!-- The sample numbers only show the marks, so a screen reader skips them. -->
          <span class="cell c-{level}" aria-hidden="true">
            {level === 'posibles_problemas' ? 3 : level === 'muchos_reportes' ? 9 : ''}
          </span>
          <Icon name={LEVEL_ICONS[level as keyof typeof LEVEL_ICONS]} />{label}
        </li>
      {/each}
    </ul>
  </div>
</section>

<style>
  h2 {
    margin-bottom: 0.875rem;
    font-size: 1.375rem;
    font-weight: 700;
    letter-spacing: -0.01em;
    line-height: 1.2;
  }

  .card {
    padding: 1rem 0.5rem 1.125rem;
    border-radius: 1.75rem;
    background: var(--card);
    box-shadow: var(--shadow-2);
  }

  .hint {
    max-width: 44rem;
    padding-inline: 0.5rem;
    color: var(--ink-2);
    font-size: 0.9375rem;
  }

  .axis {
    display: flex;
    justify-content: space-between;
    padding-inline: 0.5rem;
    margin-top: 1rem;
    color: var(--ink-2);
    font-size: 0.8125rem;
    font-weight: 700;
  }

  .axis span {
    --ic: 1rem;

    display: inline-flex;
    gap: 0.25rem;
    align-items: center;
  }

  table {
    width: 100%;
    margin-top: 0.25rem;
    border-collapse: separate;
    border-spacing: 0;
    table-layout: fixed;
  }

  th,
  td {
    height: 2.75rem;
    padding: 0;
    text-align: center;
  }

  thead th:first-child {
    width: 2.75rem;
  }

  thead th {
    height: 3rem;
    padding-bottom: 0.25rem;
    font-size: 0.75rem;
    font-weight: 800;
    letter-spacing: -0.02em;
    vertical-align: bottom;
  }

  /* The codes are the keys of the matrix. A row code is 44 × 44 px. */
  th a {
    display: grid;
    place-items: center;
    width: 100%;
    min-height: 2.75rem;
    border-radius: 0.875rem;
    color: var(--ink);
    text-decoration: none;
  }

  thead th a {
    place-items: end center;
    padding-bottom: 0.125rem;
  }

  th[scope='row'] a {
    font-size: 0.8125rem;
    font-weight: 800;
    letter-spacing: 0.01em;
  }

  th a:hover {
    background: var(--brand-soft);
  }

  /* On a phone the column codes read from the bottom up, so ten of them do not collide. */
  .code {
    display: inline-block;
    height: 2.5rem;
    font-size: 0.75rem;
    letter-spacing: 0.02em;
    line-height: 1;
    transform: rotate(180deg);
    writing-mode: vertical-rl;
  }

  /* Zebra rows. The chosen row and column are left out, so their band wins without !important. */
  tbody tr:nth-child(even):not(.sel) > :not(.diag, .sel) {
    background: rgb(242 232 216 / 45%);
  }

  td.diag {
    background: var(--sunk);
  }

  /* The chosen bank: a band across its row and its column. Its codes are underlined too. */
  tbody tr.sel > *,
  tbody td.sel {
    background: var(--brand-soft);
  }

  tr.sel > :first-child {
    border-radius: 0.875rem 0 0 0.875rem;
  }

  tr.sel > :last-child {
    border-radius: 0 0.875rem 0.875rem 0;
  }

  a[aria-current='true'] {
    color: var(--brand-d);
    font-weight: 800;
    text-decoration: underline 2px;
    text-underline-offset: 0.2em;
  }

  /* The cell of a pair: a dot, a dashed outline with a number, or a solid fill with a number. */
  .cell {
    display: inline-grid;
    place-items: center;
    width: min(1.75rem, 100%);
    height: 2.25rem;
    border-radius: 0.75rem;
    color: var(--ink);
    font-size: 0.8125rem;
    font-weight: 800;
    line-height: 1;
    text-decoration: none;
    pointer-events: none;
  }

  .c-normal {
    color: var(--ink-2);
  }

  td .c-normal:not(:has(span:not(.sr-only)))::before,
  .legend .c-normal::before {
    width: 0.3125rem;
    height: 0.3125rem;
    border-radius: 50%;
    background: #d3ddd6;
    content: '';
  }

  .c-posibles_problemas {
    border: 2px dashed var(--p-mark);
    background: var(--p-bg);
    color: var(--p-fg);
  }

  .c-muchos_reportes {
    background: var(--m-mark);
    color: #fff;
    font-size: 0.875rem;
  }

  /* The open pair of "Tu banco" has a double ring: a gap of the card colour, then the ink. */
  td.pick .cell {
    box-shadow:
      0 0 0 3px var(--card),
      0 0 0 5px var(--ink);
  }

  .legend {
    display: grid;
    gap: 0.5rem;
    padding: 1rem 0.75rem 0;
    font-size: 0.875rem;
    font-weight: 600;
  }

  .legend li {
    --ic: 1.125rem;

    display: flex;
    gap: 0.5rem;
    align-items: center;
  }

  .legend .cell {
    width: 1.5rem;
    height: 1.75rem;
    border-radius: 0.5rem;
  }

  .legend .c-normal {
    border: 1.5px solid var(--line);
  }

  .legend .lv-normal :global(.ic) {
    color: var(--n-mark);
  }

  .legend .lv-posibles_problemas :global(.ic) {
    color: var(--p-mark);
  }

  .legend .lv-muchos_reportes :global(.ic) {
    --onmark: #fff;

    color: var(--m-mark);
  }

  /* On the narrowest phones the ten columns need every pixel to stay 24 px wide or more. */
  @media (max-width: 23.5rem) {
    .card {
      padding-inline: 0.25rem;
    }

    thead th:first-child {
      width: 2.25rem;
    }
  }

  @media (min-width: 43.75rem) {
    .card {
      padding: 1.5rem 1.25rem;
    }

    .hint,
    .axis,
    .legend {
      padding-inline: 0.75rem;
    }

    .legend {
      display: flex;
      flex-wrap: wrap;
      gap: 0.5rem 1.125rem;
    }

    thead th:first-child {
      width: 4.5rem;
    }

    th,
    td {
      height: 3.5rem;
    }

    thead th {
      height: 2rem;
      font-size: 0.9375rem;
    }

    .code {
      height: auto;
      font-size: 0.9375rem;
      transform: none;
      writing-mode: horizontal-tb;
    }

    th[scope='row'] a {
      min-height: 3.25rem;
      font-size: 0.9375rem;
    }

    /* A wide screen has room: the cells are pressable and link to their origin bank. */
    .cell {
      width: 3.25rem;
      height: 2.75rem;
      border-radius: 0.875rem;
      font-size: 1.0625rem;
      pointer-events: auto;
    }

    .c-muchos_reportes {
      font-size: 1.1875rem;
    }

    td .c-normal:not(:has(span:not(.sr-only)))::before,
    .legend .c-normal::before {
      width: 0.5rem;
      height: 0.5rem;
    }

    .legend .cell {
      width: 2rem;
      height: 1.75rem;
      pointer-events: none;
    }
  }
</style>
