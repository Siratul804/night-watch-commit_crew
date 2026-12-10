import type { EvaluateRules } from '../bank/rule-evaluator.js';
import type { MoneyOutEvent } from '../events/schemas.js';
import { eventField } from '../features/builtins.js';
import type { CompiledRule, Condition, Operator } from './compiled.js';

const fold = (text: string) => text.normalize('NFC').toLowerCase();

/** Rule Language §1.4. Types are strict; a missing fact satisfies only is_missing. */
function compare(fact: unknown, op: Operator, value: unknown): boolean {
  if (fact === null || fact === undefined) return op === 'is_missing';

  switch (op) {
    case 'is_missing':
      return false;
    case 'eq':
      return typeof fact === typeof value && fact === value;
    case 'neq':
      return typeof fact === typeof value && fact !== value;
    case 'in':
      return Array.isArray(value) && value.includes(fact);
    case 'not_in':
      return Array.isArray(value) && !value.includes(fact);
    case 'contains_any':
      return (
        typeof fact === 'string' &&
        Array.isArray(value) &&
        value.some((part) => typeof part === 'string' && fold(fact).includes(fold(part)))
      );
    default: {
      if (typeof fact !== 'number' || typeof value !== 'number') return false;
      if (op === 'gt') return fact > value;
      if (op === 'gte') return fact >= value;
      if (op === 'lt') return fact < value;
      return fact <= value;
    }
  }
}

export function matches(
  condition: Condition,
  event: MoneyOutEvent,
  facts: Record<string, unknown>,
): boolean {
  const check = (child: Condition) => matches(child, event, facts);
  if ('all' in condition) return condition.all.every(check);
  if ('any' in condition) return condition.any.some(check);
  if ('not' in condition) return !check(condition.not);

  const { fact, op, value } = condition;
  const actual = fact.startsWith('event.')
    ? eventField(event, fact)
    : Object.hasOwn(facts, fact)
      ? facts[fact]
      : null;
  return compare(actual, op, value);
}

// UTF-8 byte order is code-point order.
const byCodePoint = (a: string, b: string) => Buffer.compare(Buffer.from(a), Buffer.from(b));

/** Evaluation order is official; how several matches combine is our decision D2, D3. */
export const evaluateRules: EvaluateRules = ({ event, ruleset, compiled, facts }) => {
  const rules = new Map(
    (Array.isArray(compiled) ? (compiled as CompiledRule[]) : []).map((rule) => [rule.id, rule]),
  );
  const ordered = ruleset.rules
    .filter((rule) => rule.enabled)
    .sort((a, b) => a.priority - b.priority || byCodePoint(a.id, b.id));

  const matched: CompiledRule[] = [];
  for (const { id } of ordered) {
    const rule = rules.get(id);
    if (!rule || !matches(rule.when, event, facts)) continue;
    matched.push(rule);
    if (rule.stop) break;
  }

  const last = matched.at(-1);
  const reasons = matched.map((rule) => rule.then.reason).filter((reason) => reason !== 'NONE');
  return {
    decision: last?.then.decision ?? ruleset.default.decision,
    reasonCodes: last ? (reasons.length ? reasons : ['NONE']) : [ruleset.default.reason],
    matchedRules: matched.map((rule) => rule.id),
    freeze: matched.some((rule) => rule.then.decision === 'DECLINE' && rule.then.freeze),
    facts,
  };
};
