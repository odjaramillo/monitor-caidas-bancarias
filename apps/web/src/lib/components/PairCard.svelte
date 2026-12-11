<script lang="ts">
  import type { Snippet } from 'svelte';
  import { pairNote } from '../bank-view.js';
  import { bankCode } from '../banks.js';
  import type { PairView } from '../status.js';
  import BankBubble from './BankBubble.svelte';
  import LevelChip from './LevelChip.svelte';
  import Pipe from './Pipe.svelte';

  // open: the pair that "Tu banco" shows in place of its row. Its title is one level lower, and the
  // panel gives it its actions.
  let {
    pair,
    open = false,
    children
  }: { pair: PairView; open?: boolean; children?: Snippet } = $props();

  let note = $derived(pairNote(pair));
</script>

<!-- One pair: the level as text and shape, the count, the pipe between the two banks, and the
     sentence of the API. Severity sets the size, so a pair with many reports is the loudest. -->
<article class="pair lv-{pair.level}" class:open>
  <LevelChip level={pair.level} />
  <svelte:element this={open ? 'h4' : 'h3'} class="rt">{pair.route}</svelte:element>
  <!-- The sentence below says the count, so a screen reader skips this one. -->
  <p class="num" aria-hidden="true">
    <strong>{pair.reports}</strong><span>{pair.reports === 1 ? 'persona' : 'personas'}</span>
  </p>
  <div class="route" aria-hidden="true">
    <BankBubble code={bankCode(pair.origin)} />
    <Pipe level={pair.level} />
    <BankBubble code={bankCode(pair.destination)} />
  </div>
  <div class="msg">
    <p>{pair.message}</p>
    {#if note}
      <p class="note">{note}</p>
    {/if}
  </div>
  {#if children}
    <div class="acts">{@render children()}</div>
  {/if}
</article>

<style>
  .pair {
    --onmark: var(--bg);

    display: grid;
    grid-template-areas:
      'chip num'
      'name num'
      'route route'
      'msg msg'
      'acts acts';
    grid-template-columns: 1fr auto;
    gap: 0.375rem 0.75rem;
    align-content: start;
    padding: 1.125rem;
    border: 2px solid var(--mark);
    border-radius: 1.5rem;
    background: var(--bg);
    box-shadow: var(--shadow-2);
    color: var(--fg);
  }

  /* Posibles problemas is dashed and slimmer, so a 3 does not shout like a 23. */
  .pair.lv-posibles_problemas {
    padding: 0.75rem 1rem 0.875rem;
    border-style: dashed;
    box-shadow: var(--shadow-1);
  }

  .pair :global(.chip) {
    grid-area: chip;
  }

  .rt {
    grid-area: name;
    align-self: center;
    padding-top: 0.25rem;
    font-size: 1.25rem;
    font-weight: 700;
    line-height: 1.2;
  }

  .lv-posibles_problemas .rt {
    font-size: 1.125rem;
  }

  .num {
    display: flex;
    flex-direction: column;
    grid-area: num;
    align-items: flex-end;
    line-height: 1;
  }

  .num strong {
    font-size: 3.5rem;
    font-weight: 800;
    letter-spacing: -0.03em;
  }

  .lv-posibles_problemas .num strong {
    font-size: 2.25rem;
  }

  .num span {
    margin-top: 0.125rem;
    font-size: 0.875rem;
    font-weight: 600;
  }

  .route {
    display: flex;
    grid-area: route;
    gap: 0.5rem;
    align-items: center;
    margin-block: 0.5rem 0.25rem;
  }

  .lv-posibles_problemas .route {
    margin-block: 0.25rem 0;
  }

  .msg {
    grid-area: msg;
    font-size: 0.9375rem;
    line-height: 1.4;
  }

  .note {
    margin-top: 0.5rem;
    font-weight: 600;
  }

  .acts {
    display: flex;
    flex-wrap: wrap;
    grid-area: acts;
    gap: 0.5rem;
    margin-top: 0.5rem;
  }

  /* The open pair of the panel: lighter, because the panel around it is already a surface. */
  .open {
    row-gap: 0.25rem;
    box-shadow: var(--shadow-1);
  }

  .open.lv-normal {
    border-width: 1px;
  }

  .open .num strong {
    font-size: 2.5rem;
  }

  .open .num span {
    margin-top: 0;
  }

  .open .route {
    margin-block: 0.25rem 0;
  }

  /* The projector: the sentence grows with the screen. */
  @media (min-width: 62.5rem) {
    .msg {
      font-size: 1.0625rem;
    }

    .lv-muchos_reportes .rt {
      font-size: 1.375rem;
    }
  }
</style>
