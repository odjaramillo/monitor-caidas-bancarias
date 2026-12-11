<script lang="ts">
  import { goto } from '$app/navigation';
  import { page } from '$app/state';
  import BankBubble from '#lib/components/BankBubble.svelte';
  import BankPanel from '#lib/components/BankPanel.svelte';
  import Icon from '#lib/components/Icon.svelte';
  import Logo from '#lib/components/Logo.svelte';
  import PairList from '#lib/components/PairList.svelte';
  import PairMatrix from '#lib/components/PairMatrix.svelte';
  import Pipe from '#lib/components/Pipe.svelte';
  import { buildBankView, openPair, type Direction } from '#lib/bank-view.js';
  import { createClock, isStale, updatedAgo } from '#lib/freshness.js';
  import { readMyBank } from '#lib/my-bank.js';
  import { MESSAGES } from '#lib/status.js';
  import type { PageProps } from './$types';

  let { data }: PageProps = $props();

  // The shell is on screen before the API answers.
  // The subscription to the screen ($screen) asks for the status, again every 30 seconds.
  let screen = $derived(data.screen);
  let view = $derived($screen.state === 'ok' ? $screen.view : undefined);

  // The age of the status changes every second, also between two requests.
  const clock = createClock();
  let stale = $derived(view !== undefined && isStale(view.updatedAtMs, $clock));

  // What the person chose in "Tu banco". The matrix rings the open pair, so the page holds it.
  let direction = $state<Direction>('entrada');
  let picked = $state<string>();
  let bank = $derived(view && data.banco ? buildBankView(view.all, data.banco) : undefined);
  let open = $derived(bank ? openPair(bank[direction], picked) : undefined);

  // A link without ?banco= opens on the bank that this device remembers. A link with a bank always
  // wins, so a shared link shows the same bank on every phone.
  $effect(() => {
    if (page.url.searchParams.has('banco')) return;
    const mine = readMyBank();
    if (mine) goto(`?banco=${mine}`, { replace: true, reset: false });
  });
</script>

<svelte:head>
  <title>Monitor de caídas bancarias</title>
</svelte:head>

<header class="top">
  <div class="wrap">
    <div class="brand">
      <Logo />
      <h1>Monitor de caídas bancarias</h1>
    </div>
    {#if view}
      <p class="fresh" class:old={stale}>
        <Icon name={stale ? 'stale' : 'refresh'} />
        <span class="when">
          <time datetime={new Date(view.updatedAtMs).toISOString()}>
            Actualizado {updatedAgo(view.updatedAtMs, $clock)}
          </time>
          <span>
            {stale
              ? `Datos de las ${view.updatedAt}`
              : `Datos de los últimos ${view.windowMinutes} minutos`}
          </span>
        </span>
      </p>
    {/if}
  </div>
</header>

{#if view && stale}
  <div class="wrap">
    <!-- Old data must look old (S5): an orange note under the header, with a way to ask again. -->
    <div class="stale-note" role="status">
      <h2><Icon name="stale" />{MESSAGES.stale}</h2>
      <p>Son de las {view.updatedAt}. La página vuelve a consultar cada 30 segundos.</p>
      <button class="btn-soft" type="button" onclick={() => screen.refresh()}>
        <Icon name="refresh" />Actualizar ahora
      </button>
    </div>
  </div>
{/if}

<main id="main" class="wrap" class:is-stale={stale}>
  {#if view}
    {#if view.all.length === 0}
      <p class="lead">{MESSAGES.empty}</p>
    {:else}
      <div class="grid">
        <div class="s-bank">
          <BankPanel
            {view}
            {bank}
            bind:direction
            bind:picked
            ago={updatedAgo(view.updatedAtMs, $clock)}
            {stale}
          />
        </div>

        <section class="s-flags" aria-labelledby="h-now">
          <h2 id="h-now">Con reportes ahora</h2>
          {#if view.alerts.length > 0}
            <PairList pairs={view.alerts} />
          {:else}
            <p class="calm"><Icon name="ok" />{MESSAGES.noAlerts}</p>
          {/if}
          {#if view.normalCount > 0}
            <p class="quiet"><Icon name="ok" />{view.normalSummary}</p>
          {/if}
        </section>

        <div class="s-matrix">
          <PairMatrix {view} banco={data.banco} {open} />
        </div>
      </div>
    {/if}
  {:else if $screen.state === 'loading'}
    <div class="loading">
      <p class="lead" role="status">{MESSAGES.loading}</p>
      <p class="hint">La primera carga puede tardar unos segundos.</p>
      <!-- Two bubbles with a question mark and a pipe: the payment that the screen is looking for. -->
      <div class="wait" aria-hidden="true">
        <BankBubble code="?" />
        <Pipe level="normal" />
        <BankBubble code="?" />
      </div>
      <div class="skel" aria-hidden="true"><i></i><i></i><i></i></div>
    </div>
  {:else}
    <div class="card">
      {#if $screen.state === 'error'}
        <span class="puck"><Icon name="cloud" /></span>
        <p class="lead" role="alert">{MESSAGES.error}</p>
      {:else}
        <span class="puck"><Icon name="hour" /></span>
        <p class="lead" role="status">{MESSAGES.computing}</p>
      {/if}
      <button class="btn" type="button" onclick={() => screen.refresh()}>
        <Icon name="refresh" />Reintentar
      </button>
    </div>
  {/if}
</main>

<div class="dock" class:old={stale}>
  <a class="fab" href="/reportar">
    Reportar un problema
    <span class="puck"><Icon name="report" /></span>
  </a>
</div>

<style>
  .top {
    padding-block: 1.25rem 0.75rem;
  }

  .top .wrap {
    display: flex;
    flex-direction: column;
    gap: 0.875rem;
  }

  .brand {
    display: flex;
    gap: 0.75rem;
    align-items: center;
  }

  h1 {
    font-size: 1.5rem;
    font-weight: 800;
    letter-spacing: -0.015em;
    line-height: 1.1;
    text-wrap: balance;
  }

  /* How fresh the data is. An old status turns it into a dashed outline, so it looks old. */
  .fresh {
    --ic: 1.75rem;

    display: inline-flex;
    gap: 0.625rem;
    align-items: center;
    align-self: flex-start;
    padding: 0.5rem 1rem 0.5rem 0.625rem;
    border: 2px solid transparent;
    border-radius: 99px;
    background: var(--card);
    box-shadow: var(--shadow-1);
    color: var(--brand);
  }

  .fresh.old {
    border-color: #8c8068;
    border-style: dashed;
    background: transparent;
    box-shadow: none;
    color: var(--ink);
  }

  .when {
    display: flex;
    flex-direction: column;
    color: var(--ink);
    line-height: 1.2;
  }

  .when time {
    font-size: 0.9375rem;
    font-weight: 700;
  }

  .when span {
    color: var(--ink-2);
    font-size: 0.8125rem;
  }

  /* An old status after 3 minutes: an orange note with the way to ask again. */
  .stale-note {
    display: grid;
    gap: 0.625rem;
    padding: 1.125rem;
    margin-bottom: 1.25rem;
    border-radius: 1.5rem;
    background: var(--stale);
    color: var(--ink);
  }

  .stale-note h2 {
    display: flex;
    gap: 0.625rem;
    align-items: flex-start;
    font-size: 1.375rem;
    font-weight: 800;
    line-height: 1.2;
  }

  .stale-note h2 :global(.ic) {
    --ic: 1.5rem;

    margin-top: 0.1875rem;
  }

  .stale-note p {
    color: var(--ink);
    font-size: 0.9375rem;
  }

  .stale-note .btn-soft {
    justify-self: start;
    min-height: 3rem;
    border-color: var(--ink);
  }

  /* The main content. On a phone it is one column: "Tu banco" first, because it is the answer. */
  .grid {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 2rem;
    padding-block: 1rem 8rem;
  }

  h2 {
    margin-bottom: 0.875rem;
    font-size: 1.375rem;
    font-weight: 700;
    letter-spacing: -0.01em;
    line-height: 1.2;
  }

  .calm,
  .quiet {
    --ic: 1.5rem;

    display: flex;
    gap: 0.75rem;
    align-items: center;
    padding: 0.875rem 1.125rem;
    border: 1px solid rgb(13 107 99 / 25%);
    border-radius: 1.25rem;
    background: var(--n-bg);
    color: var(--n-fg);
    font-size: 0.9375rem;
    font-weight: 600;
  }

  .calm {
    font-size: 1.125rem;
    font-weight: 700;
  }

  .quiet {
    margin-top: 1rem;
  }

  .calm :global(.ic),
  .quiet :global(.ic) {
    color: var(--n-mark);
  }

  /* An old status looks old: grey, hatched and dashed, and the pipes stop moving. */
  .is-stale .grid > * {
    filter: grayscale(0.9);
  }

  .is-stale :global(.pair),
  .is-stale :global(.panel),
  .is-stale :global(.card) {
    background-image: repeating-linear-gradient(
      135deg,
      rgb(60 50 30 / 10%) 0 2px,
      transparent 2px 9px
    );
  }

  .is-stale :global(.pair) {
    border-color: #8c8068;
    box-shadow: none;
  }

  .is-stale :global(.coin) {
    display: none;
  }

  /* The states without a status: a message, a hint, and a way to try again. */
  .lead {
    margin-top: 1.5rem;
    font-size: 1.5rem;
    font-weight: 800;
    letter-spacing: -0.01em;
    line-height: 1.2;
    text-wrap: balance;
  }

  .hint {
    margin-top: 0.5rem;
    color: var(--ink-2);
  }

  .wait {
    --bk: 3rem;
    --mark: var(--brand);
    --bk-line: var(--dash);

    display: flex;
    gap: 0.5rem;
    align-items: center;
    padding: 1rem;
    margin-top: 1.25rem;
    border-radius: 1.5rem;
    background: var(--card);
    box-shadow: var(--shadow-1);
  }

  .wait :global(.bk) {
    color: var(--ink-2);
  }

  .skel {
    display: grid;
    gap: 0.75rem;
    margin-top: 1rem;
  }

  .skel i {
    height: 5.5rem;
    border-radius: 1.5rem;
    background: linear-gradient(100deg, var(--sunk) 30%, #f8f0e3 50%, var(--sunk) 70%);
    background-size: 220% 100%;
    animation: shimmer 1.8s linear infinite;
  }

  .skel i:nth-child(2) {
    opacity: 0.7;
  }

  .skel i:nth-child(3) {
    opacity: 0.45;
  }

  @keyframes shimmer {
    from {
      background-position: 100% 0;
    }

    to {
      background-position: -100% 0;
    }
  }

  .card {
    display: grid;
    gap: 0.75rem;
    justify-items: start;
    padding: 1.25rem;
    margin-top: 1.5rem;
    border-radius: 1.5rem;
    background: var(--card);
    box-shadow: var(--shadow-1);
  }

  .card .lead {
    margin-top: 0;
    font-size: 1.375rem;
  }

  .card .btn {
    width: 100%;
  }

  .puck {
    display: grid;
    place-items: center;
    width: 3.5rem;
    height: 3.5rem;
    border-radius: 50%;
    background: var(--ink);
    color: #fff;
    --ic: 1.75rem;
  }

  /* The fixed action at the bottom, where the thumb reaches. */
  .dock {
    position: fixed;
    inset: auto 0 0;
    z-index: 20;
    display: flex;
    justify-content: center;
    padding: 2.5rem 1rem max(1rem, env(safe-area-inset-bottom));
    background: linear-gradient(to top, var(--ground) 45%, rgb(251 244 233 / 0%));
    pointer-events: none;
  }

  .fab {
    display: flex;
    gap: 0.75rem;
    align-items: center;
    width: 100%;
    max-width: 26rem;
    min-height: 3.75rem;
    padding: 0.5rem 0.5rem 0.5rem 1.5rem;
    border-radius: 99px;
    background: var(--brand);
    box-shadow:
      0 14px 28px -8px rgb(13 107 99 / 65%),
      0 3px 6px rgb(13 107 99 / 35%);
    color: #fff;
    font-size: 1.1875rem;
    font-weight: 800;
    pointer-events: auto;
    text-decoration: none;
    transition:
      transform 0.2s var(--ease),
      background 0.2s;
  }

  .fab:hover {
    background: var(--brand-d);
  }

  .fab:active {
    transform: scale(0.97);
  }

  .fab .puck {
    width: 2.75rem;
    height: 2.75rem;
    margin-left: auto;
    background: #fff;
    color: var(--brand);
    --ic: 1.5rem;
  }

  /* An old status: the main action loses its colour, so it does not look like a live status. */
  .dock.old .fab {
    background: var(--ink);
    box-shadow: none;
  }

  /* Desktop and projector: "Tu banco" and the pairs with reports side by side, the matrix under
     them, and the main action at the right. */
  @media (min-width: 62.5rem) {
    .top .wrap {
      flex-direction: row;
      align-items: center;
      justify-content: space-between;
    }

    h1 {
      font-size: 2rem;
    }

    .top :global(.logo) {
      --logo: 3.25rem;
    }

    .grid {
      grid-template-areas:
        'bank flags'
        'matrix matrix';
      grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
      column-gap: 2.5rem;
      align-items: start;
    }

    .s-bank {
      grid-area: bank;
    }

    .s-flags {
      grid-area: flags;
    }

    .s-matrix {
      grid-area: matrix;
    }

    .stale-note {
      grid-column: 1 / -1;
    }

    .dock {
      justify-content: flex-end;
      padding-inline: max(1.5rem, calc((100vw - var(--page)) / 2 + 1rem));
    }

    .fab {
      width: auto;
      min-width: 21rem;
    }
  }
</style>
