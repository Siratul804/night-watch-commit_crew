import type { MoneyOutEvent } from '../events/schemas.js';
import type { Ruleset } from '../sessions/ruleset.js';

export type Decision = 'APPROVE' | 'HOLD' | 'DECLINE';

export interface RuleOutcome {
  decision: Decision;
  reasonCodes: string[];
  matchedRules: string[];
  /** True if any matched DECLINE rule says to freeze the account. */
  freeze: boolean;
  facts: Record<string, unknown>;
}

export interface RuleInput {
  event: MoneyOutEvent;
  ruleset: Ruleset;
  /** Null when the live ruleset has no compiled rules. */
  compiled: unknown;
  /** Features and built-ins the enabled rules read; null means missing. */
  facts: Record<string, unknown>;
}

export type EvaluateRules = (input: RuleInput) => RuleOutcome;

/**
 * TEMPORARY until the rule engine exists: no rule ever matches, so every eligible transaction
 * gets the ruleset's default.
 */
export const noMatchEvaluator: EvaluateRules = ({ ruleset }) => ({
  decision: ruleset.default.decision,
  reasonCodes: [ruleset.default.reason],
  matchedRules: [],
  freeze: false,
  facts: {},
});
