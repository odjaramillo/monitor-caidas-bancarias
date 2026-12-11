import { writable, type Readable } from 'svelte/store';

// A sheet is a dialog that opens over the screen: the bank list, or the screen for the customer.
// The state lives here, not in an attribute, because the browser opens a dialog with a method.
// The component of the sheet listens and calls showModal() or close().
export interface Sheet extends Readable<boolean> {
  open(): void;
  close(): void;
}

export function createSheet(): Sheet {
  const state = writable(false);
  return {
    subscribe: state.subscribe,
    open: () => state.set(true),
    close: () => state.set(false)
  };
}
