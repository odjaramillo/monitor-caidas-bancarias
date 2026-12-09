<script lang="ts">
  import type { PairView } from '../status.js';

  let { pairs }: { pairs: PairView[] } = $props();
</script>

<!-- One row per pair. The level is text in each row, so the colour is never the only signal. -->
<ul class="pairs">
  {#each pairs as pair (pair.key)}
    <li class="pair">
      <span class="count fill-{pair.level}" aria-hidden="true">{pair.reports}</span>
      <span class="text">
        <span class="route">{pair.route}</span>
        <span class="level">{pair.levelLabel}</span>
        {#if pair.reports > 0}
          <span class="message">{pair.message}</span>
        {/if}
      </span>
    </li>
  {/each}
</ul>

<style>
  .pairs {
    display: grid;
    gap: 0.375rem;
  }

  .pair {
    display: grid;
    grid-template-columns: 3rem minmax(0, 1fr);
    min-height: 2.75rem;
    border: var(--rule);
    background: var(--card);
  }

  .count {
    display: flex;
    align-items: center;
    justify-content: center;
    border-right: var(--rule);
    font: 600 1.125rem/1 var(--mono);
    font-variant-numeric: tabular-nums;
  }

  .text {
    display: flex;
    flex-wrap: wrap;
    gap: 0.125rem 0.625rem;
    align-items: baseline;
    padding: 0.4375rem 0.75rem;
  }

  .route {
    font: 700 1.0625rem/1.15 var(--cond);
    text-transform: uppercase;
  }

  .level {
    font: 700 0.8125rem/1.2 var(--cond);
    letter-spacing: 0.05em;
    text-transform: uppercase;
  }

  .message {
    flex-basis: 100%;
    color: var(--mute);
    font-size: 0.875rem;
    line-height: 1.35;
  }
</style>
