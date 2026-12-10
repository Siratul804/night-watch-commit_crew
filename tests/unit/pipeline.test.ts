import { describe, expect, it, vi } from 'vitest';
import { decideMoneyOut, type MoneyOutInput } from '../../src/modules/bank/pipeline.js';
import { noMatchEvaluator, type RuleOutcome } from '../../src/modules/bank/rule-evaluator.js';
import { ruleset, transfer } from '../support/events.js';

const outcome = (over: Partial<RuleOutcome> = {}): RuleOutcome => ({
  decision: 'APPROVE',
  reasonCodes: ['NONE'],
  matchedRules: [],
  freeze: false,
  facts: {},
  ...over,
});

const input = (over: Partial<MoneyOutInput> = {}): MoneyOutInput => ({
  amount: 100,
  frozen: false,
  available: 1000,
  holdsThisHour: 0,
  holdCapacity: 5,
  evaluate: () => outcome(),
  ...over,
});

describe('decideMoneyOut', () => {
  it('declines a frozen account before looking at funds or rules', async () => {
    const evaluate = vi.fn();

    expect(await decideMoneyOut(input({ frozen: true, available: 0, evaluate }))).toMatchObject({
      decision: 'DECLINE',
      reasonCodes: ['ACCOUNT_FROZEN'],
      matchedRules: [],
      freeze: false,
    });
    expect(evaluate).not.toHaveBeenCalled();
  });

  it('declines insufficient funds without evaluating rules', async () => {
    const evaluate = vi.fn();

    expect(await decideMoneyOut(input({ amount: 1001, evaluate }))).toMatchObject({
      decision: 'DECLINE',
      reasonCodes: ['INSUFFICIENT_FUNDS'],
    });
    expect(evaluate).not.toHaveBeenCalled();
  });

  it('allows spending the whole balance', async () => {
    expect((await decideMoneyOut(input({ amount: 1000 }))).decision).toBe('APPROVE');
  });

  it('keeps HOLD while capacity remains', async () => {
    const evaluate = () => outcome({ decision: 'HOLD', matchedRules: ['R-1'] });

    expect((await decideMoneyOut(input({ holdsThisHour: 4, evaluate }))).decision).toBe('HOLD');
  });

  it('turns HOLD into APPROVE when capacity is used up, keeping matched rules', async () => {
    const evaluate = () => outcome({ decision: 'HOLD', matchedRules: ['R-1'] });

    expect(await decideMoneyOut(input({ holdsThisHour: 5, evaluate }))).toMatchObject({
      decision: 'APPROVE',
      reasonCodes: ['HOLD_CAPACITY_EXCEEDED'],
      matchedRules: ['R-1'],
    });
  });

  it.each(['APPROVE', 'HOLD'] as const)('never freezes on a final %s', async (decision) => {
    const evaluate = () => outcome({ decision, freeze: true });

    expect((await decideMoneyOut(input({ evaluate }))).freeze).toBe(false);
  });

  it('freezes on a DECLINE from a freeze rule', async () => {
    const evaluate = () => outcome({ decision: 'DECLINE', freeze: true });

    expect((await decideMoneyOut(input({ evaluate }))).freeze).toBe(true);
  });
});

describe('noMatchEvaluator (temporary)', () => {
  it('matches nothing and returns the ruleset default', () => {
    const rules = { ...ruleset('R-1'), default: { decision: 'HOLD', reason: 'NONE' } } as const;

    expect(
      noMatchEvaluator({
        event: transfer('S-1', 2, 1) as never,
        ruleset: { ...rules, rules: [] },
        compiled: null,
        facts: {},
      }),
    ).toEqual(outcome({ decision: 'HOLD' }));
  });
});
