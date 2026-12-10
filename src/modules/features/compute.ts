import type { BankEvent } from '../events/schemas.js';

/** Every feature of Rule Language §2, as data. Pure functions: history in, value out. */

type Type = BankEvent['type'];
type Key = 'account_id' | 'customer.id' | 'card_id' | 'device_id' | 'counterparty.account_id';
export type FactValue = string | number | boolean | null;

interface Source {
  types: Type[];
  key: Key;
  filter?: (event: BankEvent) => boolean;
}

type Feature = Source &
  (
    | { kind: 'count'; window: number; current?: boolean }
    | { kind: 'sum' | 'max'; window: number; current?: boolean }
    | { kind: 'distinct'; window: number; current?: boolean; of: string }
    | { kind: 'latest'; of: string }
    | { kind: 'minutesSince' }
  );

/** The value at a dotted path, or null if absent. Only own properties are read. */
export function valueAt(event: object, path: string): FactValue {
  let value: unknown = event;
  for (const part of path.split('.')) {
    if (typeof value !== 'object' || value === null || !Object.hasOwn(value, part)) return null;
    value = (value as Record<string, unknown>)[part];
  }
  return ['string', 'number', 'boolean'].includes(typeof value) ? (value as FactValue) : null;
}

export const minutesBetween = (earlier: BankEvent, later: BankEvent): number =>
  Math.floor((Date.parse(later.ts) - Date.parse(earlier.ts)) / 60_000);

const OUT: Type[] = ['TRANSFER', 'MFS_CASHOUT', 'CARD_TXN', 'BILL_PAY'];
const CARD: Type[] = ['CARD_TXN'];
const CASH: Type[] = ['MFS_CASHOUT'];
const TRANSFER: Type[] = ['TRANSFER'];
const LOGIN: Type[] = ['LOGIN'];

const failed = (event: BankEvent) => valueAt(event, 'success') === false;
const succeeded = (event: BankEvent) => valueAt(event, 'success') === true;
const amountOf = (event: BankEvent) => {
  const amount = valueAt(event, 'amount');
  return typeof amount === 'number' ? amount : null;
};

const count = (types: Type[], key: Key, window: number, filter?: Source['filter']): Feature => ({
  kind: 'count',
  types,
  key,
  window,
  ...(filter && { filter }),
});
const sum = (types: Type[], key: Key, window: number): Feature => ({
  kind: 'sum',
  types,
  key,
  window,
});
const max = (types: Type[], key: Key, window: number): Feature => ({
  kind: 'max',
  types,
  key,
  window,
});
const distinct = (types: Type[], key: Key, window: number, of: string): Feature => ({
  kind: 'distinct',
  types,
  key,
  window,
  of,
});
const latest = (types: Type[], key: Key, of: string): Feature => ({
  kind: 'latest',
  types,
  key,
  of,
});
const since = (types: Type[], key: Key, filter?: Source['filter']): Feature => ({
  kind: 'minutesSince',
  types,
  key,
  ...(filter && { filter }),
});
const andCurrent = (feature: Feature): Feature => ({ ...feature, current: true }) as Feature;

/** One feature per listed window: no other window is defined. */
const windows = (prefix: string, sizes: number[], make: (window: number) => Feature) =>
  Object.fromEntries(sizes.map((n) => [`${prefix}_${String(n)}m`, make(n)]));

const features: Record<string, Feature> = {
  'f.agents_90m': andCurrent(distinct(CASH, 'account_id', 90, 'agent_id')),
  'f.bills_20m': count(['BILL_PAY'], 'account_id', 20),
  'f.card_30m': count(CARD, 'card_id', 30),
  'f.card_cnt_5m': count(CARD, 'card_id', 5),
  'f.card_count_10m': count(CARD, 'card_id', 10),
  'f.card_max_120m': andCurrent(max(CARD, 'card_id', 120)),
  'f.card_max_30m': max(CARD, 'card_id', 30),
  'f.card_txn_15m': count(CARD, 'card_id', 15),
  'f.cash_count_60m': count(CASH, 'customer.id', 60),
  'f.cash_max_45m': max(CASH, 'account_id', 45),
  'f.cashouts_10m': count(CASH, 'account_id', 10),
  'f.cp_senders_30m': andCurrent(distinct(TRANSFER, 'counterparty.account_id', 30, 'account_id')),
  'f.cust_amt_60m': sum(['TRANSFER', 'LOGIN'], 'customer.id', 60),
  'f.dev_big_60m': count(
    ['TRANSFER', 'MFS_CASHOUT'],
    'device_id',
    60,
    (event) => (amountOf(event) ?? 0) >= 10000,
  ),
  'f.dev_fail_30m': count(LOGIN, 'device_id', 30, failed),
  'f.dev_people_60m': distinct(['LOGIN', 'TRANSFER'], 'device_id', 60, 'customer.id'),
  'f.devices_60m': distinct(LOGIN, 'customer.id', 60, 'device_id'),
  'f.failed_25m': count(LOGIN, 'customer.id', 25, failed),
  ...windows('f.failed_logins', [20, 30, 45, 60], (n) => count(LOGIN, 'customer.id', n, failed)),
  'f.last_memo': latest(TRANSFER, 'account_id', 'memo'),
  'f.last_out_memo': latest(['TRANSFER', 'MFS_CASHOUT'], 'account_id', 'memo'),
  'f.last_reset_method': latest(['PASSWORD_RESET'], 'customer.id', 'method'),
  'f.mins_since_device_change': since(['DEVICE_CHANGE'], 'customer.id'),
  'f.mins_since_fail': since(LOGIN, 'customer.id', failed),
  'f.mins_since_login': since(LOGIN, 'customer.id', succeeded),
  'f.mins_since_out': since(OUT, 'account_id'),
  'f.mins_since_reset': since(['PASSWORD_RESET'], 'customer.id'),
  'f.mins_since_sim_swap': since(['SIM_SWAP'], 'customer.id'),
  'f.new_device': latest(['DEVICE_CHANGE'], 'customer.id', 'new_device_id'),
  'f.out_cnt_60m': count(OUT, 'account_id', 60),
  ...windows('f.out_count', [10, 15, 20, 25, 30], (n) => count(OUT, 'account_id', n)),
  'f.out_new_sum_90m': {
    ...sum(TRANSFER, 'account_id', 90),
    filter: (event) => valueAt(event, 'counterparty.first_seen') === null,
  },
  'f.out_sum_30m_inc': andCurrent(sum(OUT, 'account_id', 30)),
  ...windows('f.out_sum', [15, 30, 60, 90], (n) => sum(OUT, 'account_id', n)),
  'f.payers_60m': distinct(TRANSFER, 'counterparty.account_id', 60, 'account_id'),
  'f.senders_15m': andCurrent(distinct(TRANSFER, 'counterparty.account_id', 15, 'account_id')),
  'f.senders_to_cp_60m': andCurrent(
    distinct(TRANSFER, 'counterparty.account_id', 60, 'account_id'),
  ),
  'f.small_card_10m': count(CARD, 'card_id', 10, (event) => (amountOf(event) ?? 101) <= 100),
  'f.tr_max_60m': max(TRANSFER, 'account_id', 60),
};

export const featureNames: readonly string[] = Object.keys(features);

export const isFeature = (name: string): boolean => Object.hasOwn(features, name);

/**
 * @param history events processed before the current one, in ascending seq order.
 * @returns null when the feature is missing, including for names the table does not define.
 */
export function computeFeature(
  name: string,
  history: readonly BankEvent[],
  current: BankEvent,
): FactValue {
  const feature = isFeature(name) ? features[name] : undefined;
  if (!feature) return null;

  const keyValue = valueAt(current, feature.key);
  if (keyValue === null) return null;

  const qualifies = (event: BankEvent) =>
    feature.types.includes(event.type) &&
    valueAt(event, feature.key) === keyValue &&
    (feature.filter?.(event) ?? true);

  if (feature.kind === 'latest' || feature.kind === 'minutesSince') {
    const last = history.findLast(qualifies);
    if (!last) return null;
    return feature.kind === 'latest' ? valueAt(last, feature.of) : minutesBetween(last, current);
  }

  const to = Date.parse(current.ts);
  const from = to - feature.window * 60_000;
  const counted = history.filter((event) => {
    const at = Date.parse(event.ts);
    return at >= from && at <= to && qualifies(event);
  });
  // UNRESOLVED U7: "qualifies" = counted type, a value at the key, passes the filter.
  if (feature.current && qualifies(current)) counted.push(current);

  if (feature.kind === 'count') return counted.length;
  if (feature.kind === 'distinct') {
    const values = counted.map((event) => valueAt(event, feature.of));
    return new Set(values.filter((value) => value !== null)).size;
  }
  const amounts = counted.map(amountOf).filter((amount) => amount !== null);
  if (feature.kind === 'sum') return amounts.reduce((total, amount) => total + amount, 0);
  return amounts.length ? amounts.reduce((a, b) => Math.max(a, b)) : null;
}
