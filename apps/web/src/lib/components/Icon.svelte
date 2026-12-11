<script lang="ts">
  import { ICONS, type IconName } from '../icons.js';

  let { name }: { name: IconName } = $props();
</script>

<!-- An icon is always next to a text, so a screen reader skips it. The size comes from --ic. -->
<svg class="ic" data-icon={name} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
  {#each ICONS[name] as shape, index (index)}
    <svelte:element this={shape.tag} {...shape.attrs} />
  {/each}
</svg>

<style>
  .ic {
    flex: none;
    width: var(--ic, 1.25rem);
    height: var(--ic, 1.25rem);
    fill: none;
    stroke: currentcolor;
    stroke-width: 2;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
</style>
