import type { RuleOutcome } from './rule-evaluator.js';

export interface MoneyOutInput {
  amount: number;
  frozen: boolean;
  available: number;
  holdsThisHour: number;
  holdCapacity: number;
  /** Called only if the transaction reaches the rule engine. */
  evaluate: () => RuleOutcome | Promise<RuleOutcome>;
}

const systemDecline = (reason: string): RuleOutcome => ({
  decision: 'DECLINE',
  reasonCodes: [reason],
  matchedRules: [],
  freeze: false,
  facts: {},
});

/** Problem Statement §10.2, steps 2 to 6, for one money-out event. */
export async function decideMoneyOut(input: MoneyOutInput): Promise<RuleOutcome> {
  if (input.frozen) return systemDecline('ACCOUNT_FROZEN');
  if (input.available < input.amount) return systemDecline('INSUFFICIENT_FUNDS');

  let outcome = await input.evaluate();
  if (outcome.decision === 'HOLD' && input.holdsThisHour >= input.holdCapacity) {
    outcome = { ...outcome, decision: 'APPROVE', reasonCodes: ['HOLD_CAPACITY_EXCEEDED'] };
  }
  return { ...outcome, freeze: outcome.decision === 'DECLINE' && outcome.freeze };
}
