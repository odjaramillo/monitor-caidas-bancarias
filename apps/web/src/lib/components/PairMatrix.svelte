<script lang="ts">
  import { LEVEL_LABELS, type BankId } from '../banks.js';
  import { buildMatrix } from '../matrix.js';
  import type { StatusView } from '../status.js';

  let { view, banco }: { view: StatusView; banco: BankId | undefined } = $props();

  const legend = Object.entries(LEVEL_LABELS);

  let matrix = $derived(buildMatrix(view.all));
</script>

<!-- The 100 pairs at a glance: origin in rows, destination in columns.
     A tap on a bank code or a cell opens that bank in "Tu banco". -->
<section class="matrix" aria-labelledby="h-all">
  <h2 class="title" id="h-all">Todos los pares</h2>
  <p class="hint">
    Filas: banco de origen. Columnas: banco de destino. Toca un banco para ver su entrada y su
    salida.
  </p>
  <ul class="legend">
    {#each legend as [level, label] (level)}
      <li><i class="swatch fill-{level}"></i>{label}</li>
    {/each}
  </ul>
  <div class="frame">
    <table aria-labelledby="h-all">
      <thead>
        <tr>
          <th scope="col"><span class="sr-only">Origen / destino</span></th>
          {#each matrix.banks as column (column.id)}
            <th scope="col">
              <a href="?banco={column.id}#tu-banco" aria-current={column.id === banco || undefined}>
                <span aria-hidden="true">{column.code}</span>
                <span class="sr-only">{column.name}</span>
              </a>
            </th>
          {/each}
        </tr>
      </thead>
      <tbody>
        {#each matrix.rows as row (row.bank.id)}
          <tr>
            <th scope="row">
              <a
                href="?banco={row.bank.id}#tu-banco"
                aria-current={row.bank.id === banco || undefined}
              >
                <span aria-hidden="true">{row.bank.code}</span>
                <span class="sr-only">{row.bank.name}</span>
              </a>
            </th>
            {#each row.cells as cell (cell.key)}
              {#if cell.kind === 'pair'}
                <!-- Out of the tab order: the row and column codes are the keyboard path. -->
                <td class="fill-{cell.level}">
                  <a href="?banco={row.bank.id}#tu-banco" tabindex="-1">
                    <span aria-hidden="true">{cell.reports}</span>
                    <span class="sr-only">{cell.label}</span>
                  </a>
                </td>
              {:else}
                <td class="empty">
                  <span aria-hidden="true">·</span>
                  <span class="sr-only">{cell.label}</span>
                </td>
              {/if}
            {/each}
          </tr>
        {/each}
      </tbody>
    </table>
  </div>
</section>

<style>
  .hint {
    max-width: 36rem;
    margin-bottom: 0.625rem;
    color: var(--mute);
    font-size: 0.875rem;
  }

  .legend {
    display: flex;
    flex-wrap: wrap;
    gap: 0.375rem 0.875rem;
    margin-bottom: 0.625rem;
    font: 700 0.8125rem/1 var(--cond);
    letter-spacing: 0.04em;
    text-transform: uppercase;
  }

  .legend li {
    display: flex;
    gap: 0.375rem;
    align-items: center;
  }

  .swatch {
    width: 0.875rem;
    height: 0.875rem;
    border: 1px solid var(--ink);
  }

  /* A last resort for phones narrower than 360 px: the table scrolls inside its frame. */
  .frame {
    overflow-x: auto;
  }

  table {
    width: 100%;
    min-width: 20rem;
    border-collapse: separate;
    border-spacing: 2px;
    table-layout: fixed;
    font: 600 0.75rem/1 var(--mono);
    font-variant-numeric: tabular-nums;
  }

  th {
    height: 1.75rem;
    font: 700 0.75rem/1 var(--cond);
    letter-spacing: 0.02em;
  }

  th[scope='row'] {
    width: 2.5rem;
    text-align: left;
  }

  thead th:first-child {
    width: 2.5rem;
  }

  td {
    height: 1.875rem;
    padding: 0;
    text-align: center;
  }

  /* "Muchos reportes" also gets a black frame, for people who do not tell red from green. */
  td.fill-muchos_reportes {
    outline: 2px solid var(--ink);
    outline-offset: -4px;
    font-weight: 600;
  }

  td.empty {
    color: var(--mute);
  }

  th a,
  td a {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 100%;
    height: 100%;
    min-height: 1.75rem;
    text-decoration: none;
  }

  th[scope='row'] a {
    justify-content: flex-start;
    padding-left: 0.25rem;
  }

  th a:hover,
  td a:hover {
    text-decoration: underline;
  }

  /* The chosen bank: its code turns into a black label. */
  a[aria-current='true'] {
    background: var(--ink);
    color: var(--card);
  }

  @media (min-width: 40rem) {
    table {
      font-size: 0.9375rem;
    }

    th {
      height: 2.25rem;
      font-size: 0.9375rem;
    }

    th[scope='row'],
    thead th:first-child {
      width: 3.25rem;
    }

    td {
      height: 2.75rem;
    }
  }
</style>
