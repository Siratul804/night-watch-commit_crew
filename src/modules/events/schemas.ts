import { z } from 'zod';
import { rulesetSchema } from '../sessions/ruleset.js';

const timestamp = z.iso.datetime({ offset: true, precision: 0 }).endsWith('+06:00');
const count = z.int().nonnegative();

const envelope = {
  session_id: z.string(),
  seq: z.int().positive(),
  ts: timestamp,
  received_at: timestamp,
};

const customer = z.object({
  id: z.string(),
  segment: z.enum(['STUDENT', 'SALARIED', 'BUSINESS', 'ELDERLY', 'EXPAT_FAMILY', 'GENERAL']),
  age_band: z.enum(['18-25', '26-35', '36-45', '46-59', '60+']),
  account_age_days: count,
  last_active_days: count,
  avg_monthly_out: count,
  home_geo: z.string(),
});

const account = z.object({ account_id: z.string(), customer_id: z.string(), balance: count });

const config = z.object({
  night_start: timestamp,
  night_end: timestamp,
  hold_capacity_per_hour: count,
  gap_timeout_ms: count,
  accounts: z
    .array(account)
    .refine((list) => new Set(list.map((item) => item.account_id)).size === list.length),
  rules: rulesetSchema,
});

const base = z.object(envelope);

const amount = z.int().positive();
const moneyShape = { customer, account_id: z.string(), amount };
const memo = z.string().nullable().optional();

const moneySchemas = {
  TRANSFER: base
    .extend({
      type: z.literal('TRANSFER'),
      ...moneyShape,
      rail: z.enum(['NPSB', 'BEFTN', 'RTGS', 'INTERNAL']),
      device_id: z.string(),
      geo: z.string(),
      counterparty: z.object({
        account_id: z.string(),
        bank: z.string(),
        name: z.string(),
        first_seen: z.iso.date().nullable(),
      }),
      memo,
    })
    // An INTERNAL transfer goes to another account.
    .refine((e) => e.rail !== 'INTERNAL' || e.counterparty.account_id !== e.account_id, {
      path: ['counterparty', 'account_id'],
    }),
  MFS_CASHOUT: base.extend({
    type: z.literal('MFS_CASHOUT'),
    ...moneyShape,
    agent_id: z.string(),
    geo: z.string(),
    memo,
  }),
  CARD_TXN: base.extend({
    type: z.literal('CARD_TXN'),
    ...moneyShape,
    card_id: z.string(),
    merchant: z.object({ id: z.string(), category: z.string(), country: z.string() }),
    entry_mode: z.enum(['ONLINE', 'POS']),
  }),
  BILL_PAY: base.extend({
    type: z.literal('BILL_PAY'),
    ...moneyShape,
    biller_category: z.string(),
  }),
  SALARY_CREDIT: base.extend({
    type: z.literal('SALARY_CREDIT'),
    ...moneyShape,
    source: z.string(),
  }),
  REMITTANCE_IN: base.extend({
    type: z.literal('REMITTANCE_IN'),
    ...moneyShape,
    source_country: z.string(),
  }),
};

export const eventSchemas = {
  ...moneySchemas,
  SESSION_START: base.extend({ type: z.literal('SESSION_START'), seq: z.literal(1), config }),
  SESSION_END: base.extend({ type: z.literal('SESSION_END') }),
  RULES_UPDATE: base.extend({ type: z.literal('RULES_UPDATE'), rules: rulesetSchema }),
  LOGIN: base.extend({
    type: z.literal('LOGIN'),
    customer,
    device_id: z.string(),
    geo: z.string(),
    success: z.boolean(),
  }),
  SIM_SWAP: base.extend({ type: z.literal('SIM_SWAP'), customer }),
  DEVICE_CHANGE: base.extend({
    type: z.literal('DEVICE_CHANGE'),
    customer,
    old_device_id: z.string(),
    new_device_id: z.string(),
  }),
  PASSWORD_RESET: base.extend({
    type: z.literal('PASSWORD_RESET'),
    customer,
    device_id: z.string(),
    method: z.string(),
  }),
  BENEFICIARY_ADD: base.extend({
    type: z.literal('BENEFICIARY_ADD'),
    customer,
    beneficiary: z.object({ account_id: z.string(), bank: z.string(), name: z.string() }),
  }),
  ANALYST_VERDICT: base.extend({
    type: z.literal('ANALYST_VERDICT'),
    ref_seq: z.int(),
    verdict: z.enum(['FRAUD', 'LEGIT']),
  }),
};

export type BankEvent = z.infer<(typeof eventSchemas)[keyof typeof eventSchemas]>;
export type SessionStart = z.infer<typeof eventSchemas.SESSION_START>;
export type SessionEvent = Exclude<BankEvent, SessionStart>;

export type MoneyEvent = z.infer<(typeof moneySchemas)[keyof typeof moneySchemas]>;
export type MoneyInEvent = Extract<MoneyEvent, { type: 'SALARY_CREDIT' | 'REMITTANCE_IN' }>;
export type MoneyOutEvent = Exclude<MoneyEvent, MoneyInEvent>;

export const isMoneyEvent = (event: BankEvent): event is MoneyEvent =>
  Object.hasOwn(moneySchemas, event.type);
