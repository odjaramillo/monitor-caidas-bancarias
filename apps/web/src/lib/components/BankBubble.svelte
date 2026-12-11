<script lang="ts">
  // empty: no bank chosen yet, as in the preview of the report form.
  let { code, empty = false }: { code: string; empty?: boolean } = $props();
</script>

<!-- The round code of a bank. The name is always next to it, so a screen reader skips the code.
     The size comes from --bk, and the line from --bk-line or the level mark. -->
<span class="bk" class:empty aria-hidden="true">{code}</span>

<style>
  .bk {
    display: inline-grid;
    flex: none;
    place-items: center;
    width: var(--bk, 3rem);
    height: var(--bk, 3rem);
    border: 2px solid var(--bk-line, var(--mark, var(--ink)));
    border-radius: 50%;
    background: var(--card);
    color: var(--ink);
    font-size: calc(var(--bk, 3rem) * 0.27);
    font-weight: 800;
    letter-spacing: 0.02em;
  }

  .empty {
    border-color: var(--dash);
    border-style: dashed;
    background: transparent;
    color: var(--ink-2);
  }
</style>
