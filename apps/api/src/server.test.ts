import { createServer as createNetServer, type AddressInfo } from 'node:net';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TEST_DATABASE_URL } from './testing/database.js';

// A real maintenance pass would commit totals and delete reports in the shared test database.
vi.mock('./maintenance.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./maintenance.js')>()),
  runMaintenance: vi.fn(async () => ({ deleted: 0, dropped: [] }))
}));

// server.ts runs when it is imported, so each test imports a new copy of the module.
class Exit extends Error {
  constructor(readonly code: number | string | null | undefined) {
    super(`process.exit(${code})`);
  }
}

// process.exit would stop the test runner. The stub throws, so the module stops where it would.
function stubExit() {
  return vi.spyOn(process, 'exit').mockImplementation((code) => {
    throw new Exit(code);
  });
}

function signalListeners() {
  return [...process.listeners('SIGINT'), ...process.listeners('SIGTERM')];
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  vi.resetModules();
});

describe('server.ts', () => {
  it('prints the reason and exits with 1 when the configuration is invalid', async () => {
    vi.stubEnv('DATABASE_URL', undefined);
    const exit = stubExit();
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    await expect(import('./server.js')).rejects.toBeInstanceOf(Exit);

    expect(exit).toHaveBeenCalledWith(1);
    expect(error).toHaveBeenCalledWith(expect.stringMatching(/^The API cannot start: /));
  });

  it('listens, and closes the server and exits with 0 on SIGTERM', async () => {
    vi.stubEnv('DATABASE_URL', TEST_DATABASE_URL);
    vi.stubEnv('HOST', '127.0.0.1');
    vi.stubEnv('PORT', '0');
    vi.stubEnv('STATUS_INTERVAL_MS', '60000');
    const exit = vi.spyOn(process, 'exit').mockImplementation((() => undefined) as never);
    const before = new Set(signalListeners());

    await import('./server.js');
    const added = signalListeners().filter((listener) => !before.has(listener));
    try {
      expect(added).toHaveLength(2);
      await (added[1] as () => Promise<void>)();

      expect(exit).toHaveBeenCalledWith(0);
    } finally {
      process.removeListener('SIGINT', added[0] as () => void);
      process.removeListener('SIGTERM', added[1] as () => void);
    }
  });

  it('exits with 1 when the port is taken', async () => {
    const taken = createNetServer();
    await new Promise<void>((resolve) => taken.listen(0, '127.0.0.1', resolve));
    vi.stubEnv('DATABASE_URL', TEST_DATABASE_URL);
    vi.stubEnv('HOST', '127.0.0.1');
    vi.stubEnv('PORT', String((taken.address() as AddressInfo).port));
    vi.stubEnv('STATUS_INTERVAL_MS', '60000');
    const exit = stubExit();
    const error = vi.spyOn(console, 'error');

    try {
      await expect(import('./server.js')).rejects.toBeInstanceOf(Exit);

      expect(exit).toHaveBeenCalledWith(1);
      // The configuration was valid: the failure came from listen, not from createServer.
      expect(error).not.toHaveBeenCalled();
    } finally {
      await new Promise((resolve) => taken.close(resolve));
    }
  });
});
