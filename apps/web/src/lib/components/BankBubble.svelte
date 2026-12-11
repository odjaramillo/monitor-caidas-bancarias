<script lang="ts">
  let { code }: { code: string } = $props();
</script>

<!-- The round code of a bank. The name is always next to it, so a screen reader skips the code.
     The size comes from --bk, and the line from --bk-line or the level mark. -->
<span class="bk" aria-hidden="true">{code}</span>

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
</style>
