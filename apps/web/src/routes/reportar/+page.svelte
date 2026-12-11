<script lang="ts">
  import { page } from '$app/state';
  import { tick } from 'svelte';
  import BankBubble from '#lib/components/BankBubble.svelte';
  import Icon from '#lib/components/Icon.svelte';
  import Pipe from '#lib/components/Pipe.svelte';
  import { BANKS, FAILURE_TYPES, type BankId, type FailureType } from '#lib/banks.js';
  import { FAILURE_ICONS } from '#lib/icons.js';
  import { prefillOf } from '#lib/pair-link.js';
  import { missingAnswer, pairReady, previewEnd, reportSummary } from '#lib/report-hint.js';
  import { canSend, REPORT_MESSAGES, type Report } from '#lib/report.js';
  import { formGate } from '#lib/turnstile.js';
  import type { PageProps } from './$types';

  let { data }: PageProps = $props();

  let form = $derived(data.form);
  let check = $derived(data.check);

  const banks = Object.entries(BANKS);
  const failures = Object.entries(FAILURE_TYPES);

  // The three answers. Empty until the person picks one.
  // The banks start undefined: then each list reads its answer from the page when the JavaScript
  // arrives, and keeps a bank picked before that. With '' Svelte selects the placeholder again.
  // The radios keep their answer without this.
  let origin = $state<BankId | ''>();
  let destination = $state<BankId | ''>();
  let type = $state<FailureType | ''>('');

  let sendable = $derived(canSend(origin, destination, type, formGate($form.state, $check)));
  let from = $derived(previewEnd(origin, 'Origen'));
  let to = $derived(previewEnd(destination, 'Destino'));

  let choices = $state<HTMLElement>();
  let thanks = $state<HTMLElement>();

  // The status screen sends the person here with the two banks of a pair chosen (?de=&a=). Then
  // only the problem is left, so the focus goes to the first answer of that question.
  $effect(() => {
    const pair = prefillOf(page.url.searchParams);
    if (pair.origin) origin = pair.origin;
    if (pair.destination) destination = pair.destination;
    if (pair.origin && pair.destination) {
      tick().then(() => choices?.querySelector('input')?.focus());
    }
  });

  // The form is gone after a report: the focus goes to the thanks, so the person does not lose it.
  $effect(() => {
    if ($form.state === 'sent') thanks?.focus();
  });
</script>

<svelte:head>
  <title>Reportar un problema · Monitor de caídas bancarias</title>
</svelte:head>

<header class="top">
  <div class="wrap">
    <a class="back" href="/"><Icon name="back" />Ver el estado</a>
  </div>
</header>

<main id="main" class="wrap rep">
  <div class="intro">
    <h1>Reportar un problema</h1>
    {#if $form.state !== 'sent'}
      <!-- The pair as the person builds it: two bubbles and a pipe that fills in when both banks are
           chosen. The questions below are the controls, so a screen reader skips the drawing. -->
      <div class="preview">
        <div class="ends" aria-hidden="true">
          <div class="end">
            <BankBubble code={from.code} empty={from.empty} />
            <span class="name">{from.name}</span>
          </div>
          <span class="line" class:idle={!pairReady(origin, destination)}
            ><Pipe level="normal" /></span
          >
          <div class="end">
            <BankBubble code={to.code} empty={to.empty} />
            <span class="name">{to.name}</span>
          </div>
        </div>
        <button
          class="swap"
          type="button"
          aria-label="Invertir origen y destino"
          onclick={() => ([origin, destination] = [destination, origin])}
        >
          <Icon name="swap" />
        </button>
      </div>
    {/if}
  </div>

  <!-- The invisible check of Turnstile draws here. It stays out of the way, and it outlives the form. -->
  <div class="human-check" aria-hidden="true" {@attach check.mount}></div>

  {#if $form.state === 'sent'}
    <section class="sent">
      <span class="big-check"><Icon name="check" /></span>
      <p class="thanks" role="status" tabindex="-1" bind:this={thanks}>
        {REPORT_MESSAGES.sent}
      </p>
      <p class="pair">{reportSummary(origin, destination, type)}</p>
      <div class="after">
        <a class="btn" href="/">Ver el estado</a>
        <button
          class="btn-soft"
          type="button"
          onclick={() => {
            origin = '';
            destination = '';
            type = '';
            form.reset();
          }}>Enviar otro reporte</button
        >
      </div>
    </section>
  {:else}
    <form
      onsubmit={(event) => {
        event.preventDefault();
        form.submit({ origin, destination, type } as Report);
      }}
    >
      <div class="qs">
        <div class="q" class:done={Boolean(origin)}>
          <label for="origin"
            ><span class="step"><b>1</b><Icon name="check" /></span>¿De qué banco sale el pago?</label
          >
          <div class="sel">
            <select id="origin" bind:value={origin} class:ph={!origin}>
              <option value="" disabled selected>Elige un banco</option>
              {#each banks as [id, name] (id)}
                <option value={id}>{name}</option>
              {/each}
            </select>
            <Icon name="chev" />
          </div>
        </div>

        <div class="q" class:done={Boolean(destination)}>
          <label for="destination"
            ><span class="step"><b>2</b><Icon name="check" /></span>¿A qué banco llega el pago?</label
          >
          <div class="sel">
            <select id="destination" bind:value={destination} class:ph={!destination}>
              <option value="" disabled selected>Elige un banco</option>
              {#each banks as [id, name] (id)}
                <option value={id}>{name}</option>
              {/each}
            </select>
            <Icon name="chev" />
          </div>
        </div>

        <fieldset class="q" class:done={type !== ''}>
          <legend><span class="step"><b>3</b><Icon name="check" /></span>¿Qué pasó?</legend>
          <div class="kinds" bind:this={choices}>
            {#each failures as [id, label] (id)}
              <label class="kind">
                <input type="radio" name="type" value={id} bind:group={type} />
                <span class="tile">
                  <Icon name={FAILURE_ICONS[id as FailureType]} />{label}
                  <span class="tick"><Icon name="check" /></span>
                </span>
              </label>
            {/each}
          </div>
        </fieldset>
      </div>

      <!-- The send button stays at the bottom, where the thumb reaches. -->
      <div class="dock">
        {#if $form.state === 'error'}
          <p class="alert" role="alert"><Icon name="stale" />{$form.message}</p>
        {:else if $check === 'failed'}
          <p class="alert" role="alert"><Icon name="stale" />{REPORT_MESSAGES.unverified}</p>
        {/if}
        <p class="why" aria-live="polite">{missingAnswer(origin, destination, type)}</p>
        <p class="help">
          No necesitas cuenta. Se admite un reporte por dispositivo, par y 15 minutos.
        </p>
        <button
          class="btn"
          type="submit"
          disabled={!sendable}
          aria-busy={$form.state === 'sending' ? 'true' : undefined}
        >
          {#if $form.state === 'sending'}<span class="spin" aria-hidden="true"></span>{/if}
          {$form.state === 'sending' ? 'Enviando…' : 'Enviar reporte'}
        </button>
      </div>
    </form>
  {/if}
</main>

<style>
  .top {
    padding-block: 1rem 0.25rem;
  }

  .back {
    display: inline-flex;
    gap: 0.5rem;
    align-items: center;
    min-height: 2.75rem;
    padding: 0.5rem 1rem 0.5rem 0.75rem;
    border-radius: 99px;
    background: var(--card);
    box-shadow: var(--shadow-1);
    font-weight: 700;
    text-decoration: none;
  }

  .back:hover {
    background: var(--brand-soft);
  }

  .rep {
    display: flex;
    flex-direction: column;
    min-height: calc(100dvh - 4.25rem);
    padding-top: 0.75rem;
  }

  h1 {
    font-size: 1.875rem;
    font-weight: 800;
    letter-spacing: -0.025em;
    line-height: 1.05;
  }

  /* The pair as the person builds it. */
  .preview {
    display: flex;
    gap: 0.375rem;
    align-items: flex-start;
    padding: 0.75rem 0.625rem;
    margin-top: 1.125rem;
    border-radius: 1.5rem;
    background: var(--card);
    box-shadow: var(--shadow-1);
  }

  .ends {
    display: flex;
    flex: 1;
    gap: 0.375rem;
    align-items: flex-start;
    min-width: 0;
  }

  .end {
    --bk: 3.25rem;

    display: flex;
    flex-direction: column;
    gap: 0.375rem;
    align-items: center;
    width: 4.5rem;
    flex: none;
  }

  .name {
    min-height: 1.75rem;
    font-size: 0.75rem;
    font-weight: 700;
    line-height: 1.15;
    text-align: center;
  }

  .line {
    --mark: var(--ink);

    display: flex;
    flex: 1;
    margin-top: 1.125rem;
  }

  .line.idle {
    --mark: var(--dash);
  }

  .line.idle :global(.coin) {
    display: none;
  }

  .swap {
    display: grid;
    flex: none;
    place-items: center;
    width: 2.75rem;
    height: 2.75rem;
    margin-top: 0.25rem;
    border: 2px solid var(--edge);
    border-radius: 50%;
    background: var(--card);
  }

  .swap:hover {
    border-color: var(--brand);
  }

  form {
    display: flex;
    flex: 1;
    flex-direction: column;
  }

  .qs {
    display: grid;
    gap: 1.5rem;
    padding-block: 1.25rem 1.5rem;
  }

  fieldset {
    min-width: 0;
    padding: 0;
    margin: 0;
    border: 0;
  }

  label:not(.kind),
  legend {
    display: flex;
    gap: 0.75rem;
    align-items: center;
    width: 100%;
    padding: 0;
    margin-bottom: 0.625rem;
    font-size: 1.1875rem;
    font-weight: 800;
    line-height: 1.2;
  }

  /* The number of a question turns into a check when it is answered: a shape, not only a colour. */
  .step {
    display: grid;
    flex: none;
    place-items: center;
    width: 2rem;
    height: 2rem;
    border-radius: 50%;
    background: var(--sunk);
    font-size: 0.9375rem;
    font-weight: 800;
  }

  .step :global(.ic) {
    --ic: 1.125rem;

    display: none;
    stroke-width: 3;
  }

  .done .step {
    background: var(--brand);
    color: #fff;
  }

  .done .step b {
    display: none;
  }

  .done .step :global(.ic) {
    display: block;
  }

  .sel {
    position: relative;
  }

  .sel select {
    width: 100%;
    min-height: 3.75rem;
    padding: 0.5rem 3.25rem 0.5rem 1.125rem;
    border: 2px solid var(--edge);
    border-radius: 1.25rem;
    appearance: none;
    background: var(--card);
    box-shadow: var(--shadow-1);
    font-size: 1.125rem;
    font-weight: 700;
    cursor: pointer;
  }

  .sel select.ph {
    color: var(--ink-2);
    font-weight: 500;
  }

  .sel :global(.ic) {
    position: absolute;
    top: 50%;
    right: 1.125rem;
    margin-top: -0.625rem;
    pointer-events: none;
  }

  .kinds {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 0.625rem;
  }

  .kind {
    position: relative;
    display: block;
    margin: 0;
  }

  .kind input {
    position: absolute;
    inset: 0;
    margin: 0;
    cursor: pointer;
    opacity: 0;
  }

  .tile {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    justify-content: space-between;
    min-height: 6.25rem;
    padding: 0.875rem;
    border: 2px solid var(--edge);
    border-radius: 1.5rem;
    background: var(--card);
    box-shadow: var(--shadow-1);
    font-size: 1rem;
    font-weight: 700;
    line-height: 1.2;
    transition:
      background 0.2s,
      border-color 0.2s;
  }

  .tile > :global(.ic) {
    --ic: 1.75rem;

    color: var(--brand);
  }

  .tick {
    position: absolute;
    top: 0.625rem;
    right: 0.625rem;
    display: none;
    place-items: center;
    width: 1.5rem;
    height: 1.5rem;
    border-radius: 50%;
    background: var(--brand);
    color: #fff;
  }

  .tick :global(.ic) {
    --ic: 1rem;

    stroke-width: 3;
  }

  .kind input:checked + .tile {
    border-color: var(--brand);
    background: var(--brand-soft);
  }

  .kind input:checked + .tile .tick {
    display: grid;
  }

  .kind input:focus-visible + .tile {
    outline: 3px solid var(--ink);
    outline-offset: 3px;
  }

  .kind:hover .tile {
    border-color: var(--brand);
  }

  /* The send button and what it waits for. On a phone it sticks to the bottom, where the thumb
     reaches. */
  .dock {
    position: sticky;
    bottom: 0;
    display: grid;
    gap: 0.625rem;
    padding: 1rem 1rem max(1rem, env(safe-area-inset-bottom));
    margin-block-start: auto;
    margin-inline: -1rem;
    border-radius: 1.75rem 1.75rem 0 0;
    background: var(--card);
    box-shadow: 0 -10px 30px -10px rgb(74 52 20 / 18%);
  }

  .dock .btn {
    width: 100%;
  }

  .why {
    min-height: 1.25rem;
    font-size: 0.9375rem;
    font-weight: 700;
    text-align: center;
  }

  .help {
    color: var(--ink-2);
    font-size: 0.875rem;
    text-align: center;
  }

  .alert {
    display: flex;
    gap: 0.75rem;
    align-items: flex-start;
    padding: 0.875rem 1rem;
    border-radius: 1.25rem;
    background: var(--ink);
    color: #fff;
    font-weight: 600;
  }

  .alert :global(.ic) {
    margin-top: 0.125rem;
  }

  .spin {
    width: 1.25rem;
    height: 1.25rem;
    border: 3px solid rgb(27 39 36 / 25%);
    border-top-color: var(--ink);
    border-radius: 50%;
    animation: spin 0.8s linear infinite;
  }

  @keyframes spin {
    to {
      transform: rotate(360deg);
    }
  }

  /* After the report: a big check, the thanks and the pair that was reported. */
  .sent {
    display: grid;
    gap: 1rem;
    justify-items: start;
    padding-block: 1.5rem 2rem;
  }

  .big-check {
    --ic: 2.5rem;

    display: grid;
    place-items: center;
    width: 5rem;
    height: 5rem;
    border-radius: 50%;
    background: var(--brand);
    box-shadow: 0 14px 28px -10px rgb(13 107 99 / 60%);
    color: #fff;
  }

  .big-check :global(.ic) {
    stroke-width: 3;
  }

  .thanks {
    font-size: 1.75rem;
    font-weight: 700;
    letter-spacing: -0.01em;
    line-height: 1.2;
  }

  .pair {
    color: var(--ink-2);
    font-weight: 700;
  }

  .pair:empty {
    display: none;
  }

  .after {
    display: grid;
    gap: 0.75rem;
    width: 100%;
    max-width: 28rem;
  }

  .after .btn-soft {
    min-height: 3.5rem;
  }

  @media (min-width: 62.5rem) {
    .rep {
      display: grid;
      grid-template-columns: minmax(0, 1fr) minmax(0, 34rem);
      column-gap: 4rem;
      align-content: start;
      padding-top: 2rem;
    }

    h1 {
      font-size: 3rem;
    }

    .intro {
      grid-column: 1;
      padding-top: 1rem;
    }

    .preview {
      max-width: 34rem;
      padding: 1.5rem;
      gap: 0.5rem;
    }

    .end {
      --bk: 5rem;

      width: 8rem;
    }

    .name {
      font-size: 1.0625rem;
    }

    .line {
      margin-top: 2rem;
    }

    .swap {
      margin-top: 1.125rem;
    }

    form,
    .sent {
      grid-column: 2;
      grid-row: 1 / 3;
    }

    form {
      flex: none;
    }

    .qs {
      padding-top: 0;
    }

    .dock {
      position: static;
      padding: 0;
      margin-inline: 0;
      background: none;
      box-shadow: none;
    }
  }
</style>
