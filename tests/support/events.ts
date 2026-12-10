export const ACK = { decision: 'ACK', reason_codes: ['NONE'], matched_rules: [], actions: [] };

export const ts = '2026-12-10T22:30:00+06:00';

export const customer = {
  id: 'C-113',
  segment: 'SALARIED',
  age_band: '26-35',
  account_age_days: 1460,
  last_active_days: 1,
  avg_monthly_out: 30000,
  home_geo: 'Rajshahi',
};

export function ruleset(version: string) {
  return {
    version,
    default: { decision: 'APPROVE', reason: 'NONE' },
    rules: [{ id: 'R-1', priority: 10, enabled: true, text: `rule text of ${version}` }],
  };
}

export function envelope(sessionId: string, seq: number, type: string) {
  return { session_id: sessionId, seq, type, ts, received_at: ts };
}

export function sessionStart(sessionId: string, balance = 80000, version = 'R-1') {
  return {
    ...envelope(sessionId, 1, 'SESSION_START'),
    config: {
      night_start: ts,
      night_end: '2026-12-11T04:00:00+06:00',
      hold_capacity_per_hour: 5,
      gap_timeout_ms: 1500,
      accounts: [{ account_id: 'A-113', customer_id: 'C-113', balance }],
      rules: ruleset(version),
    },
  };
}

export function nonMoneyEvents(sessionId: string) {
  const head = (seq: number, type: string) => envelope(sessionId, seq, type);
  return [
    { ...head(2, 'LOGIN'), customer, device_id: 'D-1', geo: 'Dhaka', success: false },
    { ...head(3, 'SIM_SWAP'), customer },
    { ...head(4, 'DEVICE_CHANGE'), customer, old_device_id: 'D-1', new_device_id: 'D-2' },
    { ...head(5, 'PASSWORD_RESET'), customer, device_id: 'D-2', method: 'SMS_OTP' },
    {
      ...head(6, 'BENEFICIARY_ADD'),
      customer,
      beneficiary: { account_id: 'X-1', bank: 'Eastern Bank', name: 'Payee' },
    },
    { ...head(7, 'ANALYST_VERDICT'), ref_seq: 2, verdict: 'LEGIT' },
    { ...head(8, 'SESSION_END') },
  ];
}

export function moneyIn(sessionId: string, seq: number, amount: number, account = 'A-113') {
  return {
    ...envelope(sessionId, seq, 'SALARY_CREDIT'),
    customer,
    account_id: account,
    amount,
    source: 'Employer',
  };
}

export function transfer(
  sessionId: string,
  seq: number,
  amount: number,
  options: { rail?: string; to?: string; from?: string; at?: string } = {},
) {
  const { rail = 'NPSB', to = 'X-771', from = 'A-113', at = ts } = options;
  return {
    ...envelope(sessionId, seq, 'TRANSFER'),
    ts: at,
    customer,
    account_id: from,
    amount,
    rail,
    device_id: 'D-1',
    geo: 'Dhaka',
    counterparty: { account_id: to, bank: 'Eastern Bank', name: 'Payee', first_seen: null },
  };
}

export function otherMoneyEvents(sessionId: string) {
  const base = (seq: number, type: string) => ({
    ...envelope(sessionId, seq, type),
    customer,
    account_id: 'A-113',
    amount: 100,
  });
  return [
    { ...base(2, 'MFS_CASHOUT'), agent_id: 'G-1', geo: 'Dhaka', memo: null },
    {
      ...base(3, 'CARD_TXN'),
      card_id: 'K-1',
      merchant: { id: 'M-1', category: 'GROCERY', country: 'BD' },
      entry_mode: 'POS',
    },
    { ...base(4, 'BILL_PAY'), biller_category: 'ELECTRICITY' },
    { ...base(5, 'REMITTANCE_IN'), source_country: 'MY' },
  ];
}
