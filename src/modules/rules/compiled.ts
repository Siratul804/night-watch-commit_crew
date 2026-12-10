import type { Decision } from '../bank/rule-evaluator.js';

/** Rule Language §1.1: the shape of a compiled rule. */
export type Condition =
  | { fact: string; op: Operator; value?: unknown }
  | { all: Condition[] }
  | { any: Condition[] }
  | { not: Condition };

export type Operator =
  'eq' | 'neq' | 'gt' | 'gte' | 'lt' | 'lte' | 'in' | 'not_in' | 'contains_any' | 'is_missing';

export interface CompiledRule {
  id: string;
  when: Condition;
  then: { decision: Decision; reason: string; freeze: boolean };
  stop: boolean;
}
