<script lang="ts">
  import { BANKS, FAILURE_TYPES, type BankId, type FailureType } from '#lib/banks.js';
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
</script>

<svelte:head>
  <title>Reportar un problema · Monitor de caídas bancarias</title>
</svelte:head>

<header class="bar narrow">
  <p class="name">Monitor de caídas bancarias</p>
  <a class="back" href="/">
    <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16">
      <path d="M10 3 5 8l5 5" fill="none" stroke="currentColor" stroke-width="2.2" />
    </svg>
    Ver el estado
  </a>
</header>

<main id="main" class="page narrow">
  <h1>Reportar un problema</h1>

  <!-- The invisible check of Turnstile draws here. It stays out of the way, and it outlives the form. -->
  <div class="human-check" aria-hidden="true" {@attach check.mount}></div>

  {#if $form.state === 'sent'}
    <div class="sign">
      <p class="sign-head" role="status">{REPORT_MESSAGES.sent}</p>
    </div>
    <div class="after">
      <a class="button primary" href="/">Ver el estado</a>
      <button
        class="button"
        type="button"
        onclick={() => {
          origin = '';
          destination = '';
          type = '';
          form.reset();
        }}>Enviar otro reporte</button
      >
    </div>
  {:else}
    <form
      onsubmit={(event) => {
        event.preventDefault();
        form.submit({ origin, destination, type } as Report);
      }}
    >
      <div class="question">
        <label for="origin"><span class="step">1</span> ¿De qué banco sale el pago?</label>
        <select id="origin" bind:value={origin}>
          <option value="" disabled selected>Elige un banco</option>
          {#each banks as [id, name] (id)}
            <option value={id}>{name}</option>
          {/each}
        </select>
      </div>

      <div class="question">
        <label for="destination"><span class="step">2</span> ¿A qué banco llega el pago?</label>
        <select id="destination" bind:value={destination}>
          <option value="" disabled selected>Elige un banco</option>
          {#each banks as [id, name] (id)}
            <option value={id}>{name}</option>
          {/each}
        </select>
      </div>

      <fieldset class="question">
        <legend><span class="step">3</span> ¿Qué pasó?</legend>
        <div class="choices">
          {#each failures as [id, label] (id)}
            <label class="choice">
              <input type="radio" name="type" value={id} bind:group={type} />
              {label}
            </label>
          {/each}
        </div>
      </fieldset>

      {#if $form.state === 'error'}
        <p class="error" role="alert">{$form.message}</p>
      {:else if $check === 'failed'}
        <p class="error" role="alert">{REPORT_MESSAGES.unverified}</p>
      {/if}

      <!-- The send button stays at the bottom, where the thumb reaches. -->
      <div class="dock">
        <button class="button primary" type="submit" disabled={!sendable}>
          {$form.state === 'sending' ? 'Enviando…' : 'Enviar reporte'}
        </button>
      </div>
    </form>
  {/if}
</main>

<style>
  .back {
    display: inline-flex;
    gap: 0.375rem;
    align-items: center;
    min-height: 2.75rem;
    font: 800 1rem/1 var(--cond);
    letter-spacing: 0.04em;
    text-decoration: none;
    text-transform: uppercase;
  }

  .back:hover {
    text-decoration: underline;
  }

  h1 {
    margin: 1.5rem 0 1.25rem;
    font: 800 2.25rem/1 var(--cond);
    text-transform: uppercase;
  }

  .question {
    min-width: 0;
    margin: 0 0 1rem;
    padding: 1rem;
    border: var(--rule);
    background: var(--card);
  }

  label,
  legend {
    display: flex;
    gap: 0.625rem;
    align-items: center;
    font: 700 1.25rem/1.15 var(--cond);
  }

  legend {
    float: left;
    width: 100%;
    padding: 0;
  }

  .step {
    display: inline-grid;
    flex: none;
    place-items: center;
    width: 1.75rem;
    height: 1.75rem;
    background: var(--ink);
    color: var(--card);
    font: 600 0.9375rem/1 var(--mono);
  }

  /* Big targets for one thumb: at least 48 px high. */
  select {
    width: 100%;
    min-height: 3rem;
    margin-top: 0.75rem;
    padding: 0 2.5rem 0 0.75rem;
    border: var(--rule);
    border-radius: 0;
    background: var(--card)
      url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='14' height='9'%3E%3Cpath d='M1 1l6 6 6-6' fill='none' stroke='%231A1A1A' stroke-width='2.2'/%3E%3C/svg%3E")
      no-repeat right 0.875rem center;
    font: 700 1.25rem/1 var(--cond);
    appearance: none;
    cursor: pointer;
  }

  .choices {
    display: grid;
    clear: both;
    gap: 0.5rem;
    padding-top: 0.75rem;
  }

  .choice {
    position: relative;
    justify-content: center;
    min-height: 3rem;
    padding: 0.5rem 0.75rem;
    border: var(--rule);
    background: var(--ground);
    font: 700 1.125rem/1.15 var(--cond);
    text-align: center;
    text-transform: uppercase;
    cursor: pointer;
  }

  .choice:hover {
    background: var(--card);
  }

  /* The radio is hidden, but stays in the page for the keyboard and screen readers. */
  .choice input {
    position: absolute;
    opacity: 0;
  }

  .choice:has(input:checked) {
    background: var(--ink);
    color: var(--card);
  }

  .choice:has(input:focus-visible) {
    outline: 3px solid var(--ink);
    outline-offset: 3px;
  }

  .error {
    padding: 0.75rem 1rem;
    border: 2px solid var(--ink);
    background: var(--card);
    font-weight: 700;
  }

  .dock .button:disabled {
    border-color: #b9b2a5;
    background: #e4ded2;
    color: var(--mute);
    cursor: not-allowed;
  }

  .after {
    display: grid;
    gap: 0.75rem;
    margin-top: 2rem;
  }

  @media (min-width: 30rem) {
    .choices {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }
</style>
