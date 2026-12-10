import { describe, expect, it } from 'vitest';
import type { BankEvent } from '../../src/modules/events/schemas.js';
import { parseEvent } from '../../src/modules/events/validate.js';
import { builtinFact, eventField } from '../../src/modules/features/builtins.js';
import { computeFeature, featureNames } from '../../src/modules/features/compute.js';
import { calculateFacts, factsRead } from '../../src/modules/features/facts.js';
import type { Ruleset } from '../../src/modules/sessions/ruleset.js';
import { customer, ruleset } from '../support/events.js';

const T = Date.parse('2026-12-10T23:00:00+06:00');
const iso = (secondsBefore: number) =>
  new Date(T - secondsBefore * 1000 + 6 * 3600_000).toISOString().slice(0, 19) + '+06:00';

type Fields = Record<string, unknown>;

/** A valid, parsed event `secondsBefore` the reference time. */
function ev(type: string, secondsBefore = 0, over: Fields = {}, seq = 100_000 - secondsBefore) {
  const money = { account_id: 'A-1', amount: 500 };
  const fields: Record<string, Fields> = {
    TRANSFER: {
      ...money,
      rail: 'NPSB',
      device_id: 'D-1',
      geo: 'Dhaka',
      counterparty: { account_id: 'X-1', bank: 'B', name: 'N', first_seen: null },
    },
    MFS_CASHOUT: { ...money, agent_id: 'G-1', geo: 'Dhaka' },
    CARD_TXN: {
      ...money,
      card_id: 'K-1',
      merchant: { id: 'M', category: 'GROCERY', country: 'BD' },
      entry_mode: 'POS',
    },
    BILL_PAY: { ...money, biller_category: 'GAS' },
    SALARY_CREDIT: { ...money, source: 'S' },
    LOGIN: { device_id: 'D-1', geo: 'Dhaka', success: false },
    PASSWORD_RESET: { device_id: 'D-1', method: 'SMS_OTP' },
    DEVICE_CHANGE: { old_device_id: 'D-1', new_device_id: 'D-2' },
    SIM_SWAP: {},
    BENEFICIARY_ADD: { beneficiary: { account_id: 'X-1', bank: 'B', name: 'N' } },
    ANALYST_VERDICT: { ref_seq: 1, verdict: 'FRAUD' },
  };
  const parsed = parseEvent({
    session_id: 'S',
    seq,
    type,
    ts: iso(secondsBefore),
    received_at: iso(0),
    customer: { ...customer, id: 'C-1' },
    ...fields[type],
    ...over,
  });
  if (!parsed.ok) throw new Error(`bad test event ${type}: ${parsed.error}`);
  return parsed.event;
}

const otherPayee = { account_id: 'X-2', bank: 'B', name: 'N', first_seen: null };
const otherCustomer = { ...customer, id: 'C-2' };

type Key = 'account' | 'customer' | 'card' | 'device' | 'payee';
const differentKey: Record<Key, Fields> = {
  account: { account_id: 'A-2' },
  customer: { customer: otherCustomer },
  card: { card_id: 'K-2' },
  device: { device_id: 'D-2' },
  payee: { counterparty: otherPayee },
};

const OUT = ['TRANSFER', 'MFS_CASHOUT', 'CARD_TXN', 'BILL_PAY'];
const CARD = ['CARD_TXN'];
const CASH = ['MFS_CASHOUT'];
const TR = ['TRANSFER'];
const LOGIN = ['LOGIN'];

type Kind = 'count' | 'sum' | 'max' | 'distinct';
interface Windowed {
  name: string;
  types: string[];
  key: Key;
  window: number;
  kind: Kind;
  current?: boolean;
  /** Field that varies for distinct counts. */
  vary?: (n: number) => Fields;
  match?: Fields;
  noMatch?: Fields;
}

const byAgent = (n: number) => ({ agent_id: `G-${String(n)}` });
const byAccount = (n: number) => ({ account_id: `A-${String(n)}` });
const byCustomer = (n: number) => ({ customer: { ...customer, id: `C-${String(n)}` } });
const byDevice = (n: number) => ({ device_id: `D-${String(n)}` });

// Transcribed from Rule Language §2, independently of the implementation's table.
const windowed: Windowed[] = [
  {
    name: 'f.agents_90m',
    types: CASH,
    key: 'account',
    window: 90,
    kind: 'distinct',
    current: true,
    vary: byAgent,
  },
  { name: 'f.bills_20m', types: ['BILL_PAY'], key: 'account', window: 20, kind: 'count' },
  { name: 'f.card_30m', types: CARD, key: 'card', window: 30, kind: 'count' },
  { name: 'f.card_cnt_5m', types: CARD, key: 'card', window: 5, kind: 'count' },
  { name: 'f.card_count_10m', types: CARD, key: 'card', window: 10, kind: 'count' },
  { name: 'f.card_max_120m', types: CARD, key: 'card', window: 120, kind: 'max', current: true },
  { name: 'f.card_max_30m', types: CARD, key: 'card', window: 30, kind: 'max' },
  { name: 'f.card_txn_15m', types: CARD, key: 'card', window: 15, kind: 'count' },
  { name: 'f.cash_count_60m', types: CASH, key: 'customer', window: 60, kind: 'count' },
  { name: 'f.cash_max_45m', types: CASH, key: 'account', window: 45, kind: 'max' },
  { name: 'f.cashouts_10m', types: CASH, key: 'account', window: 10, kind: 'count' },
  {
    name: 'f.cp_senders_30m',
    types: TR,
    key: 'payee',
    window: 30,
    kind: 'distinct',
    current: true,
    vary: byAccount,
  },
  { name: 'f.cust_amt_60m', types: TR, key: 'customer', window: 60, kind: 'sum' },
  {
    name: 'f.dev_big_60m',
    types: TR,
    key: 'device',
    window: 60,
    kind: 'count',
    match: { amount: 10000 },
    noMatch: { amount: 9999 },
  },
  {
    name: 'f.dev_fail_30m',
    types: LOGIN,
    key: 'device',
    window: 30,
    kind: 'count',
    noMatch: { success: true },
  },
  {
    name: 'f.dev_people_60m',
    types: ['LOGIN', 'TRANSFER'],
    key: 'device',
    window: 60,
    kind: 'distinct',
    vary: byCustomer,
  },
  {
    name: 'f.devices_60m',
    types: LOGIN,
    key: 'customer',
    window: 60,
    kind: 'distinct',
    vary: byDevice,
  },
  {
    name: 'f.failed_25m',
    types: LOGIN,
    key: 'customer',
    window: 25,
    kind: 'count',
    noMatch: { success: true },
  },
  ...[20, 30, 45, 60].map((n): Windowed => ({
    name: `f.failed_logins_${String(n)}m`,
    types: LOGIN,
    key: 'customer',
    window: n,
    kind: 'count',
    noMatch: { success: true },
  })),
  { name: 'f.out_cnt_60m', types: OUT, key: 'account', window: 60, kind: 'count' },
  ...[10, 15, 20, 25, 30].map((n): Windowed => ({
    name: `f.out_count_${String(n)}m`,
    types: OUT,
    key: 'account',
    window: n,
    kind: 'count',
  })),
  {
    name: 'f.out_new_sum_90m',
    types: TR,
    key: 'account',
    window: 90,
    kind: 'sum',
    noMatch: { counterparty: { ...otherPayee, first_seen: '2026-01-01' } },
  },
  { name: 'f.out_sum_30m_inc', types: OUT, key: 'account', window: 30, kind: 'sum', current: true },
  ...[15, 30, 60, 90].map((n): Windowed => ({
    name: `f.out_sum_${String(n)}m`,
    types: OUT,
    key: 'account',
    window: n,
    kind: 'sum',
  })),
  { name: 'f.payers_60m', types: TR, key: 'payee', window: 60, kind: 'distinct', vary: byAccount },
  {
    name: 'f.senders_15m',
    types: TR,
    key: 'payee',
    window: 15,
    kind: 'distinct',
    current: true,
    vary: byAccount,
  },
  {
    name: 'f.senders_to_cp_60m',
    types: TR,
    key: 'payee',
    window: 60,
    kind: 'distinct',
    current: true,
    vary: byAccount,
  },
  {
    name: 'f.small_card_10m',
    types: CARD,
    key: 'card',
    window: 10,
    kind: 'count',
    match: { amount: 100 },
    noMatch: { amount: 101 },
  },
  { name: 'f.tr_max_60m', types: TR, key: 'account', window: 60, kind: 'max' },
];

// [name, counted types, extra match, excluded variant, value taken (null = minutes since)]
const latest: [string, string[], Key, Fields, Fields | null, string | null][] = [
  ['f.last_memo', TR, 'account', { memo: 'hello' }, null, 'hello'],
  ['f.last_out_memo', ['TRANSFER', 'MFS_CASHOUT'], 'account', { memo: 'hello' }, null, 'hello'],
  ['f.last_reset_method', ['PASSWORD_RESET'], 'customer', {}, null, 'SMS_OTP'],
  ['f.new_device', ['DEVICE_CHANGE'], 'customer', {}, null, 'D-2'],
  ['f.mins_since_device_change', ['DEVICE_CHANGE'], 'customer', {}, null, null],
  ['f.mins_since_fail', LOGIN, 'customer', { success: false }, { success: true }, null],
  ['f.mins_since_login', LOGIN, 'customer', { success: true }, { success: false }, null],
  ['f.mins_since_out', OUT, 'account', {}, null, null],
  ['f.mins_since_reset', ['PASSWORD_RESET'], 'customer', {}, null, null],
  ['f.mins_since_sim_swap', ['SIM_SWAP'], 'customer', {}, null, null],
];

it('covers all 49 feature keywords', () => {
  const tested = [...windowed.map((w) => w.name), ...latest.map(([name]) => name)];

  expect(tested).toHaveLength(49);
  expect([...featureNames].sort()).toEqual(tested.sort());
});

describe.each(windowed)('$name', (spec) => {
  const { name, types, key, window, kind } = spec;
  const type = types[0] as string;
  const past = (secondsBefore: number, n: number, over: Fields = {}) =>
    ev(type, secondsBefore, { amount: 100, ...spec.match, ...spec.vary?.(n), ...over });
  // The current event is of a counted type, with its own distinct value and amount 7.
  const current = ev(type, 0, { amount: 100, ...spec.match, ...spec.vary?.(9) });
  const own = (current as { amount?: number }).amount ?? 0;

  const value = (history: BankEvent[], event: BankEvent = current) =>
    computeFeature(name, history, event);

  /** Expected value for `n` qualifying past events of amount `each`. */
  const expected = (n: number) => {
    const included = spec.current ? 1 : 0;
    const each = (spec.match?.['amount'] as number | undefined) ?? 100;
    if (kind === 'count' || kind === 'distinct') return n + included;
    if (kind === 'sum') return n * each + included * own;
    return n + included === 0 ? null : each;
  };
  // LOGIN has no amount, so a transfer is the only event f.cust_amt_60m can add up.
  const edge = window * 60;

  it('has the right empty value and current-event inclusion', () => {
    expect(value([])).toBe(expected(0));
  });

  it('includes both ends of the window and nothing older', () => {
    expect(value([past(edge, 1)])).toBe(expected(1));
    expect(value([past(edge + 1, 1)])).toBe(expected(0));
    expect(value([past(0, 1)])).toBe(expected(1));
  });

  it('counts every listed event type and no other', () => {
    for (const listed of types) {
      const event = ev(listed, 60, { amount: 100, ...spec.match, ...spec.vary?.(1) });
      expect(value([event])).toBe(expected(1));
    }
    expect(value([ev('SIM_SWAP', 60)])).toBe(expected(0));
  });

  it('ignores a different key', () => {
    expect(value([past(60, 1, differentKey[key])])).toBe(expected(0));
  });

  if (spec.noMatch) {
    it('applies its filter', () => {
      expect(value([past(60, 1, spec.noMatch)])).toBe(expected(0));
    });
  }

  if (kind === 'distinct') {
    it('counts different values once', () => {
      expect(value([past(60, 1), past(50, 1), past(40, 2)])).toBe(expected(2));
    });
  }

  it('is missing when the current event has no value at the key', () => {
    const keyless = key === 'account' || key === 'card' || key === 'device' || key === 'payee';
    if (keyless) expect(value([past(60, 1)], ev('SIM_SWAP'))).toBeNull();
  });
});

describe.each(latest)('%s', (name, types, key, match, excluded, taken) => {
  const type = types[0] as string;
  const current = ev(type, 0, match);
  const probe =
    types.includes('LOGIN') || key === 'customer' ? ev('SIM_SWAP') : ev('SALARY_CREDIT');
  const value = (history: BankEvent[], event: BankEvent = probe) =>
    computeFeature(name, history, event);

  it('is missing with no earlier event, and never counts the current one', () => {
    expect(value([], current)).toBeNull();
  });

  it('reads each listed type, rounding minutes down', () => {
    for (const listed of types) {
      expect(value([ev(listed, 119, match)])).toBe(taken ?? 1);
    }
  });

  it('ignores other keys, types and filtered events', () => {
    expect(value([ev(type, 60, { ...match, ...differentKey[key] })])).toBeNull();
    expect(value([ev('ANALYST_VERDICT', 60)])).toBeNull();
    if (excluded) expect(value([ev(type, 60, excluded)])).toBeNull();
  });
});

// The table lists cash-outs for this feature, but a cash-out has no documented device_id.
it('f.dev_big_60m cannot count a cash-out, even one carrying an unlisted device_id', () => {
  const cashOut = ev('MFS_CASHOUT', 60, { amount: 20000, device_id: 'D-1' });

  expect(computeFeature('f.dev_big_60m', [cashOut], ev('TRANSFER'))).toBe(0);
});

it('includes the current event in exactly the features the table says do', () => {
  const inclusive = windowed.filter((spec) => spec.current).map((spec) => spec.name);

  expect(inclusive).toEqual([
    'f.agents_90m',
    'f.card_max_120m',
    'f.cp_senders_30m',
    'f.out_sum_30m_inc',
    'f.senders_15m',
    'f.senders_to_cp_60m',
  ]);
});

it('f.cust_amt_60m skips logins, even one carrying an unlisted amount', () => {
  const history = [ev('LOGIN', 60, { amount: 900 }), ev('TRANSFER', 30, { amount: 100 })];

  expect(computeFeature('f.cust_amt_60m', history, ev('TRANSFER'))).toBe(100);
});

describe('latest values', () => {
  it('takes the latest by seq, and is missing if that one has no memo', () => {
    const history = [ev('TRANSFER', 600, { memo: 'old' }), ev('TRANSFER', 60)];

    expect(computeFeature('f.last_memo', history, ev('SALARY_CREDIT'))).toBeNull();
  });

  it('measures from the latest matching event with no window limit', () => {
    const history = [ev('SIM_SWAP', 90_000), ev('SIM_SWAP', 7200)];

    expect(computeFeature('f.mins_since_sim_swap', history, ev('SIM_SWAP'))).toBe(120);
  });
});

describe('built-in facts', () => {
  const fact = (name: string, event: BankEvent, history: BankEvent[] = [], balance = 9000) =>
    builtinFact(name, { event, history, availableBalance: balance });
  const pay = (over: Fields = {}) => ev('TRANSFER', 0, over);
  const payee = (first_seen: string | null) => ({ counterparty: { ...otherPayee, first_seen } });

  it('gives money-out facts only on money-out events', () => {
    expect(fact('account.balance', pay())).toBe(9000);
    expect(fact('txn.hour', pay())).toBe(23);
    expect(fact('txn.geo_is_home', pay())).toBe(false);
    expect(fact('txn.geo_is_home', pay({ geo: 'Rajshahi' }))).toBe(true);
    expect(fact('txn.geo_is_home', ev('BILL_PAY'))).toBeNull();
    for (const name of ['account.balance', 'txn.hour', 'txn.amount_pct_of_monthly_avg']) {
      expect(fact(name, ev('SALARY_CREDIT'))).toBeNull();
    }
  });

  it('floors the percentage of the monthly average, treating 0 as 1', () => {
    expect(fact('txn.amount_pct_of_monthly_avg', pay({ amount: 1000 }))).toBe(3);
    const none = { customer: { ...customer, avg_monthly_out: 0 }, amount: 5 };
    expect(fact('txn.amount_pct_of_monthly_avg', pay(none))).toBe(500);
  });

  it('describes the payee on transfers only', () => {
    expect(fact('counterparty.is_new', pay())).toBe(true);
    expect(fact('counterparty.first_seen_days', pay())).toBeNull();
    expect(fact('counterparty.is_new', pay(payee('2026-12-01')))).toBe(false);
    expect(fact('counterparty.first_seen_days', pay(payee('2026-12-01')))).toBe(9);
    expect(fact('counterparty.is_new', ev('BILL_PAY'))).toBeNull();
    expect(fact('counterparty.confirmed_fraud', ev('BILL_PAY'))).toBeNull();
  });

  it('confirms a payee only through a FRAUD verdict on an earlier transfer to it', () => {
    const transfer = ev('TRANSFER', 600, {}, 2);
    const verdict = (verdictValue: string, ref = 2) =>
      ev('ANALYST_VERDICT', 300, { ref_seq: ref, verdict: verdictValue }, 3);

    expect(fact('counterparty.confirmed_fraud', pay(), [transfer])).toBe(false);
    expect(fact('counterparty.confirmed_fraud', pay(), [transfer, verdict('FRAUD')])).toBe(true);
    expect(fact('counterparty.confirmed_fraud', pay(), [transfer, verdict('LEGIT')])).toBe(false);
    expect(fact('counterparty.confirmed_fraud', pay(), [transfer, verdict('FRAUD', 99)])).toBe(
      false,
    );
    expect(
      fact('counterparty.confirmed_fraud', pay({ counterparty: otherPayee }), [
        transfer,
        verdict('FRAUD'),
      ]),
    ).toBe(false);
  });

  it('measures whole minutes since this customer last added this payee', () => {
    const name = 'counterparty.mins_since_beneficiary_add';

    expect(fact(name, pay())).toBeNull();
    expect(fact(name, pay(), [ev('BENEFICIARY_ADD', 900), ev('BENEFICIARY_ADD', 179)])).toBe(2);
    expect(fact(name, pay(), [ev('BENEFICIARY_ADD', 60, { customer: otherCustomer })])).toBeNull();
    expect(fact(name, pay({ counterparty: otherPayee }), [ev('BENEFICIARY_ADD', 60)])).toBeNull();
  });

  it('reads listed event fields; anything else is missing', () => {
    const event = pay({ memo: '' });

    expect(eventField(event, 'event.amount')).toBe(500);
    expect(eventField(event, 'event.customer.segment')).toBe('SALARIED');
    expect(eventField(event, 'event.memo')).toBe('');
    expect(eventField(event, 'event.counterparty.first_seen')).toBeNull();
    expect(eventField(event, 'event.merchant.country')).toBeNull();
    expect(eventField(event, 'event.received_at')).toBeNull();
    expect(eventField(event, 'event.constructor')).toBeNull();
  });
});

describe('facts selection', () => {
  const leaf = (fact: string) => ({ fact, op: 'gte', value: 1 });
  const rules: Ruleset = {
    ...(ruleset('R') as Ruleset),
    rules: ['on', 'off'].map((id) => ({ id, priority: 1, enabled: id === 'on', text: '' })),
  };
  const compiled = [
    {
      id: 'on',
      when: {
        all: [
          leaf('f.bills_20m'),
          { not: { any: [leaf('txn.hour'), leaf('event.amount'), leaf('f.risk_score')] } },
        ],
      },
    },
    { id: 'off', when: leaf('f.card_30m') },
  ];

  it('lists keyword facts read by enabled rules, without event fields or unknown names', () => {
    expect(factsRead(rules, compiled)).toEqual(['f.bills_20m', 'txn.hour']);
    expect(factsRead(rules, null)).toEqual([]);
  });

  it('reports a missing value as null', () => {
    const context = { event: ev('TRANSFER'), history: [], availableBalance: 1 };

    expect(calculateFacts(['f.card_30m', 'f.bills_20m'], context)).toEqual({
      'f.card_30m': null,
      'f.bills_20m': 0,
    });
  });
});
