<script lang="ts">
  import { tick } from 'svelte';
  import { counterpart, openPair, type BankView, type Direction } from '../bank-view.js';
  import { bankCode, bankName } from '../banks.js';
  import { LEVEL_ICONS } from '../icons.js';
  import { reportLink } from '../pair-link.js';
  import { buildShareText, buildShareUrl, shareBank } from '../share.js';
  import type { StatusView } from '../status.js';
  import BankBubble from './BankBubble.svelte';
  import BankSheet from './BankSheet.svelte';
  import CustomerSheet from './CustomerSheet.svelte';
  import Icon from './Icon.svelte';
  import PairCard from './PairCard.svelte';
  import { createSheet } from '../sheet.js';

  // bank: the bank of ?banco=, if the link names one. direction and picked: what the person chose in
  // the panel. The page holds them, because the matrix rings the open pair too.
  let {
    view,
    bank,
    direction = $bindable('entrada'),
    picked = $bindable(),
    ago,
    stale,
    // Test-only prop to control shareStatus for branch coverage.
    // In production, the internal reactive state is used.
    shareStatus: externalShareStatus
  }: {
    view: StatusView;
    bank: BankView | undefined;
    direction?: Direction;
    picked?: string;
    ago: string;
    stale: boolean;
    shareStatus?: 'idle' | 'copied' | 'error';
  } = $props();

  let group = $derived(bank?.[direction]);
  // The pair that the panel shows open: the one the person chose, or the most severe one.
  let open = $derived(group && openPair(group, picked));
  const bankSheet = createSheet();
  const customerSheet = createSheet();
  let readout = $state<HTMLElement>();

  // Internal reactive state for production use
  let internalShareStatus = $state<'idle' | 'copied' | 'error'>('idle');

  // Use external prop for testing, internal state for production
  // $derived ensures it reacts to changes in either source
  let shareStatus = $derived(externalShareStatus ?? internalShareStatus);

  // c8 ignore start: interactive handler tested in share.test.ts and e2e
  async function handleShare() {
    if (!bank) return;
    internalShareStatus = 'idle';
    const text = buildShareText(view, bank);
    const url = buildShareUrl(bank.bank);
    await shareBank(
      { title: `Estado de ${bank.name}`, text, url },
      () => (internalShareStatus = 'copied'),
      () => (internalShareStatus = 'error')
    );
  }
  // c8 ignore stop
</script>

<!-- "Tu banco": one bank, its payments in (entrada) and out (salida), and the pair that the person
     taps, open in place. The bank lives in ?banco=, so a shared link or a reload shows the same
     bank. -->
<section class="bank" id="tu-banco" aria-labelledby="h-bank">
  <h2 id="h-bank">Tu banco</h2>
  <div class="panel">
    {#if bank && group}
      <div class="who">
        <span class="mark"><BankBubble code={bankCode(bank.bank)} /></span>
        <h3>{bank.name}</h3>
        <button
          class="btn-soft"
          type="button"
          aria-haspopup="dialog"
          onclick={() => bankSheet.open()}
        >
          Cambiar<Icon name="chev" />
        </button>
        <p>Pagos de los últimos {view.windowMinutes} minutos</p>
        <button
          class="btn-soft share"
          type="button"
          onclick={handleShare}
          aria-label="Compartir estado de {bank.name}"
        >
          {#if shareStatus === 'copied'}
            <span aria-live="polite">¡Copiado!</span>
          {:else if shareStatus === 'error'}
            <span aria-live="polite" class="share-error">Error</span>
          {:else}
            Compartir
          {/if}
        </button>
      </div>

      <div class="seg" role="radiogroup" aria-label="Entrada o salida de pagos">
        {#each [bank.entrada, bank.salida] as side (side.direction)}
          <label>
            <input type="radio" name="direction" value={side.direction} bind:group={direction} />
            <span class="seg-b lv-{side.level}">
              <b>{side.title}</b>
              <em><Icon name={LEVEL_ICONS[side.level]} />{side.levelLabel}</em>
            </span>
          </label>
        {/each}
      </div>

      <p class="dir-t">{group.caption}</p>
      <p class="dir-s" aria-live="polite">{group.summary}</p>
      <p class="dir-h">Toca un banco para ver ese par.</p>

      <ul class="cps">
        {#each group.pairs as pair (pair.key)}
          <li>
            {#if pair.key === open?.key}
              <div
                class="readout"
                bind:this={readout}
                tabindex="-1"
                role="group"
                aria-label="Pago de {bankName(pair.origin)} a {bankName(pair.destination)}"
              >
                <PairCard {pair} open>
                  <a class="btn-soft" href={reportLink(pair.origin, pair.destination)}>
                    <Icon name="report" />Reportar este par
                  </a>
                  <button class="btn-soft" type="button" onclick={() => customerSheet.open()}>
                    <Icon name="eye" />Mostrar al cliente
                  </button>
                </PairCard>
              </div>
            {:else}
              {@const other = counterpart(pair, direction)}
              {@const quiet = pair.level === 'normal' && pair.reports === 0}
              <button
                class="cp lv-{pair.level}"
                class:quiet
                type="button"
                onclick={async () => {
                  picked = pair.key;
                  await tick();
                  readout?.scrollIntoView({ block: 'nearest' });
                  readout?.focus({ preventScroll: true });
                }}
              >
                <BankBubble code={bankCode(other)} />
                <span class="cpn">
                  <b>{bankName(other)}</b>
                  {#if !quiet}
                    <em><Icon name={LEVEL_ICONS[pair.level]} />{pair.levelLabel}</em>
                  {/if}
                </span>
                {#if quiet}
                  <span class="nl"><Icon name="ok" />{pair.levelLabel}</span>
                {:else}
                  <span class="cpc" aria-hidden="true">{pair.reports}</span>
                  <span class="sr-only">
                    {pair.reports}
                    {pair.reports === 1 ? 'persona' : 'personas'}
                  </span>
                {/if}
                <Icon name="chev" />
              </button>
            {/if}
          </li>
        {/each}
      </ul>
    {:else}
      <div class="empty">
        <h3>Elige tu banco</h3>
        <p>Verás los pagos que llegan a tu banco y los que salen de él.</p>
        <button class="btn" type="button" aria-haspopup="dialog" onclick={() => bankSheet.open()}>
          Elige un banco
        </button>
      </div>
    {/if}
  </div>
  <BankSheet sheet={bankSheet} current={bank?.bank} />
  {#if open}
    <CustomerSheet
      sheet={customerSheet}
      pair={open}
      {ago}
      {stale}
      windowMinutes={view.windowMinutes}
    />
  {/if}
</section>

<style>
  h2 {
    margin-bottom: 0.875rem;
    font-size: 1.375rem;
    font-weight: 700;
    letter-spacing: -0.01em;
    line-height: 1.2;
  }

  .panel {
    padding: 1.25rem;
    border-radius: 1.75rem;
    background: var(--card);
    box-shadow: var(--shadow-2);
  }

  .who {
    display: grid;
    grid-template-areas:
      'mark name change'
      'window window window'
      'share share share';
    grid-template-columns: auto 1fr auto;
    gap: 0.5rem 0.875rem;
    align-items: center;
  }

  .mark {
    --bk: 3.5rem;
    --bk-line: var(--ink);

    grid-area: mark;
  }

  .who h3 {
    grid-area: name;
    min-width: 0;
    overflow-wrap: anywhere;
    font-size: 1.75rem;
    font-weight: 800;
    letter-spacing: -0.02em;
    line-height: 1.1;
  }

  .who .btn-soft {
    grid-area: change;
  }

  /* On a narrow phone the name needs the width: the change button goes under it. */
  @media (max-width: 23.5rem) {
    .who {
      grid-template-areas:
        'mark name'
        'change change'
        'window window'
        'share share';
      grid-template-columns: auto minmax(0, 1fr);
    }

    .who .btn-soft {
      justify-self: start;
    }
  }

  .who p {
    grid-area: window;
    color: var(--ink-2);
    font-size: 0.9375rem;
  }

  /* The share button has its own row, under the window of the count. */
  .who .btn-soft.share {
    grid-area: share;
    justify-self: start;
  }

  .share-error {
    color: var(--m-fg);
  }

  /* Entrada or salida: two big tiles, each with the level of its worst pair. */
  .seg {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.25rem;
    padding: 0.25rem;
    margin-top: 1.125rem;
    border-radius: 1.5rem;
    background: var(--sunk);
  }

  .seg input {
    position: absolute;
    width: 1px;
    height: 1px;
    opacity: 0;
  }

  .seg-b {
    --ic: 1.0625rem;
    --onmark: var(--sunk);

    display: flex;
    flex-direction: column;
    gap: 0.125rem;
    min-height: 4rem;
    padding: 0.625rem 0.5rem 0.625rem 0.75rem;
    border: 2px solid transparent;
    border-radius: 1.25rem;
    cursor: pointer;
    transition:
      background 0.2s,
      box-shadow 0.2s;
  }

  .seg-b b {
    font-size: 1.0625rem;
    font-weight: 800;
  }

  .seg-b em {
    display: flex;
    gap: 0.25rem;
    align-items: center;
    color: var(--fg);
    font-size: 0.8125rem;
    font-style: normal;
    font-weight: 600;
    line-height: 1.2;
  }

  .seg-b em :global(.ic) {
    flex: none;
    color: var(--mark);
  }

  .seg input:checked + .seg-b {
    --onmark: var(--card);

    border-color: var(--brand);
    background: var(--card);
    box-shadow: var(--shadow-1);
  }

  .seg input:focus-visible + .seg-b {
    outline: 3px solid var(--ink);
    outline-offset: 2px;
  }

  .dir-t {
    margin-top: 1.25rem;
    color: var(--ink-2);
    font-size: 0.875rem;
    font-weight: 600;
  }

  .dir-s {
    margin-top: 0.125rem;
    font-size: 1.125rem;
    font-weight: 700;
    line-height: 1.3;
    text-wrap: balance;
  }

  .dir-h {
    margin-top: 0.5rem;
    color: var(--ink-2);
    font-size: 0.9375rem;
  }

  .cps {
    display: grid;
    gap: 0.375rem;
    margin-top: 0.875rem;
  }

  /* One bank of the list: a row you can tap. Only a pair with reports has a tint, a dashed or a
     thick edge and a count, so the quiet banks stay quiet. */
  .cp {
    --bk: 2.625rem;
    --bk-line: var(--line);
    --ic: 1.125rem;

    display: flex;
    gap: 0.75rem;
    align-items: center;
    width: 100%;
    min-height: 4rem;
    padding: 0.375rem 0.75rem 0.375rem 0.5rem;
    border: 2px solid var(--mark);
    border-radius: 1.25rem;
    background: var(--bg);
    color: var(--fg);
    text-align: left;
  }

  .cp.lv-posibles_problemas {
    border-style: dashed;
  }

  .cp:hover {
    border-color: var(--brand);
  }

  .cp.quiet,
  .cp.lv-normal {
    border-color: transparent;
    background: var(--ground);
    color: var(--ink);
  }

  .cp.quiet {
    --bk: 2.25rem;

    min-height: 3rem;
    padding-block: 0.25rem;
  }

  .cp.quiet:hover,
  .cp.lv-normal:hover {
    border-color: var(--brand);
  }

  .cp:not(.lv-normal) {
    --bk-line: var(--mark);
  }

  .cpn {
    display: flex;
    flex: 1;
    flex-direction: column;
    min-width: 0;
    line-height: 1.2;
  }

  .cpn b {
    font-size: 1rem;
    font-weight: 700;
  }

  .cpn em {
    display: flex;
    gap: 0.3125rem;
    align-items: center;
    margin-top: 0.125rem;
    font-size: 0.8125rem;
    font-style: normal;
    font-weight: 700;
  }

  .cpn em :global(.ic) {
    --onmark: var(--bg);

    color: var(--mark);
  }

  .cpc {
    font-size: 1.75rem;
    font-weight: 800;
    letter-spacing: -0.02em;
    line-height: 1;
  }

  .nl {
    --ic: 1rem;

    display: flex;
    gap: 0.3125rem;
    align-items: center;
    color: var(--ink-2);
    font-size: 0.8125rem;
    font-weight: 500;
  }

  .cp > :global(.ic) {
    --ic: 1.125rem;

    color: inherit;
  }

  /* The open pair. The ring of the focus is round, like the card. */
  .readout {
    margin-block: 0.375rem;
    border-radius: 1.5rem;
  }

  .readout:focus-visible {
    outline-offset: 6px;
  }

  .readout :global(.btn-soft),
  .readout .btn-soft {
    flex: 1 1 9rem;
    border-color: var(--fg);
    background: rgb(255 255 255 / 75%);
  }

  .empty h3 {
    font-size: 1.5rem;
    font-weight: 800;
    letter-spacing: -0.01em;
  }

  .empty p {
    margin: 0.25rem 0 1rem;
    color: var(--ink-2);
  }
</style>
