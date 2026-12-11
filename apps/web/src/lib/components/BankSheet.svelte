<script lang="ts">
  import { bankCode, BANKS, type BankId } from '../banks.js';
  import { saveMyBank } from '../my-bank.js';
  import type { Sheet } from '../sheet.js';
  import BankBubble from './BankBubble.svelte';
  import Icon from './Icon.svelte';

  // sheet: opens and closes it. current: the bank of the panel, if the link names one.
  let { sheet, current }: { sheet: Sheet; current: BankId | undefined } = $props();

  const banks = Object.entries(BANKS);

  let dialog = $state<HTMLDialogElement>();

  // The browser shows a dialog with a method, not with an attribute: this keeps both in step.
  // It also moves the focus to the current bank, and gives it back to the button on close.
  $effect(() => {
    const element = dialog;
    if (!element) return;
    return sheet.subscribe((shown) => {
      if (shown && !element.open) {
        element.showModal();
        element.querySelector<HTMLElement>('[aria-current="true"]')?.focus();
      } else if (!shown && element.open) {
        element.close();
      }
    });
  });
</script>

<!-- A bottom sheet on a phone, a centred card on a wide screen. Esc and the backdrop close it. -->
<dialog
  class="sheet"
  bind:this={dialog}
  aria-labelledby="sheet-title"
  onclose={() => sheet.close()}
  onclick={(event) => {
    if (event.target === dialog) sheet.close();
  }}
>
  <div class="in">
    <div class="grab" aria-hidden="true"></div>
    <div class="head">
      <h2 id="sheet-title">Elige un banco</h2>
      <button class="x" type="button" aria-label="Cerrar" onclick={() => sheet.close()}>
        <Icon name="close" />
      </button>
    </div>
    <!-- Links to ?banco=: the address stays the source of truth, so a shared link shows the same
         bank. SvelteKit changes the URL in place: one history entry, and the scroll and the focus stay. -->
    <ul class="opts" data-sveltekit-replacestate data-sveltekit-reset="false">
      {#each banks as [id, name] (id)}
        <li>
          <a
            class="opt"
            href="?banco={id}"
            aria-current={id === current || undefined}
            onclick={() => {
              saveMyBank(id as BankId);
              sheet.close();
            }}
          >
            <BankBubble code={bankCode(id)} />
            <span class="nm">{name}</span>
            <Icon name="check" />
          </a>
        </li>
      {/each}
    </ul>
  </div>
</dialog>

<style>
  .sheet {
    width: 100%;
    max-width: 32rem;
    max-height: 88dvh;
    padding: 0;
    margin: auto auto 0;
    overflow: auto;
    border: 0;
    border-radius: 1.75rem 1.75rem 0 0;
    background: var(--ground);
    box-shadow: 0 -12px 40px rgb(40 30 10 / 25%);
    color: var(--ink);
  }

  .sheet::backdrop {
    background: rgb(27 39 36 / 50%);
  }

  .sheet[open] {
    animation: up 0.32s var(--ease);
  }

  @keyframes up {
    from {
      opacity: 0;
      transform: translateY(2rem);
    }

    to {
      opacity: 1;
      transform: none;
    }
  }

  @media (min-width: 43.75rem) {
    .sheet {
      margin: auto;
      border-radius: 1.75rem;
    }
  }

  .in {
    padding: 0.75rem 1rem 1.25rem;
  }

  .grab {
    width: 2.5rem;
    height: 0.3125rem;
    margin: 0 auto 0.75rem;
    border-radius: 9px;
    background: #cdbfa6;
  }

  .head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-bottom: 0.5rem;
  }

  h2 {
    font-size: 1.375rem;
    font-weight: 700;
    letter-spacing: -0.01em;
    line-height: 1.2;
  }

  .x {
    display: grid;
    place-items: center;
    width: 2.75rem;
    height: 2.75rem;
    border: 0;
    border-radius: 50%;
    background: var(--sunk);
  }

  .opts {
    display: grid;
    gap: 0.375rem;
  }

  .opt {
    display: flex;
    gap: 0.875rem;
    align-items: center;
    min-height: 3.75rem;
    padding: 0.4375rem 0.875rem 0.4375rem 0.5rem;
    border: 2px solid transparent;
    border-radius: 1.25rem;
    background: var(--card);
    box-shadow: var(--shadow-1);
    text-decoration: none;
    --bk: 2.75rem;
    --bk-line: var(--line);
  }

  .nm {
    flex: 1;
    font-weight: 700;
    line-height: 1.2;
  }

  .opt[aria-current='true'] {
    border-color: var(--brand);
    background: var(--brand-soft);
  }

  /* The check marks the current bank: the others keep its room, so the names line up. */
  .opt :global(.ic) {
    color: var(--brand-d);
    visibility: hidden;
  }

  .opt[aria-current='true'] :global(.ic) {
    visibility: visible;
  }
</style>
