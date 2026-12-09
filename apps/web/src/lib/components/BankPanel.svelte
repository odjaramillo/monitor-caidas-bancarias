<script lang="ts">
  import { buildBankView } from '../bank-view.js';
  import { BANKS, type BankId } from '../banks.js';
  import type { StatusView } from '../status.js';
  import PairList from './PairList.svelte';

  let { view, banco }: { view: StatusView; banco: BankId | undefined } = $props();

  const banks = Object.entries(BANKS);

  let bank = $derived(banco && buildBankView(view.all, banco));
</script>

<!-- "Tu banco": one bank, its payments in (entrada) and out (salida). The choice lives in
     ?banco=, so a shared link or a reload shows the same bank. -->
<section class="bank" id="tu-banco" aria-labelledby="h-bank">
  <h2 class="title" id="h-bank">Tu banco</h2>
  <!-- A GET form: SvelteKit turns it into ?banco=<id> without a reload, and keeps the focus on
       the list. The history keeps one entry, so the back button leaves the page. -->
  <form
    method="GET"
    data-sveltekit-replacestate
    data-sveltekit-noscroll
    data-sveltekit-keepfocus
    onchange={(event) => event.currentTarget.requestSubmit()}
  >
    <label class="pick" for="banco">Banco</label>
    <select id="banco" name="banco" value={banco ?? ''}>
      <option value="" disabled>Elige un banco</option>
      {#each banks as [id, name] (id)}
        <option value={id}>{name}</option>
      {/each}
    </select>
  </form>

  {#if bank}
    <div class="sign" aria-live="polite">
      <p class="sign-head">{bank.name}</p>
      <p class="window">Pagos de los últimos {view.windowMinutes} minutos</p>
      <dl class="directions">
        {#each [bank.entrada, bank.salida] as group (group.direction)}
          <div class="direction">
            <dt>{group.title}</dt>
            <dd>
              <strong class="mark mark-{group.level}">{group.levelLabel}</strong>
              <span>{group.summary}</span>
            </dd>
          </div>
        {/each}
      </dl>
    </div>

    <div class="groups">
      {#each [bank.entrada, bank.salida] as group (group.direction)}
        <section aria-labelledby="h-{group.direction}">
          <h3 id="h-{group.direction}">{group.title} <span>{group.caption}</span></h3>
          <PairList pairs={group.pairs} />
        </section>
      {/each}
    </div>
  {:else}
    <div class="sign">
      <p class="sign-head">Elige tu banco</p>
      <p class="window">Verás los pagos que llegan a tu banco y los que salen de él.</p>
    </div>
  {/if}
</section>

<style>
  .bank {
    container-type: inline-size;
  }

  .pick {
    display: block;
    margin-bottom: 0.25rem;
    color: var(--mute);
    font: 700 0.8125rem/1 var(--cond);
    letter-spacing: 0.06em;
    text-transform: uppercase;
  }

  select {
    width: 100%;
    height: 3rem;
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

  .window {
    margin-top: 0.5rem;
    color: var(--mute);
    font-size: 0.9375rem;
  }

  .directions {
    display: grid;
    gap: 0.75rem;
    margin-top: 1rem;
    padding-top: 0.875rem;
    border-top: var(--rule);
  }

  .direction {
    display: grid;
    grid-template-columns: 4.75rem minmax(0, 1fr);
    gap: 0.75rem;
    align-items: baseline;
  }

  dt {
    font: 800 1.125rem/1 var(--cond);
    letter-spacing: 0.04em;
    text-transform: uppercase;
  }

  dd {
    display: grid;
    gap: 0.25rem;
    line-height: 1.35;
  }

  /* The level of the worst pair, in words, underlined in the colour of that level. */
  .mark {
    justify-self: start;
    font: 800 1.5rem/1.1 var(--cond);
    text-decoration: underline 0.25rem;
    text-transform: uppercase;
    text-underline-offset: 0.3rem;
  }

  .mark-muchos_reportes {
    color: var(--red);
    text-decoration-color: var(--red);
  }

  .mark-posibles_problemas {
    text-decoration-color: var(--amber);
  }

  .mark-normal {
    color: var(--green);
    text-decoration-color: var(--green);
  }

  .groups {
    display: grid;
    gap: 1.25rem;
    margin-top: 1.75rem;
  }

  h3 {
    display: flex;
    flex-wrap: wrap;
    gap: 0 0.5rem;
    align-items: baseline;
    margin-bottom: 0.5rem;
    font: 800 1.125rem/1.1 var(--cond);
    letter-spacing: 0.04em;
    text-transform: uppercase;
  }

  h3 span {
    color: var(--mute);
    font: 500 0.9375rem/1.2 var(--body);
    letter-spacing: 0;
    text-transform: none;
  }

  @container (min-width: 40rem) {
    .groups {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }
</style>
