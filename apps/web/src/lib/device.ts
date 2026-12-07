// The browser keeps this key. The API reads the value in the X-Device-Id header (docs/api.md).
export const DEVICE_ID_KEY = 'mcb-device-id';

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

type DeviceStorage = Pick<Storage, 'getItem' | 'setItem'>;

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
function browserStorage(): DeviceStorage {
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

// Returns the UUID v4 of this browser and creates it on the first call.
// Call it in the browser only. Never throws.
export function getDeviceId(storage: DeviceStorage = browserStorage()): string {
  const stored = readValidId(storage);
  if (stored) return stored;

  const id = crypto.randomUUID();
  try {
    storage.setItem(DEVICE_ID_KEY, id);
    return id;
  } catch {
    memoryId ??= id;
    return memoryId;
  }
}
