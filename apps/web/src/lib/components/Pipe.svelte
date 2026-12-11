<script lang="ts">
  import type { Level } from '../banks.js';
  import Icon from './Icon.svelte';

  let { level }: { level: Level } = $props();
</script>

<!-- The signature: a payment pipe between two bank bubbles. The level is its form, so it reads
     without colour: whole in Normal, dashed in Posibles problemas, cut in Muchos reportes.
     A small coin runs along it: fast, slow, and it stops before the cut. -->
<span class="pipe pipe-{level}" aria-hidden="true">
  {#if level === 'normal'}
    <i></i>
  {:else if level === 'posibles_problemas'}
    <i></i><i></i><i></i><i></i>
  {:else}
    <i class="l"></i>
    <b class="gap"><Icon name="many" /></b>
    <i class="r"></i>
  {/if}
  <span class="coin"></span>
</span>

<style>
  .pipe {
    --onmark: var(--bg, #fff);

    position: relative;
    display: flex;
    flex: 1;
    gap: 0.375rem;
    align-items: center;
    height: var(--pipe-h, 1rem);
    color: var(--mark, var(--ink));
    container-type: inline-size;
  }

  i {
    flex: 1;
    height: 100%;
    border-radius: 99px;
    background: currentcolor;
  }

  i.l {
    border-radius: 99px 0.1875rem 0.1875rem 99px;
  }

  i.r {
    border-radius: 0.1875rem 99px 99px 0.1875rem;
  }

  /* The cut of Muchos reportes: squared ends facing each other, and the hexagon inside. */
  .gap {
    --ic: 1.75rem;

    display: grid;
    flex: none;
    place-items: center;
    width: 3rem;
    height: 1.75rem;
    margin-inline: 0.125rem;
  }

  .coin {
    position: absolute;
    top: 50%;
    left: 0;
    width: 0.5rem;
    height: 0.5rem;
    margin-top: -0.25rem;
    border-radius: 50%;
    background: #fff;
    box-shadow: 0 0 0 1.5px rgb(0 0 0 / 25%);
    animation: coin 2.4s linear infinite;
  }

  .pipe-posibles_problemas .coin {
    animation-duration: 6s;
  }

  .pipe-muchos_reportes .coin {
    animation: coin-stall 3.6s linear infinite;
  }

  @keyframes coin {
    from {
      transform: translateX(0);
    }

    to {
      transform: translateX(calc(100cqw - 0.5rem));
    }
  }

  @keyframes coin-stall {
    0% {
      opacity: 1;
      transform: translateX(0);
    }

    42% {
      opacity: 1;
      transform: translateX(calc(50cqw - 2.5rem));
    }

    55%,
    100% {
      opacity: 0;
      transform: translateX(calc(50cqw - 2.5rem));
    }
  }

  /* Without motion the coin is gone, and the shape of the pipe stays. */
  @media (prefers-reduced-motion: reduce) {
    .coin {
      display: none;
    }
  }
</style>
