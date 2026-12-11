<script lang="ts">
  import { pairNote } from '../bank-view.js';
  import { bankCode } from '../banks.js';
  import type { Sheet } from '../sheet.js';
  import { MESSAGES, type PairView } from '../status.js';
  import BankBubble from './BankBubble.svelte';
  import Icon from './Icon.svelte';
  import LevelChip from './LevelChip.svelte';
  import Pipe from './Pipe.svelte';

  // The phone turned around for the payer: the pair, the level, the count and the exact sentence of
  // the API, big enough to read from the other side of the counter. It counts people, never says
  // that a payment arrived or failed (R4).
  let {
    sheet,
    pair,
    ago,
    stale,
    windowMinutes
  }: { sheet: Sheet; pair: PairView; ago: string; stale: boolean; windowMinutes: number } =
    $props();

  let note = $derived(pairNote(pair));

  let dialog = $state<HTMLDialogElement>();

  // The browser shows a dialog with a method, not with an attribute: this keeps both in step.
  $effect(() => {
    const element = dialog;
    if (!element) return;
    return sheet.subscribe((shown) => {
      if (shown && !element.open) element.showModal();
      else if (!shown && element.open) element.close();
    });
  });
</script>

<dialog
  class="show lv-{pair.level}"
  class:stale
  bind:this={dialog}
  aria-labelledby="show-title"
  onclose={() => sheet.close()}
>
  <div class="in">
    <div class="top">
      <p>Actualizado {ago} · últimos {windowMinutes} minutos</p>
      <button class="x" type="button" aria-label="Cerrar" onclick={() => sheet.close()}>
        <Icon name="close" />
      </button>
    </div>
    {#if stale}
      <p class="old"><Icon name="stale" />{MESSAGES.stale}</p>
    {/if}
    <div class="route" aria-hidden="true">
      <BankBubble code={bankCode(pair.origin)} />
      <Pipe level={pair.level} />
      <BankBubble code={bankCode(pair.destination)} />
    </div>
    <h2 id="show-title">{pair.route}</h2>
    <p><LevelChip level={pair.level} /></p>
    <p class="big" aria-hidden="true">
      {pair.reports}<small>{pair.reports === 1 ? 'persona' : 'personas'}</small>
    </p>
    <p class="msg">{pair.message}</p>
    {#if note}
      <p class="note">{note}</p>
    {/if}
  </div>
</dialog>

<style>
  .show {
    width: 100%;
    max-width: none;
    height: 100dvh;
    max-height: none;
    padding: 0;
    margin: 0;
    border: 0;
    background: var(--bg);
    color: var(--fg);
  }

  .show::backdrop {
    background: var(--bg);
  }

  /* An old status looks old here too: a dashed edge and a hatch, as on the status screen. */
  .show.stale {
    border: 0.375rem dashed #8c8068;
    background-image: repeating-linear-gradient(
      135deg,
      rgb(60 50 30 / 10%) 0 2px,
      transparent 2px 9px
    );
    filter: grayscale(0.9);
  }

  .in {
    display: flex;
    flex-direction: column;
    gap: 1.25rem;
    max-width: 44rem;
    min-height: 100%;
    padding: 1rem 1.25rem 2rem;
    margin-inline: auto;
  }

  .top {
    display: flex;
    gap: 1rem;
    align-items: center;
    justify-content: space-between;
  }

  .top p {
    font-size: 0.9375rem;
    font-weight: 600;
  }

  .x {
    display: grid;
    flex: none;
    place-items: center;
    width: 2.75rem;
    height: 2.75rem;
    border: 0;
    border-radius: 50%;
    background: var(--card);
    color: var(--ink);
  }

  .old {
    display: flex;
    gap: 0.5rem;
    align-items: center;
    font-weight: 700;
  }

  .route {
    display: flex;
    gap: 0.75rem;
    align-items: center;
    margin-top: 1rem;
    --bk: 4.5rem;
    --pipe-h: 1.375rem;
  }

  .route :global(.bk) {
    border-width: 3px;
  }

  h2 {
    font-size: 2.25rem;
    font-weight: 800;
    letter-spacing: -0.025em;
    line-height: 1.05;
    text-wrap: balance;
  }

  .show :global(.chip) {
    padding: 0.5rem 1rem 0.5rem 0.625rem;
    font-size: 1.0625rem;
    --ic: 1.375rem;
  }

  .big {
    font-size: 5.5rem;
    font-weight: 800;
    letter-spacing: -0.04em;
    line-height: 0.9;
  }

  .big small {
    display: inline-block;
    margin-left: 0.5rem;
    font-size: 1.25rem;
    font-weight: 700;
    letter-spacing: 0;
  }

  .msg {
    font-size: 1.5rem;
    font-weight: 500;
    line-height: 1.3;
    text-wrap: pretty;
  }

  .note {
    padding-top: 0.75rem;
    border-top: 2px solid var(--mark);
    font-size: 1.0625rem;
    font-weight: 600;
  }
</style>
