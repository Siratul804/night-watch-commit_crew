import { z } from 'zod';

const decision = z.enum(['APPROVE', 'HOLD', 'DECLINE']);
const reason = z.enum([
  'ACCOUNT_TAKEOVER',
  'MULE_ACTIVITY',
  'SOCIAL_ENGINEERING_SCAM',
  'CARD_TESTING',
  'DORMANT_REACTIVATION',
  'NONE',
]);

export const rulesetSchema = z.object({
  version: z.string(),
  default: z.object({ decision, reason }),
  rules: z.array(
    z.object({ id: z.string(), priority: z.int(), enabled: z.boolean(), text: z.string() }),
  ),
});

export type Ruleset = z.infer<typeof rulesetSchema>;

export type CompileResult = { ok: true; compiled: unknown } | { ok: false };

export type CompileRuleset = (ruleset: Ruleset) => CompileResult;

/**
 * Placeholder until Task 06: it does not read the English rule texts, so every structurally valid
 * ruleset is accepted with no compiled rules.
 */
export const compileRuleset: CompileRuleset = () => ({ ok: true, compiled: null });
