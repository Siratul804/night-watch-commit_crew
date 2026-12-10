import type { BankEvent, MoneyOutEvent } from '../events/schemas.js';
import { type FactValue, minutesBetween, valueAt } from './compute.js';

export interface FactContext {
  event: BankEvent;
  /** Events processed before this one, in ascending seq order. */
  history: readonly BankEvent[];
  /** Available balance of the event's account just before it. */
  availableBalance: number;
}

type Transfer = Extract<BankEvent, { type: 'TRANSFER' }>;

const isMoneyOut = (event: BankEvent): event is MoneyOutEvent =>
  ['TRANSFER', 'MFS_CASHOUT', 'CARD_TXN', 'BILL_PAY'].includes(event.type);

type Builtin = (context: FactContext) => FactValue;

const moneyOut =
  (read: (event: MoneyOutEvent, context: FactContext) => FactValue): Builtin =>
  (context) =>
    isMoneyOut(context.event) ? read(context.event, context) : null;

const onTransfer =
  (read: (event: Transfer, context: FactContext) => FactValue): Builtin =>
  (context) =>
    context.event.type === 'TRANSFER' ? read(context.event, context) : null;

const calendarDay = (date: string) => Date.parse(`${date.slice(0, 10)}T00:00:00Z`) / 86_400_000;

const builtins: Record<string, Builtin> = {
  'account.balance': moneyOut((_event, { availableBalance }) => availableBalance),
  // Timestamps are always +06:00, so these characters are the Dhaka hour.
  'txn.hour': moneyOut((event) => Number(event.ts.slice(11, 13))),
  'txn.geo_is_home': moneyOut((event) => {
    const geo = valueAt(event, 'geo');
    return geo === null ? null : geo === event.customer.home_geo;
  }),
  'txn.amount_pct_of_monthly_avg': moneyOut((event) =>
    Math.floor((event.amount * 100) / Math.max(1, event.customer.avg_monthly_out)),
  ),
  'counterparty.is_new': onTransfer((event) => event.counterparty.first_seen === null),
  'counterparty.first_seen_days': onTransfer((event) => {
    const { first_seen: firstSeen } = event.counterparty;
    return firstSeen === null ? null : calendarDay(event.ts) - calendarDay(firstSeen);
  }),
  // UNRESOLVED U4: false (not missing) without a verdict. U13: the transfer must be in history.
  'counterparty.confirmed_fraud': onTransfer((event, { history }) => {
    const payee = event.counterparty.account_id;
    return history.some(
      (verdict) =>
        verdict.type === 'ANALYST_VERDICT' &&
        verdict.verdict === 'FRAUD' &&
        history.some(
          (past) =>
            past.type === 'TRANSFER' &&
            past.seq === verdict.ref_seq &&
            past.seq < verdict.seq &&
            past.counterparty.account_id === payee,
        ),
    );
  }),
  'counterparty.mins_since_beneficiary_add': onTransfer((event, { history }) => {
    const added = history.findLast(
      (past) =>
        past.type === 'BENEFICIARY_ADD' &&
        past.customer.id === event.customer.id &&
        past.beneficiary.account_id === event.counterparty.account_id,
    );
    return added ? minutesBetween(added, event) : null;
  }),
};

export const isBuiltin = (name: string): boolean => Object.hasOwn(builtins, name);

export const builtinFact = (name: string, context: FactContext): FactValue =>
  isBuiltin(name) ? (builtins[name]?.(context) ?? null) : null;

const eventPaths = new Set(
  [
    'type amount account_id geo device_id rail memo agent_id card_id entry_mode biller_category',
    'source source_country success old_device_id new_device_id method ref_seq verdict',
    'customer.id customer.segment customer.age_band customer.account_age_days',
    'customer.last_active_days customer.avg_monthly_out customer.home_geo',
    'counterparty.account_id counterparty.bank counterparty.name counterparty.first_seen',
    'merchant.id merchant.category merchant.country',
    'beneficiary.account_id beneficiary.bank beneficiary.name',
  ]
    .join(' ')
    .split(' '),
);

/** An `event.<path>` keyword of the current event; anything not in the table is missing. */
export function eventField(event: BankEvent, name: string): FactValue {
  const path = name.slice('event.'.length);
  return name.startsWith('event.') && eventPaths.has(path) ? valueAt(event, path) : null;
}
