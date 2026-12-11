import { parseBankId, type BankId } from './banks.js';
import { browserStorage, type DeviceStorage } from './device.js';

// The browser keeps the bank of the person under this key, so the next visit opens on it.
// The link (?banco=) always wins: this value only fills in when the link names no bank.
export const MY_BANK_KEY = 'mcb-my-bank';

// An unknown, missing or unreadable value gives no bank. Never throws.
export function readMyBank(storage: DeviceStorage = browserStorage()): BankId | undefined {
  try {
    return parseBankId(storage.getItem(MY_BANK_KEY));
  } catch {
    return undefined;
  }
}

// Never throws: a browser that denies its storage just forgets the bank.
export function saveMyBank(bank: BankId, storage: DeviceStorage = browserStorage()): void {
  try {
    storage.setItem(MY_BANK_KEY, bank);
  } catch {
    // Private mode or a full storage: the screen works the same, only the next visit starts blank.
  }
}
