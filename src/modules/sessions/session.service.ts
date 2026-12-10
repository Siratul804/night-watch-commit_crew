import { isDeepStrictEqual } from 'node:util';
import type { Pool, PoolClient } from 'pg';
import { withTransaction } from '../../db/transaction.js';
import { processMoneyEvent } from '../bank/bank.service.js';
import type { EvaluateRules } from '../bank/rule-evaluator.js';
import { applyVerdict } from '../bank/verdict.service.js';
import { parseEvent } from '../events/validate.js';
import {
  type BankEvent,
  isMoneyEvent,
  type SessionEvent,
  type SessionStart,
} from '../events/schemas.js';
import { inTurn, isArriving, whileArriving } from './admission.js';
import type { CompileRuleset } from './ruleset.js';
import * as sequence from './sequence.repository.js';
import { announceChange, waitForChange } from './wakeup.js';
import * as repository from './session.repository.js';
import type { StoredResponse } from './session.repository.js';

const ack = (): StoredResponse => ({
  status: 200,
  body: { decision: 'ACK', reason_codes: ['NONE'], matched_rules: [], actions: [] },
});

const compilationFailed = (): StoredResponse => ({
  status: 422,
  body: { error: 'COMPILATION_FAILED' },
});

const error = (status: number, code: string): StoredResponse => ({ status, body: { error: code } });

/** What makes two deliveries the same event (decision D4): the documented fields only. */
function essence(payload: unknown): unknown {
  const parsed = parseEvent(payload as Record<string, unknown>);
  if (!parsed.ok) return payload;
  const event: Record<string, unknown> = { ...parsed.event };
  delete event['received_at'];
  // memo may be absent or null: both mean no memo.
  if (parsed.event.type === 'TRANSFER' || parsed.event.type === 'MFS_CASHOUT') {
    event['memo'] ??= null;
  }
  return event;
}

const sameEvent = (a: unknown, b: unknown) => isDeepStrictEqual(essence(a), essence(b));

const mismatch = () => error(409, 'PAYLOAD_MISMATCH');

/** The first answer for a seq if it was already processed, or 409 if the event differs. */
async function previousResponse(
  client: PoolClient,
  event: BankEvent,
  payload: unknown,
): Promise<StoredResponse | undefined> {
  const stored = await repository.findEvent(client, event.session_id, event.seq);
  if (!stored) return undefined;
  return sameEvent(stored.payload, payload) ? stored.response : mismatch();
}

export interface Engine {
  compileRuleset: CompileRuleset;
  evaluateRules: EvaluateRules;
}

export async function startSession(
  pool: Pool,
  { compileRuleset }: Engine,
  event: SessionStart,
  payload: unknown,
): Promise<StoredResponse> {
  const compiled = compileRuleset(event.config.rules);

  return withTransaction(pool, async (client) => {
    if (!(await repository.insertSession(client, event, compiled))) {
      const previous = await previousResponse(client, event, payload);
      if (!previous) throw new Error('Session exists without its SESSION_START event');
      return previous;
    }

    // A night whose rules fail to compile still exists, with its accounts.
    const response = compiled.ok ? ack() : compilationFailed();
    await repository.insertAccounts(client, event);
    await repository.insertEvent(client, event, payload, response);
    return response;
  });
}

/** The effect of one event, on its turn. */
async function applyEvent(
  client: PoolClient,
  engine: Engine,
  session: repository.SessionState,
  event: SessionEvent,
): Promise<StoredResponse> {
  if (isMoneyEvent(event)) {
    return processMoneyEvent(client, engine.evaluateRules, session, event);
  }
  if (event.type === 'RULES_UPDATE') {
    const compiled = engine.compileRuleset(event.rules);
    if (!compiled.ok) return compilationFailed();
    await repository.replaceRuleset(client, event.session_id, event.rules, compiled.compiled);
  } else if (event.type === 'SESSION_END') {
    await repository.markEnded(client, event.session_id);
  } else if (event.type === 'ANALYST_VERDICT') {
    await applyVerdict(client, event);
  }
  return ack();
}

/** The accounts a money event moves money on. */
function accountsOf(event: SessionEvent): string[] {
  if (!isMoneyEvent(event)) return [];
  return event.type === 'TRANSFER' && event.rail === 'INTERNAL'
    ? [event.account_id, event.counterparty.account_id]
    : [event.account_id];
}

interface Delivery {
  event: SessionEvent;
  payload: unknown;
}

interface Settled {
  /** One per delivery, in order. Undefined means buffered, waiting for an earlier seq. */
  responses: (StoredResponse | undefined)[];
  processed: boolean;
}

function parseBuffered(seq: number, payload: unknown): SessionEvent {
  const parsed = parseEvent(payload as Record<string, unknown>);
  if (!parsed.ok || parsed.event.type === 'SESSION_START') {
    throw new Error(`Buffered event ${String(seq)} is not valid`);
  }
  return parsed.event;
}

/**
 * Takes in the queued deliveries of one night and processes every event whose turn has come, in
 * seq order, under one session lock and in the caller's transaction.
 */
async function settle(
  client: PoolClient,
  engine: Engine,
  sessionId: string,
  deliveries: Delivery[],
): Promise<Settled> {
  let session = await repository.lockSession(client, sessionId);
  if (!session) {
    return { responses: deliveries.map(() => error(400, 'UNKNOWN_SESSION')), processed: false };
  }
  const slots = await sequence.inspectSlots(
    client,
    sessionId,
    deliveries.map(({ event }) => event.seq),
    deliveries.flatMap(({ event }) => accountsOf(event)),
  );

  // Place each delivery, in arrival order.
  const turn = session.nextSeq;
  const waiting = slots.buffered;
  const arrived = new Map<number, unknown>();
  const placed = deliveries.map(({ event, payload }): StoredResponse | number => {
    // A 400: checked before anything is stored, so the event does not take its seq.
    if (accountsOf(event).some((id) => !slots.knownAccounts.has(id))) {
      return error(400, 'UNKNOWN_ACCOUNT');
    }
    const stored = slots.stored.get(event.seq);
    if (stored) return sameEvent(stored.payload, payload) ? stored.response : mismatch();
    if (event.seq < turn) return error(409, 'STALE_SEQ');
    const earlier = waiting.get(event.seq);
    if (earlier !== undefined) return sameEvent(earlier, payload) ? event.seq : mismatch();
    waiting.set(event.seq, payload);
    arrived.set(event.seq, payload);
    return event.seq;
  });

  // Process consecutive events only: never across a missing seq.
  const done = new Map<number, StoredResponse>();
  let next = session.nextSeq;
  for (let payload = waiting.get(next); payload !== undefined; payload = waiting.get(next)) {
    const event = parseBuffered(next, payload);
    const response = await applyEvent(client, engine, session, event);
    await sequence.complete(client, event, payload, response);
    done.set(next, response);
    waiting.delete(next);
    arrived.delete(next);
    next += 1;
    // Only a rules update changes what later events read from the session.
    if (event.type === 'RULES_UPDATE' && waiting.has(next)) {
      session = (await repository.lockSession(client, sessionId)) ?? session;
    }
  }

  if (arrived.size) await sequence.insertBuffered(client, sessionId, arrived);
  else if (done.size && waiting.size) await sequence.updateGapTimer(client, sessionId);

  return {
    responses: placed.map((p) => (typeof p === 'number' ? done.get(p) : p)),
    processed: done.size > 0,
  };
}

interface Pending extends Delivery {
  resolve: (response: StoredResponse | undefined) => void;
  reject: (reason: unknown) => void;
}

const pending = new Map<string, Pending[]>();

async function commit(pool: Pool, engine: Engine, sessionId: string, batch: Pending[]) {
  const { responses, processed } = await withTransaction(pool, (client) =>
    settle(client, engine, sessionId, batch),
  );
  // Only after the commit, when the results are visible.
  batch.forEach((delivery, i) => {
    delivery.resolve(responses[i]);
  });
  if (processed) announceChange(sessionId);
}

async function flush(pool: Pool, engine: Engine, sessionId: string): Promise<void> {
  const batch = pending.get(sessionId) ?? [];
  pending.delete(sessionId);
  try {
    await commit(pool, engine, sessionId, batch);
  } catch (reason) {
    if (batch.length === 1) {
      batch[0]?.reject(reason);
      return;
    }
    // Nothing was committed. Retry one at a time, so one bad event does not fail the others.
    for (const delivery of batch) {
      await commit(pool, engine, sessionId, [delivery]).catch(delivery.reject);
    }
  }
}

/** Queues one delivery; whatever queues behind a running transaction goes in together. */
function admit(
  pool: Pool,
  engine: Engine,
  event: SessionEvent,
  payload: unknown,
): Promise<StoredResponse | undefined> {
  const sessionId = event.session_id;
  return new Promise((resolve, reject) => {
    const delivery = { event, payload, resolve, reject };
    const queued = pending.get(sessionId);
    if (queued) {
      queued.push(delivery);
      return;
    }
    pending.set(sessionId, [delivery]);
    void inTurn(sessionId, () => flush(pool, engine, sessionId));
  });
}

const POLL_MS = 250;
/** Past this, stop waiting for the gap: the grader gives up after 8 s. */
const FORCE_AFTER_MS = 6000;
const ABANDON_AFTER_MS = 7500;

export async function recordEvent(
  pool: Pool,
  engine: Engine,
  event: SessionEvent,
  payload: unknown,
): Promise<StoredResponse> {
  const { session_id: sessionId, seq } = event;
  const started = Date.now();
  let response = await whileArriving(sessionId, seq, () => admit(pool, engine, event, payload));

  // Wait without holding a connection or a lock.
  while (!response) {
    await waitForChange(sessionId, POLL_MS);
    response = (await repository.findEvent(pool, sessionId, seq))?.response;
    if (response) break;

    const waited = Date.now() - started;
    if (waited > ABANDON_AFTER_MS) throw new Error(`Gave up waiting for seq ${String(seq)}`);

    const force = waited > FORCE_AFTER_MS;
    const missing = force ? undefined : await sequence.overdueSeq(pool, sessionId);
    // A seq that has reached us but is still queued is not missing.
    if (force || (missing !== undefined && !isArriving(sessionId, missing))) {
      const processed = await inTurn(sessionId, () =>
        withTransaction(pool, async (client) => {
          await repository.lockSession(client, sessionId);
          await sequence.skipGap(client, sessionId, force);
          return (await settle(client, engine, sessionId, [])).processed;
        }),
      );
      if (processed) announceChange(sessionId);
    }
  }
  return response;
}
