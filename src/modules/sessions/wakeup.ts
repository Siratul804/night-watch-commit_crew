/**
 * A latency shortcut only: waiting requests also poll PostgreSQL, which stays the source of truth.
 */
const waiting = new Map<string, Set<() => void>>();

export function waitForChange(sessionId: string, timeoutMs: number): Promise<void> {
  return new Promise((resolve) => {
    const listeners = waiting.get(sessionId) ?? new Set();
    waiting.set(sessionId, listeners);
    const done = () => {
      clearTimeout(timer);
      listeners.delete(done);
      if (!listeners.size) waiting.delete(sessionId);
      resolve();
    };
    const timer = setTimeout(done, timeoutMs);
    listeners.add(done);
  });
}

export function announceChange(sessionId: string): void {
  for (const done of [...(waiting.get(sessionId) ?? [])]) done();
}
