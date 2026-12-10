export const sql = `
ALTER TABLE sessions
  ADD COLUMN next_seq bigint NOT NULL DEFAULT 2,
  ADD COLUMN gap_started_at timestamptz;
UPDATE sessions s SET next_seq =
  COALESCE((SELECT max(seq) + 1 FROM events e WHERE e.session_id = s.session_id), 2);

-- Accepted events waiting for their turn.
CREATE TABLE buffered_events (
  session_id text NOT NULL REFERENCES sessions ON DELETE CASCADE,
  seq        bigint NOT NULL,
  payload    json NOT NULL,
  PRIMARY KEY (session_id, seq)
);

CREATE TABLE fraud_payees (
  session_id       text NOT NULL REFERENCES sessions ON DELETE CASCADE,
  payee_account_id text NOT NULL,
  confirmed_by_seq bigint NOT NULL,
  PRIMARY KEY (session_id, payee_account_id)
);

ALTER TABLE ledger_entries
  DROP CONSTRAINT ledger_entries_kind_check,
  ADD CONSTRAINT ledger_entries_kind_check
    CHECK (kind IN ('CREDIT', 'DEBIT', 'RESERVE', 'RELEASE'));
`;
