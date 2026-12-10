export const sql = `
ALTER TABLE accounts
  ADD COLUMN frozen boolean NOT NULL DEFAULT false,
  ADD CONSTRAINT accounts_available_not_negative CHECK (available_balance >= 0);

-- Rows are never deleted: a resolved hold still counts against its hour's capacity.
CREATE TABLE holds (
  session_id          text NOT NULL,
  ref_seq             bigint NOT NULL,
  account_id          text NOT NULL,
  receiver_account_id text,
  amount              bigint NOT NULL CHECK (amount > 0),
  dhaka_hour          text NOT NULL,
  status              text NOT NULL DEFAULT 'OPEN'
                        CHECK (status IN ('OPEN', 'RELEASED', 'CAPTURED')),
  PRIMARY KEY (session_id, ref_seq),
  FOREIGN KEY (session_id, account_id) REFERENCES accounts ON DELETE CASCADE
);
CREATE INDEX holds_by_hour ON holds (session_id, dhaka_hour);

-- Every change to an available balance. amount is signed.
CREATE TABLE ledger_entries (
  session_id text NOT NULL,
  seq        bigint NOT NULL,
  account_id text NOT NULL,
  kind       text NOT NULL CHECK (kind IN ('CREDIT', 'DEBIT', 'RESERVE')),
  amount     bigint NOT NULL,
  PRIMARY KEY (session_id, seq, account_id),
  FOREIGN KEY (session_id, account_id) REFERENCES accounts ON DELETE CASCADE
);
`;
