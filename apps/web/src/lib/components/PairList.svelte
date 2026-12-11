<script lang="ts">
  import type { PairView } from '../status.js';
  import PairCard from './PairCard.svelte';

  let { pairs }: { pairs: PairView[] } = $props();
</script>

<!-- One card per pair. The level is text and shape in each card, so colour is never the only signal. -->
<ul class="pairs">
  {#each pairs as pair (pair.key)}
    <li><PairCard {pair} /></li>
  {/each}
</ul>

<style>
  .pairs {
    display: grid;
    gap: 0.875rem;
  }
</style>
