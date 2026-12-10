export interface Closable {
  close: () => Promise<unknown>;
  log: {
    info: (details: object, message: string) => void;
    error: (details: object, message: string) => void;
  };
}

export interface ShutdownOptions {
  signals?: NodeJS.EventEmitter;
  exit?: (code: number) => void;
  timeoutMs?: number;
}

/** On SIGINT/SIGTERM: finish in-flight requests, close the pool (via onClose), then exit. */
export function registerShutdown(app: Closable, options: ShutdownOptions = {}): void {
  const {
    signals = process,
    exit = (code: number) => process.exit(code),
    timeoutMs = 10_000,
  } = options;
  let closing = false;

  const shutdown = async (signal: string): Promise<void> => {
    if (closing) return;
    closing = true;
    app.log.info({ signal }, 'Shutting down');

    const timer = setTimeout(() => {
      app.log.error({ timeoutMs }, 'Shutdown timed out');
      exit(1);
    }, timeoutMs);

    try {
      await app.close();
      exit(0);
    } catch (error) {
      app.log.error({ err: error }, 'Shutdown failed');
      exit(1);
    } finally {
      clearTimeout(timer);
    }
  };

  for (const signal of ['SIGINT', 'SIGTERM']) {
    signals.on(signal, () => void shutdown(signal));
  }
}
