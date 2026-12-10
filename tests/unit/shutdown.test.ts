import { EventEmitter } from 'node:events';
import { describe, expect, it, vi } from 'vitest';
import { registerShutdown } from '../../src/shutdown.js';

function setup(close: () => Promise<void>, timeoutMs = 1000) {
  const signals = new EventEmitter();
  const exit = vi.fn();
  const log = { info: vi.fn(), error: vi.fn() };
  registerShutdown({ close, log }, { signals, exit, timeoutMs });
  return { signals, exit, log };
}

describe('registerShutdown', () => {
  it.each(['SIGINT', 'SIGTERM'])('closes the app and exits 0 on %s', async (signal) => {
    const close = vi.fn().mockResolvedValue(undefined);
    const { signals, exit } = setup(close);

    signals.emit(signal, signal);

    await vi.waitFor(() => {
      expect(exit).toHaveBeenCalledWith(0);
    });
    expect(close).toHaveBeenCalledTimes(1);
  });

  it('closes only once when signalled repeatedly', async () => {
    const close = vi.fn().mockResolvedValue(undefined);
    const { signals, exit } = setup(close);

    signals.emit('SIGINT', 'SIGINT');
    signals.emit('SIGTERM', 'SIGTERM');

    await vi.waitFor(() => {
      expect(exit).toHaveBeenCalled();
    });
    expect(close).toHaveBeenCalledTimes(1);
  });

  it('exits 1 and logs when closing fails', async () => {
    const { signals, exit, log } = setup(() => Promise.reject(new Error('boom')));

    signals.emit('SIGTERM', 'SIGTERM');

    await vi.waitFor(() => {
      expect(exit).toHaveBeenCalledWith(1);
    });
    expect(log.error).toHaveBeenCalled();
  });

  it('exits 1 when closing hangs past the timeout', async () => {
    const { signals, exit } = setup(() => new Promise<void>(() => undefined), 10);

    signals.emit('SIGTERM', 'SIGTERM');

    await vi.waitFor(() => {
      expect(exit).toHaveBeenCalledWith(1);
    });
  });
});
