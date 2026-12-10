import type { CompiledRule, Condition } from '../rules/compiled.js';
import type { Ruleset } from '../sessions/ruleset.js';
import { builtinFact, type FactContext, isBuiltin } from './builtins.js';
import { computeFeature, type FactValue, isFeature } from './compute.js';

function leafFacts(condition: Condition): string[] {
  if ('all' in condition) return condition.all.flatMap(leafFacts);
  if ('any' in condition) return condition.any.flatMap(leafFacts);
  if ('not' in condition) return leafFacts(condition.not);
  return [condition.fact];
}

/**
 * The facts a response must report (Problem Statement §8.2): features and built-ins read by an
 * enabled rule of the live ruleset. No `event.*` fields; names outside the table are left out.
 */
export function factsRead(ruleset: Ruleset, compiled: unknown): string[] {
  if (!Array.isArray(compiled)) return [];
  const enabled = new Set(ruleset.rules.filter((rule) => rule.enabled).map((rule) => rule.id));
  // UNRESOLVED U5: includes rules that an earlier stop rule would skip.
  const names = (compiled as CompiledRule[])
    .filter((rule) => enabled.has(rule.id))
    .flatMap((rule) => leafFacts(rule.when));
  return [...new Set(names)].filter((name) => isFeature(name) || isBuiltin(name));
}

export function calculateFacts(
  names: readonly string[],
  context: FactContext,
): Record<string, FactValue> {
  return Object.fromEntries(
    names.map((name) => [
      name,
      isFeature(name)
        ? computeFeature(name, context.history, context.event)
        : builtinFact(name, context),
    ]),
  );
}
