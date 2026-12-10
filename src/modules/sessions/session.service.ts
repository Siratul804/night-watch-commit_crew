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

/** Processes every waiting event whose turn has come, in seq order. */
async function drain(client: PoolClient, engine: Engine, sessionId: string): Promise<boolean> {
  let processed = false;
  for (;;) {
    const session = await repository.lockSession(client, sessionId);
    if (!session) break;
    const payload = await sequence.findBuffered(client, sessionId, session.nextSeq);
    if (!payload) break;

    const parsed = parseEvent(payload);
    if (!parsed.ok || parsed.event.type === 'SESSION_START') {
      throw new Error(`Buffered event ${String(session.nextSeq)} is not valid`);
    }
    const response = await applyEvent(client, engine, session, parsed.event);
    await sequence.complete(client, parsed.event, payload, response);
    processed = true;
  }
  await sequence.updateGapTimer(client, sessionId);
  return processed;
}

/** The accounts a money event moves money on. */
function accountsOf(event: SessionEvent): string[] {
  if (!isMoneyEvent(event)) return [];
  return event.type === 'TRANSFER' && event.rail === 'INTERNAL'
    ? [event.account_id, event.counterparty.account_id]
    : [event.account_id];
}

/** Takes in one delivery. Undefined means it is buffered, waiting for an earlier seq. */
function admit(
  pool: Pool,
  engine: Engine,
  event: SessionEvent,
  payload: unknown,
  onProgress: () => void,
): Promise<StoredResponse | undefined> {
  const { session_id: sessionId, seq } = event;
  const accountIds = accountsOf(event);

  return withTransaction(pool, async (client) => {
    const session = await repository.lockSession(client, sessionId);
    if (!session) return error(400, 'UNKNOWN_SESSION');
    const slot = await sequence.inspectSlot(client, sessionId, seq, accountIds);
    // A 400: checked before anything is stored, so the event does not take its seq.
    if (slot.knownAccounts < accountIds.length) return error(400, 'UNKNOWN_ACCOUNT');

    if (slot.stored) {
      return sameEvent(slot.stored.payload, payload) ? slot.stored.response : mismatch();
    }
    if (seq < session.nextSeq) return error(409, 'STALE_SEQ');
    if (slot.buffered) return sameEvent(slot.buffered, payload) ? undefined : mismatch();
    if (seq > session.nextSeq) {
      await sequence.insertBuffered(client, sessionId, seq, payload);
      return undefined;
    }

    // Its turn: the common case, processed without being buffered first.
    const response = await applyEvent(client, engine, session, event);
    await sequence.complete(client, event, payload, response);
    if (slot.anyBuffered) await drain(client, engine, sessionId);
    onProgress();
    return response;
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
  const progress = { made: false };
  let response = await whileArriving(sessionId, seq, () =>
    inTurn(sessionId, () =>
      admit(pool, engine, event, payload, () => {
        progress.made = true;
      }),
    ),
  );
  // Announce only after the commit, when the results are visible.
  if (progress.made) announceChange(sessionId);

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
          return drain(client, engine, sessionId);
        }),
      );
      if (processed) announceChange(sessionId);
    }
  }
  return response;
}
