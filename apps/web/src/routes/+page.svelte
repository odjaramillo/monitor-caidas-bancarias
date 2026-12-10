<script lang="ts">
  import BankPanel from '#lib/components/BankPanel.svelte';
  import PairList from '#lib/components/PairList.svelte';
  import PairMatrix from '#lib/components/PairMatrix.svelte';
  import { createClock, isStale, updatedAgo } from '#lib/freshness.js';
  import { MESSAGES } from '#lib/status.js';
  import type { PageProps } from './$types';

  let { data }: PageProps = $props();

  // The shell is on screen before the API answers.
  // The subscription to the screen ($screen) asks for the status, again every 30 seconds.
  let screen = $derived(data.screen);
  let view = $derived($screen.state === 'ok' ? $screen.view : undefined);

  // The age of the status changes every second, also between two requests.
  const clock = createClock();
</script>

<svelte:head>
  <title>Monitor de caídas bancarias</title>
</svelte:head>

<header class="bar">
  <h1>Monitor de caídas bancarias</h1>
  {#if view}
    <p>
      <time datetime={new Date(view.updatedAtMs).toISOString()}>
        Actualizado {updatedAgo(view.updatedAtMs, $clock)}
      </time>
    </p>
  {/if}
</header>

{#if view && isStale(view.updatedAtMs, $clock)}
  <div class="stale" role="status">
    <p>
      <strong>{MESSAGES.stale}</strong>
      Son de las {view.updatedAt}. La página vuelve a consultar cada 30 segundos.
    </p>
    <button class="button" type="button" onclick={() => screen.refresh()}>Actualizar ahora</button>
  </div>
{/if}

<main class="page">
  {#if view}
    {#if view.all.length === 0}
      <p class="notice">{MESSAGES.empty}</p>
    {:else}
      <div class="home">
        <section class="now" aria-labelledby="h-now">
          <h2 class="title" id="h-now">Con reportes ahora</h2>
          {#if view.alerts.length > 0}
            <PairList pairs={view.alerts} />
          {:else}
            <p class="calm">{MESSAGES.noAlerts}</p>
          {/if}
          {#if view.normalCount > 0}
            <p class="rest"><i class="fill-normal"></i>{view.normalSummary}</p>
          {/if}
        </section>

        <div class="mine">
          <BankPanel {view} banco={data.banco} />
        </div>

        <div class="all">
          <PairMatrix {view} banco={data.banco} />
        </div>
      </div>
    {/if}
  {:else if $screen.state === 'loading'}
    <p class="notice" role="status">{MESSAGES.loading}</p>
    <p class="hint">La primera carga puede tardar unos segundos.</p>
  {:else}
    {#if $screen.state === 'error'}
      <p class="notice" role="alert">{MESSAGES.error}</p>
    {:else}
      <p class="notice" role="status">{MESSAGES.computing}</p>
    {/if}
    <button class="button retry" type="button" onclick={() => screen.refresh()}>Reintentar</button>
  {/if}
</main>

<div class="dock">
  <a class="button primary" href="/reportar">Reportar un problema</a>
</div>

<style>
  /* Old data must look old (S5): an orange band under the top bar after 3 minutes, with a way to ask again. */
  .stale {
    display: flex;
    flex-wrap: wrap;
    gap: 0.75rem 1.25rem;
    align-items: center;
    justify-content: space-between;
    padding: 0.875rem max(var(--gutter), calc((100% - var(--page)) / 2));
    background: var(--alert);
    color: var(--card);
  }

  .stale p {
    flex: 1 1 18rem;
    line-height: 1.35;
  }

  .stale strong {
    display: block;
    font: 800 1.25rem/1.1 var(--cond);
    text-transform: uppercase;
  }

  .stale .button {
    border-color: var(--card);
    background: var(--alert);
    color: var(--card);
  }

  .stale .button:focus-visible {
    outline-color: var(--card);
  }

  .notice {
    margin-top: 2rem;
    font: 800 1.5rem/1.15 var(--cond);
    text-transform: uppercase;
    text-wrap: balance;
  }

  .hint {
    margin-top: 0.5rem;
    color: var(--mute);
  }

  .retry {
    margin-top: 1.25rem;
  }

  .calm {
    padding: 0.75rem 0.875rem;
    border: var(--rule);
    background: var(--card);
    font: 700 1.125rem/1.2 var(--cond);
    text-transform: uppercase;
  }

  .rest {
    display: flex;
    gap: 0.5rem;
    align-items: center;
    margin-top: 0.625rem;
    color: var(--mute);
    font-size: 0.9375rem;
  }

  .rest i {
    flex: none;
    width: 0.875rem;
    height: 0.875rem;
    border: 1px solid var(--ink);
  }

  /* Desktop and projector: alerts and the bank on the left, the matrix beside them. */
  @media (min-width: 64rem) {
    .home {
      display: grid;
      grid-template-areas:
        'now all'
        'mine all';
      grid-template-rows: auto 1fr;
      grid-template-columns: minmax(0, 1fr) minmax(0, 1.15fr);
      column-gap: 3rem;
      align-items: start;
    }

    .now {
      grid-area: now;
    }

    .mine {
      grid-area: mine;
    }

    .all {
      position: sticky;
      top: 0;
      grid-area: all;
    }
  }
</style>
