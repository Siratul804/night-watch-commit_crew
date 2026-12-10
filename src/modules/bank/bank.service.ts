import type { PoolClient } from 'pg';
import type { MoneyEvent, MoneyInEvent } from '../events/schemas.js';
import { calculateFacts, factsRead } from '../features/facts.js';
import { loadHistory } from '../features/history.repository.js';
import type { SessionState, StoredResponse } from '../sessions/session.repository.js';
import * as repository from './bank.repository.js';
import { decideMoneyOut } from './pipeline.js';
import type { EvaluateRules, RuleOutcome } from './rule-evaluator.js';

const isMoneyIn = (event: MoneyEvent): event is MoneyInEvent =>
  event.type === 'SALARY_CREDIT' || event.type === 'REMITTANCE_IN';

const receiverOf = (event: MoneyEvent): string | null =>
  event.type === 'TRANSFER' && event.rail === 'INTERNAL' ? event.counterparty.account_id : null;

function respond(accountId: string, outcome: RuleOutcome, balanceAfter: number): StoredResponse {
  return {
    status: 200,
    body: {
      decision: outcome.decision,
      reason_codes: outcome.reasonCodes,
      matched_rules: outcome.matchedRules,
      actions: outcome.freeze ? [{ type: 'FREEZE', account_id: accountId }] : [],
      balance_after: balanceAfter,
      facts: outcome.facts,
      explanation: `${outcome.decision} (${outcome.reasonCodes.join(', ')}); matched rules: ${
        outcome.matchedRules.join(', ') || 'none'
      }.`,
    },
  };
}

/** Whether every account the event moves money on belongs to this night. */
export async function hasKnownAccounts(client: PoolClient, event: MoneyEvent): Promise<boolean> {
  const receiver = receiverOf(event);
  for (const accountId of [event.account_id, ...(receiver === null ? [] : [receiver])]) {
    if (!(await repository.findAccount(client, event.session_id, accountId))) return false;
  }
  return true;
}

/**
 * Decides a new money event and applies its effect. Must run inside the transaction that holds the
 * session lock and stores the returned response.
 */
export async function processMoneyEvent(
  client: PoolClient,
  evaluateRules: EvaluateRules,
  session: SessionState,
  event: MoneyEvent,
): Promise<StoredResponse> {
  const { session_id: sessionId, seq, account_id: accountId, amount } = event;
  const account = await repository.findAccount(client, sessionId, accountId);
  if (!account) throw new Error('Account disappeared inside its session lock');

  const entry = { sessionId, seq, accountId };

  if (isMoneyIn(event)) {
    await repository.post(client, { ...entry, kind: 'CREDIT', amount });
    return respond(
      accountId,
      {
        decision: 'APPROVE',
        reasonCodes: ['NONE'],
        matchedRules: [],
        freeze: false,
        facts: {},
      },
      account.available + amount,
    );
  }

  // UNRESOLVED U15: capacity is keyed by date and hour.
  // Timestamps are always +06:00, so this prefix is the Dhaka date and hour.
  const dhakaHour = event.ts.slice(0, 13);
  const outcome = await decideMoneyOut({
    amount,
    frozen: account.frozen,
    available: account.available,
    holdsThisHour: await repository.countHolds(client, sessionId, dhakaHour),
    holdCapacity: session.holdCapacityPerHour,
    evaluate: async () => {
      const { ruleset, compiledRules: compiled } = session;
      const names = factsRead(ruleset, compiled);
      const history = names.length ? await loadHistory(client, sessionId, seq) : [];
      const facts = calculateFacts(names, { event, history, availableBalance: account.available });
      return { ...evaluateRules({ event, ruleset, compiled, facts }), facts };
    },
  });

  const receiver = receiverOf(event);
  if (outcome.decision === 'APPROVE') {
    await repository.post(client, { ...entry, kind: 'DEBIT', amount: -amount });
    if (receiver !== null) {
      await repository.post(client, {
        ...entry,
        accountId: receiver,
        kind: 'CREDIT',
        amount,
      });
    }
  } else if (outcome.decision === 'HOLD') {
    await repository.post(client, { ...entry, kind: 'RESERVE', amount: -amount });
    await repository.insertHold(client, {
      ...entry,
      receiverAccountId: receiver,
      amount,
      dhakaHour,
    });
  } else if (outcome.freeze) {
    await repository.freezeAccount(client, sessionId, accountId);
  }

  // UNRESOLVED U11: a decline reports the unchanged available balance.
  const spent = outcome.decision === 'DECLINE' ? 0 : amount;
  return respond(accountId, outcome, account.available - spent);
}
