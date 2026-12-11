<script lang="ts">
  import { LEVEL_LABELS, type Level } from '../banks.js';
  import { LEVEL_ICONS } from '../icons.js';
  import Icon from './Icon.svelte';

  let { level }: { level: Level } = $props();
</script>

<!-- The level as a label with its shape: text, shape and fill, never colour alone. -->
<span class="chip lv-{level}"><Icon name={LEVEL_ICONS[level]} />{LEVEL_LABELS[level]}</span>

<style>
  .chip {
    --ic: 1.125rem;
    --onmark: var(--mark);

    display: inline-flex;
    gap: 0.375rem;
    align-items: center;
    align-self: start;
    justify-self: start;
    padding: 0.3125rem 0.75rem 0.3125rem 0.5rem;
    border-radius: 99px;
    background: var(--mark);
    color: #fff;
    font-size: 0.875rem;
    font-weight: 700;
    line-height: 1.2;
  }
</style>
