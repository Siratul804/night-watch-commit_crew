import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { MoneyOutEvent } from '../../src/modules/events/schemas.js';
import { compileRuleset, compileText } from '../../src/modules/rules/compiler.js';
import { evaluateRules, matches } from '../../src/modules/rules/evaluator.js';
import type { CompiledRule, Condition } from '../../src/modules/rules/compiled.js';
import type { Ruleset } from '../../src/modules/sessions/ruleset.js';
import { transfer } from '../support/events.js';

const event = { ...transfer('S', 2, 15000), memo: 'Invest BONUS' } as unknown as MoneyOutEvent;
const leaf = (fact: string, op: string, value?: unknown) => ({ fact, op, value }) as Condition;
const test = (condition: Condition, facts: Record<string, unknown> = {}) =>
  matches(condition, event, facts);

describe('operators', () => {
  it.each([
    ['eq', 5, 5, true],
    ['eq', 'Cash', 'cash', false],
    ['eq', true, 1, false],
    ['neq', 5, 6, true],
    ['neq', 5, '5', false],
    ['gt', 5, 5, false],
    ['gte', 5, 5, true],
    ['lt', 4, 5, true],
    ['lte', 6, 5, false],
    ['gt', '9', 5, false],
    ['gt', true, 0, false],
    ['gte', 5_000_000_000, 4_999_999_999, true],
    ['in', 'a', ['b', 'a'], true],
    ['in', 1, ['1', true], false],
    ['in', 'a', [], false],
    ['not_in', 'a', ['b'], true],
    ['not_in', 'a', [], true],
    ['not_in', 'a', ['a'], false],
    ['contains_any', 'Invest BONUS', ['bonus'], true],
    ['contains_any', 'école', ['ÉCOLE'], true],
    ['contains_any', 'abc', [''], true],
    ['contains_any', 'abc', [], false],
    ['contains_any', 7, ['7'], false],
    ['is_missing', 0, null, false],
  ])('%s %j %j → %s', (op, fact, value, expected) => {
    expect(test(leaf('x', op, value), { x: fact })).toBe(expected);
  });

  it.each(['eq', 'neq', 'gt', 'gte', 'lt', 'lte', 'in', 'not_in', 'contains_any'])(
    '%s is false on a missing or null fact, and not() turns it true',
    (op) => {
      for (const facts of [{}, { x: null }]) {
        expect(test(leaf('x', op, [1]), facts)).toBe(false);
        expect(test({ not: leaf('x', op, [1]) }, facts)).toBe(true);
      }
    },
  );

  it('is_missing is true for missing and null', () => {
    expect(test(leaf('x', 'is_missing'))).toBe(true);
    expect(test(leaf('event.merchant.country', 'is_missing'))).toBe(true);
  });

  it('reads event fields from the current event', () => {
    expect(test(leaf('event.amount', 'gte', 15000))).toBe(true);
  });

  it('handles nesting and empty groups', () => {
    const yes = leaf('x', 'is_missing');
    const no = { not: yes };

    expect(test({ all: [yes, { any: [no, { not: no }] }] })).toBe(true);
    expect(test({ all: [] })).toBe(true);
    expect(test({ any: [] })).toBe(false);
  });
});

type Then = CompiledRule['then'];
const rule = (id: string, then: Partial<Then> = {}, stop = false, hit = true): CompiledRule => ({
  id,
  when: hit ? { all: [] } : { any: [] },
  then: { decision: 'APPROVE', reason: 'NONE', freeze: false, ...then },
  stop,
});

function run(compiled: CompiledRule[], priority: Record<string, number> = {}, disabled = '') {
  const ruleset: Ruleset = {
    version: 'R',
    default: { decision: 'HOLD', reason: 'CARD_TESTING' },
    rules: compiled.map(({ id }) => ({
      id,
      priority: priority[id] ?? 10,
      enabled: id !== disabled,
      text: '',
    })),
  };
  return evaluateRules({ event, ruleset, compiled, facts: {} });
}

describe('evaluation', () => {
  it('orders by priority, then id by code point', () => {
    const compiled = [rule('\u{10000}'), rule('￿'), rule('b'), rule('B'), rule('z')];

    expect(run(compiled, { z: 1 }).matchedRules).toEqual(['z', 'B', 'b', '￿', '\u{10000}']);
  });

  it('uses the default when nothing matches or the rules failed to compile', () => {
    const expected = { decision: 'HOLD', reasonCodes: ['CARD_TESTING'], matchedRules: [] };

    expect(run([rule('a', {}, true, false)])).toMatchObject(expected);
    expect(
      evaluateRules({
        event,
        ruleset: { version: 'R', default: { decision: 'HOLD', reason: 'CARD_TESTING' }, rules: [] },
        compiled: null,
        facts: {},
      }),
    ).toMatchObject(expected);
  });

  it('lets the last match decide and keeps reasons in order with duplicates, dropping NONE', () => {
    const outcome = run([
      rule('a', { decision: 'DECLINE', reason: 'MULE_ACTIVITY', freeze: true }),
      rule('b', { reason: 'NONE' }),
      rule('c', { decision: 'HOLD', reason: 'MULE_ACTIVITY' }),
    ]);

    expect(outcome).toMatchObject({
      decision: 'HOLD',
      reasonCodes: ['MULE_ACTIVITY', 'MULE_ACTIVITY'],
      matchedRules: ['a', 'b', 'c'],
    });
    expect(run([rule('a'), rule('b')]).reasonCodes).toEqual(['NONE']);
  });

  it('stops only on a matching stop rule, and skips disabled rules', () => {
    const compiled = [rule('a', {}, true, false), rule('b'), rule('c', {}, true), rule('d')];

    expect(run(compiled).matchedRules).toEqual(['b', 'c']);
    expect(run(compiled, {}, 'c').matchedRules).toEqual(['b', 'd']);
  });

  it('reports freeze when any matched DECLINE rule freezes', () => {
    const freeze = rule('a', { decision: 'DECLINE', freeze: true });
    const decline = rule('b', { decision: 'DECLINE' });

    expect(run([freeze, decline]).freeze).toBe(true);
    expect(run([decline]).freeze).toBe(false);
  });
});

const when = (condition: string) =>
  compileText(`If ${condition}, then hold it with no fraud reason, and keep checking the rest.`)
    ?.when;

describe('compiler: wording conventions', () => {
  it.each([
    ['the amount is 5 or more', leaf('event.amount', 'gte', 5)],
    ['the amount is at least 5 Taka', leaf('event.amount', 'gte', 5)],
    ['the amount is 5 Taka or less', leaf('event.amount', 'lte', 5)],
    ['the amount is no more than 5', leaf('event.amount', 'lte', 5)],
    ['the amount is more than -5', leaf('event.amount', 'gt', -5)],
    ['the amount is less than 5', leaf('event.amount', 'lt', 5)],
    ['the memo is "Cash"', leaf('event.memo', 'eq', 'Cash')],
    ['the memo is not equal to "Cash"', leaf('event.memo', 'neq', 'Cash')],
    ['the memo is something other than "নগদ"', leaf('event.memo', 'neq', 'নগদ')],
    ['the memo is missing or null', leaf('event.memo', 'is_missing', null)],
    [
      'the merchant\'s country is one of: "BD", "IN"',
      leaf('event.merchant.country', 'in', ['BD', 'IN']),
    ],
    [
      'the merchant\'s country is none of these: "BD"',
      leaf('event.merchant.country', 'not_in', ['BD']),
    ],
    [
      'the memo contains any of these, ignoring case: "otp", "Prize" and "bKash"',
      leaf('event.memo', 'contains_any', ['otp', 'Prize', 'bKash']),
    ],
    [
      'the memo is one of an empty list of values, which is never true',
      leaf('event.memo', 'in', []),
    ],
    ['whether the payee is new equals the number 1', leaf('counterparty.is_new', 'eq', 1)],
    ['the amount equals the string "7000"', leaf('event.amount', 'eq', '7000')],
    ['it is sent by RTGS', leaf('event.rail', 'eq', 'RTGS')],
    [
      'the number of outgoing payments (transfers, MFS cash-outs, card payments or bill payments) from the same account in the 10 minutes before this one is 3 or more',
      leaf('f.out_count_10m', 'gte', 3),
    ],
    [
      'the number of outgoing payments (transfers, MFS cash-outs, card payments or bill payments) from the same account in the 12 minutes before this one is 3 or more',
      leaf('f.out_count_12m', 'gte', 3),
    ],
  ])('%s', (text, expected) => {
    expect(when(text)).toEqual(expected);
  });

  const a = 'the amount is at least 1';
  const b = 'the memo is "x"';
  const c = 'it is sent by NPSB';
  const A = leaf('event.amount', 'gte', 1);
  const B = leaf('event.memo', 'eq', 'x');
  const C = leaf('event.rail', 'eq', 'NPSB');

  it.each([
    [`both ${a} and ${b}`, { all: [A, B] }],
    [`either ${a} or ${b}`, { any: [A, B] }],
    [`all of these: ${a}, ${b}, and ${c}`, { all: [A, B, C] }],
    [`any one of these: ${a}, ${b}, or ${c}`, { any: [A, B, C] }],
    [`it is not the case that either ${a} or ${b}`, { not: { any: [A, B] } }],
    [
      `${a}, and either ${b} or it is not the case that ${c}`,
      { all: [A, { any: [B, { not: C }] }] },
    ],
    ['all of an empty list of conditions are met, which is always true', { all: [] }],
  ])('%s', (text, expected) => {
    expect(when(text)).toEqual(expected);
  });

  it.each([
    ['the customer is elderly', leaf('event.customer.segment', 'eq', 'ELDERLY')],
    ['the customer is aged 60 or more', leaf('event.customer.age_band', 'eq', '60+')],
    ['the payee is new', leaf('counterparty.is_new', 'eq', true)],
    ["it's a card payment", leaf('event.type', 'eq', 'CARD_TXN')],
    ['the card was used online', leaf('event.entry_mode', 'eq', 'ONLINE')],
    [
      'the card has made 3 or more payments of 100 Taka or less in the 10 minutes before this one',
      leaf('f.small_card_10m', 'gte', 3),
    ],
  ])('statement: %s', (text, expected) => {
    expect(when(text)).toEqual(expected);
  });

  it.each([
    `any one of these: ${a}, or ${b}, and ${c}`,
    `${a} and ${b} or ${c}`,
    'the moon is full',
    `${a}, and the moon is full`,
    'the amount is about 5',
  ])('refuses to guess: %s', (text) => {
    expect(when(text)).toBeUndefined();
  });

  const before = (minutes: number) => `in the ${String(minutes)} minutes before this one`;

  it.each([
    [`number of different MFS agents used by this account ${before(90)}`, 'f.agents_90m'],
    [`total amount of transfers and logins by this customer ${before(60)}`, 'f.cust_amt_60m'],
    [
      `number of transfers or MFS cash-outs of 10000 Taka or more on this device ${before(60)}`,
      'f.dev_big_60m',
    ],
    [`sum of transfers to new payees from this account ${before(90)}`, 'f.out_new_sum_90m'],
    [`largest card payment on this card ${before(120)}`, 'f.card_max_120m'],
    [`number of different accounts sending transfers to this payee ${before(15)}`, 'f.senders_15m'],
    [
      `number of different accounts sending transfers to this payee ${before(60)}, counting this one`,
      'f.senders_to_cp_60m',
    ],
  ])('names the feature for: %s', (words, fact) => {
    expect(when(`the ${words} is at least 2`)).toEqual(leaf(fact, 'gte', 2));
  });

  it('refuses "counting this one" for a feature that excludes the current event', () => {
    expect(
      when(
        `the number of card payments on this card ${before(10)}, counting this one, is 2 or more`,
      ),
    ).toBeUndefined();
  });

  it('requires a decision, a reason and a stop statement', () => {
    expect(compileText(`If ${a}, then hold it with no fraud reason.`)).toBeUndefined();
    expect(compileText(`If ${a}, then hold it, and keep checking the rest.`)).toBeUndefined();
  });

  it('fails the whole ruleset for one bad enabled rule, but ignores disabled ones', () => {
    const rules = (enabled: boolean): Ruleset => ({
      version: 'R',
      default: { decision: 'APPROVE', reason: 'NONE' },
      rules: [{ id: 'x', priority: 1, enabled, text: 'gibberish' }],
    });

    expect(compileRuleset(rules(true))).toEqual({ ok: false });
    expect(compileRuleset(rules(false))).toEqual({ ok: true, compiled: [] });
  });
});

describe('Night 0 rules', () => {
  const { deliveries } = JSON.parse(readFileSync('fixtures/Night_Watch_Night_0.json', 'utf8')) as {
    deliveries: { event: { config?: { rules: Ruleset }; rules?: Ruleset } }[];
  };
  // Rule Language §1.7 gives the compiled form.
  const ato02 = {
    id: 'R-ATO-02',
    when: {
      all: [
        leaf('f.mins_since_sim_swap', 'lte', 60),
        leaf('counterparty.is_new', 'eq', true),
        { any: [leaf('event.amount', 'gte', 50000), leaf('f.out_count_10m', 'gte', 1)] },
      ],
    },
    then: { decision: 'DECLINE', reason: 'ACCOUNT_TAKEOVER', freeze: true },
    stop: true,
  };
  const ato03 = {
    id: 'R-ATO-03',
    when: {
      all: [leaf('f.failed_logins_45m', 'gte', 2), leaf('f.mins_since_sim_swap', 'lte', 60)],
    },
    then: { decision: 'HOLD', reason: 'ACCOUNT_TAKEOVER', freeze: false },
    stop: false,
  };

  it('compiles both spoken wordings to the published rules', () => {
    expect(compileRuleset(deliveries[0]?.event.config?.rules as Ruleset)).toEqual({
      ok: true,
      compiled: [ato02],
    });
    const update = deliveries.find((d) => d.event.rules)?.event.rules as Ruleset;
    expect(compileRuleset(update)).toEqual({ ok: true, compiled: [ato02, ato03] });
  });
});
