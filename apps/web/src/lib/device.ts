// The browser keeps this key. The API reads the value in the X-Device-Id header (docs/api.md).
export const DEVICE_ID_KEY = 'mcb-device-id';

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export type DeviceStorage = Pick<Storage, 'getItem' | 'setItem'>;

// Stands in when the browser gives no storage (server rendering, tests).
const NO_STORAGE: DeviceStorage = {
  getItem: () => null,
  setItem: () => {
    throw new Error('No storage');
  }
};

// The id of the session when the storage fails. It lives only in memory.
let memoryId: string | undefined;

// Reading localStorage throws in some private modes and does not exist while the server renders.
export function browserStorage(): DeviceStorage {
  try {
    return localStorage ?? NO_STORAGE;
  } catch {
    return NO_STORAGE;
  }
}

function readValidId(storage: DeviceStorage): string | undefined {
  try {
    const stored = storage.getItem(DEVICE_ID_KEY) ?? '';
    return UUID_V4.test(stored) ? stored : undefined;
  } catch {
    return undefined;
  }
}

// crypto.randomUUID is missing in non-secure contexts and in older mobile browsers.
// The id is not a secret: it only tells devices apart, so a plain random fallback is enough.
function newId(): string {
  const random = globalThis.crypto?.randomUUID;
  if (typeof random === 'function') return random.call(globalThis.crypto);
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (symbol) => {
    const digit = Math.floor(Math.random() * 16);
    return (symbol === 'x' ? digit : (digit & 0x3) | 0x8).toString(16);
  });
}

// Returns the UUID v4 of this browser and creates it on the first call.
// Call it in the browser only. Never throws.
export function getDeviceId(storage: DeviceStorage = browserStorage()): string {
  const stored = readValidId(storage);
  if (stored) return stored;

  const id = newId();
  try {
    storage.setItem(DEVICE_ID_KEY, id);
    return id;
  } catch {
    memoryId ??= id;
    return memoryId;
  }
}
