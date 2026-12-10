import { isDeepStrictEqual } from 'node:util';
import type { Pool, PoolClient } from 'pg';
import { withTransaction } from '../../db/transaction.js';
import { hasKnownAccounts, processMoneyEvent } from '../bank/bank.service.js';
import type { EvaluateRules } from '../bank/rule-evaluator.js';
import {
  type BankEvent,
  isMoneyEvent,
  type SessionEvent,
  type SessionStart,
} from '../events/schemas.js';
import type { CompileRuleset } from './ruleset.js';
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

/** The first answer for a seq if it was already processed, or 409 if the payload differs. */
async function previousResponse(
  client: PoolClient,
  event: BankEvent,
  payload: unknown,
): Promise<StoredResponse | undefined> {
  const stored = await repository.findEvent(client, event.session_id, event.seq);
  if (!stored) return undefined;
  // UNRESOLVED U3: the whole payload is compared.
  return isDeepStrictEqual(stored.payload, payload)
    ? stored.response
    : error(409, 'PAYLOAD_MISMATCH');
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

export async function recordEvent(
  pool: Pool,
  engine: Engine,
  event: SessionEvent,
  payload: unknown,
): Promise<StoredResponse> {
  return withTransaction(pool, async (client) => {
    const session = await repository.lockSession(client, event.session_id);
    if (!session) return error(400, 'UNKNOWN_SESSION');
    // A 400: checked before anything is stored, so the event does not take its seq.
    if (isMoneyEvent(event) && !(await hasKnownAccounts(client, event))) {
      return error(400, 'UNKNOWN_ACCOUNT');
    }

    const previous = await previousResponse(client, event, payload);
    if (previous) return previous;

    let response = ack();
    if (isMoneyEvent(event)) {
      response = await processMoneyEvent(client, engine.evaluateRules, session, event);
    } else if (event.type === 'RULES_UPDATE') {
      const compiled = engine.compileRuleset(event.rules);
      if (compiled.ok) {
        await repository.replaceRuleset(client, event.session_id, event.rules, compiled.compiled);
      } else {
        response = compilationFailed();
      }
    } else if (event.type === 'SESSION_END') {
      await repository.markEnded(client, event.session_id);
    }

    await repository.insertEvent(client, event, payload, response);
    return response;
  });
}
