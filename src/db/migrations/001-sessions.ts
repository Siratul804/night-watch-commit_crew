export const sql = `
CREATE TABLE sessions (
  session_id             text PRIMARY KEY,
  status                 text NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'ENDED')),
  night_start            timestamptz NOT NULL,
  night_end              timestamptz NOT NULL,
  hold_capacity_per_hour bigint NOT NULL,
  gap_timeout_ms         bigint NOT NULL,
  ruleset                jsonb NOT NULL,
  ruleset_version        text NOT NULL,
  ruleset_status         text NOT NULL CHECK (ruleset_status IN ('ACCEPTED', 'FAILED')),
  compiled_rules         jsonb,
  created_at             timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE accounts (
  session_id        text NOT NULL REFERENCES sessions ON DELETE CASCADE,
  account_id        text NOT NULL,
  customer_id       text NOT NULL,
  opening_balance   bigint NOT NULL,
  available_balance bigint NOT NULL,
  PRIMARY KEY (session_id, account_id)
);

CREATE TABLE events (
  session_id      text NOT NULL REFERENCES sessions ON DELETE CASCADE,
  seq             bigint NOT NULL,
  type            text NOT NULL,
  ts              timestamptz NOT NULL,
  -- json, not jsonb: payload and response are kept exactly as received and sent.
  payload         json NOT NULL,
  response_status integer NOT NULL,
  response_body   json NOT NULL,
  processed_at    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (session_id, seq)
);
`;
