/**
 * In-process bookkeeping for one server instance. PostgreSQL row locks remain what keeps state
 * correct; this only stops queued requests from holding connections or losing their turn.
 */
const queues = new Map<string, Promise<unknown>>();
const arriving = new Map<string, number>();

const key = (sessionId: string, seq: number) => `${String(seq)} ${sessionId}`;

/** Runs one session's work one piece at a time, in arrival order. */
export function inTurn<T>(sessionId: string, work: () => Promise<T>): Promise<T> {
  const result = (queues.get(sessionId) ?? Promise.resolve()).then(work);
  const release = () => {
    if (queues.get(sessionId) === tail) queues.delete(sessionId);
  };
  const tail: Promise<void> = result.then(release, release);
  queues.set(sessionId, tail);
  return result;
}

/** Marks a delivery as received but not yet admitted, so its slot is not given up. */
export async function whileArriving<T>(
  sessionId: string,
  seq: number,
  work: () => Promise<T>,
): Promise<T> {
  const id = key(sessionId, seq);
  arriving.set(id, (arriving.get(id) ?? 0) + 1);
  try {
    return await work();
  } finally {
    const left = (arriving.get(id) ?? 1) - 1;
    if (left) arriving.set(id, left);
    else arriving.delete(id);
  }
}

export const isArriving = (sessionId: string, seq: number): boolean =>
  arriving.has(key(sessionId, seq));
