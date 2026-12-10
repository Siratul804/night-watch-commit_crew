/**
 * How the desk names facts. Patterns apply to normalized text: lower case, quoted strings replaced
 * by §n§, and the four-kinds list of outgoing payments reduced to "outgoing payment(s)".
 */

/** Facts named as a subject, followed by a comparison ("the amount is at least 5"). */
export const subjects: [string, string][] = [
  ['(?:the )?(?:transaction |payment |transfer )?amount', 'event.amount'],
  ["(?:the )?(?:transfer's |cash-out's )?memo", 'event.memo'],
  ['(?:the )?(?:transfer )?rail', 'event.rail'],
  ["(?:the )?payee's account", 'event.counterparty.account_id'],
  ["(?:the )?payee's bank", 'event.counterparty.bank'],
  ["(?:the )?payee's name", 'event.counterparty.name'],
  ["(?:the )?merchant's category", 'event.merchant.category'],
  ["(?:the )?merchant's country", 'event.merchant.country'],
  ['(?:the )?merchant', 'event.merchant.id'],
  ['(?:the )?biller category', 'event.biller_category'],
  ['(?:the )?(?:mfs )?agent', 'event.agent_id'],
  ['(?:the )?card used', 'event.card_id'],
  ['(?:the )?device used', 'event.device_id'],
  [
    '(?:the )?place (?:of|where) (?:this|the) (?:event|payment|transaction)(?: was made)?',
    'event.geo',
  ],
  ["(?:the )?customer's segment", 'event.customer.segment'],
  ["(?:the )?customer's age band", 'event.customer.age_band'],
  ["(?:the )?customer's account age(?: in days)?", 'event.customer.account_age_days'],
  [
    '(?:the )?(?:number of )?days since the customer was last active(?: before tonight)?',
    'event.customer.last_active_days',
  ],
  ["(?:the )?customer's average monthly outgoing amount", 'event.customer.avg_monthly_out'],
  ["(?:the )?customer's (?:home|usual city or district)", 'event.customer.home_geo'],
  [
    '(?:the )?(?:available )?(?:account )?balance(?: before this (?:event|one|payment))?',
    'account.balance',
  ],
  ['(?:the )?hour(?: of day)?(?: in dhaka)?', 'txn.hour'],
  [
    "whether (?:this|the) (?:event|payment|transaction) (?:is|was) made (?:at|in) the customer's home(?: place)?",
    'txn.geo_is_home',
  ],
  [
    "(?:the )?amount as a percentage of (?:the customer's )?average monthly outgoing(?: amount)?",
    'txn.amount_pct_of_monthly_avg',
  ],
  ['whether the payee is new', 'counterparty.is_new'],
  [
    '(?:the )?(?:number of )?days since (?:the customer|this customer) first paid this payee',
    'counterparty.first_seen_days',
  ],
  [
    'whether (?:the analysts have confirmed this payee|this payee (?:is|has been) confirmed) as a fraudster',
    'counterparty.confirmed_fraud',
  ],
  [
    '(?:the )?(?:number of )?(?:whole |full )?minutes since (?:the|this) customer (?:last )?added this payee as a beneficiary',
    'counterparty.mins_since_beneficiary_add',
  ],
  ...(
    [
      ['sim swap', 'sim_swap'],
      ['password reset', 'reset'],
      ['device change', 'device_change'],
      ['failed login', 'fail'],
      ['successful login', 'login'],
      ['outgoing payment', 'out'],
    ] as const
  ).map(([words, name]): [string, string] => [
    `(?:the )?(?:number of )?(?:whole )?minutes since (?:the |this )?(?:customer's |account's )?(?:latest |last )?${words}`,
    `f.mins_since_${name}`,
  ]),
  [
    '(?:the )?memo (?:of|on) the latest earlier transfer or mfs cash-out(?: from (?:the same|this) account)?',
    'f.last_out_memo',
  ],
  [
    '(?:the )?memo (?:of|on) the latest earlier transfer(?: from (?:the same|this) account)?',
    'f.last_memo',
  ],
  ["(?:the )?method of the (?:customer's )?latest password reset", 'f.last_reset_method'],
  ["(?:the )?new device (?:of|from) the (?:customer's )?latest device change", 'f.new_device'],
  ["(?:the )?(?:customer's )?risk score", 'risk_score'],
];

/** "N minutes ago" wordings, where the comparison sits inside the phrase. */
export const agoEvents: [string, string][] = [
  ['sim (?:was swapped|swap was)', 'f.mins_since_sim_swap'],
  ['password (?:was reset|reset was)', 'f.mins_since_reset'],
  ['device (?:was changed|change was)', 'f.mins_since_device_change'],
];

interface Windowed {
  /** Regex for what is measured and over which key. */
  words: string;
  /** Window → feature. Windows not listed are undefined features, which read as missing. */
  names: Record<number, string>;
  stem: string;
  /** Features used when the text says the current event counts. */
  inclusive?: Record<number, string>;
}

const same = (key: string) => `(?:from|of|on|by|to|for) (?:the same|this) ${key}`;
const named = (stem: string, windows: number[]): Record<number, string> =>
  Object.fromEntries(windows.map((n) => [n, `${stem}_${String(n)}m`]));

export const windowed: Windowed[] = [
  {
    words: `number of (?:earlier )?outgoing payments? ${same('account')}`,
    stem: 'f.out_count',
    names: { ...named('f.out_count', [10, 15, 20, 25, 30]), 60: 'f.out_cnt_60m' },
  },
  {
    words: `(?:total amount|sum) of (?:earlier )?outgoing payments? ${same('account')}`,
    stem: 'f.out_sum',
    inclusive: { 30: 'f.out_sum_30m_inc' },
    names: named('f.out_sum', [15, 30, 60, 90]),
  },
  {
    words: `number of (?:earlier )?card payments ${same('card')}`,
    stem: 'f.card_count',
    names: { 5: 'f.card_cnt_5m', 10: 'f.card_count_10m', 15: 'f.card_txn_15m', 30: 'f.card_30m' },
  },
  {
    words: `largest card payment ${same('card')}`,
    stem: 'f.card_max',
    names: { 30: 'f.card_max_30m', 120: 'f.card_max_120m' },
    inclusive: { 120: 'f.card_max_120m' },
  },
  {
    words: `number of (?:earlier )?card payments of 100 taka or less ${same('card')}`,
    stem: 'f.small_card',
    names: { 10: 'f.small_card_10m' },
  },
  {
    words: `number of (?:earlier )?bill payments ${same('account')}`,
    stem: 'f.bills',
    names: { 20: 'f.bills_20m' },
  },
  {
    words: `number of (?:earlier )?mfs cash-outs ${same('account')}`,
    stem: 'f.cashouts',
    names: { 10: 'f.cashouts_10m' },
  },
  {
    words: `number of (?:earlier )?mfs cash-outs ${same('customer')}`,
    stem: 'f.cash_count',
    names: { 60: 'f.cash_count_60m' },
  },
  {
    words: `largest mfs cash-out ${same('account')}`,
    stem: 'f.cash_max',
    names: { 45: 'f.cash_max_45m' },
  },
  { words: `largest transfer ${same('account')}`, stem: 'f.tr_max', names: { 60: 'f.tr_max_60m' } },
  {
    words: `number of (?:earlier )?failed logins ${same('customer')}`,
    stem: 'f.failed_logins',
    names: { ...named('f.failed_logins', [20, 30, 45, 60]), 25: 'f.failed_25m' },
  },
  {
    words: `number of (?:earlier )?failed logins ${same('device')}`,
    stem: 'f.dev_fail',
    names: { 30: 'f.dev_fail_30m' },
  },
  {
    words: `number of different devices (?:used to log in )?${same('customer')}`,
    stem: 'f.devices',
    names: { 60: 'f.devices_60m' },
  },
  {
    words: `number of different customers (?:seen )?on (?:the same|this) device`,
    stem: 'f.dev_people',
    names: { 60: 'f.dev_people_60m' },
  },
  {
    words: `number of different accounts (?:that )?(?:sent|sending) transfers to (?:the same|this) payee`,
    stem: 'f.payers',
    names: { 15: 'f.senders_15m', 30: 'f.cp_senders_30m', 60: 'f.payers_60m' },
    inclusive: { 15: 'f.senders_15m', 30: 'f.cp_senders_30m', 60: 'f.senders_to_cp_60m' },
  },
  {
    words: `number of different mfs agents (?:used )?${same('account')}`,
    stem: 'f.agents',
    names: { 90: 'f.agents_90m' },
    inclusive: { 90: 'f.agents_90m' },
  },
  {
    words: `(?:total amount|sum) of (?:earlier )?transfers (?:and|or) logins ${same('customer')}`,
    stem: 'f.cust_amt',
    names: { 60: 'f.cust_amt_60m' },
  },
  {
    words: `number of (?:earlier )?transfers (?:and|or) mfs cash-outs of 10000 taka or more ${same('device')}`,
    stem: 'f.dev_big',
    names: { 60: 'f.dev_big_60m' },
  },
  {
    words: `(?:total amount|sum) of (?:earlier )?transfers to new payees ${same('account')}`,
    stem: 'f.out_new_sum',
    names: { 90: 'f.out_new_sum_90m' },
  },
];

/** Whole statements with no separate comparison: [pattern, fact, value it asserts]. */
export const statements: [string, string, string | boolean][] = [
  ...(
    [
      ['(?:a )?student', 'STUDENT'],
      ['salaried', 'SALARIED'],
      ['(?:a )?business(?: customer)?', 'BUSINESS'],
      ['elderly', 'ELDERLY'],
      ['(?:an? )?expat family(?: customer)?', 'EXPAT_FAMILY'],
      ['(?:a )?general(?: customer)?', 'GENERAL'],
    ] as const
  ).map(([words, value]): [string, string, string] => [
    `(?:the customer(?:'s segment)? is) ${words}`,
    'event.customer.segment',
    value,
  ]),
  ['the customer is aged 60 or more', 'event.customer.age_band', '60+'],
  ['(?:the )?payee is new', 'counterparty.is_new', true],
  [
    "(?:the (?:bank's )?analysts have confirmed (?:this|the) payee|(?:this|the) payee (?:is|has been) confirmed) as a fraudster",
    'counterparty.confirmed_fraud',
    true,
  ],
  ["(?:it's|it is) a transfer", 'event.type', 'TRANSFER'],
  ["(?:it's|it is) a card payment", 'event.type', 'CARD_TXN'],
  ["(?:it's|it is) an mfs cash-out", 'event.type', 'MFS_CASHOUT'],
  ["(?:it's|it is) a bill payment", 'event.type', 'BILL_PAY'],
  ['(?:the )?card (?:is|was) used online', 'event.entry_mode', 'ONLINE'],
  ['(?:the )?card (?:is|was) used at a point of sale', 'event.entry_mode', 'POS'],
  [
    "(?:this |the )?(?:payment|transaction|event) (?:is|was) made away from the customer's home",
    'txn.geo_is_home',
    false,
  ],
  [
    "(?:this |the )?(?:payment|transaction|event) (?:is|was) made (?:at|from) the customer's home",
    'txn.geo_is_home',
    true,
  ],
];
