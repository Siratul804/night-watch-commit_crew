# Night Watch Project Context

## 1. Purpose

This document is the primary onboarding and implementation context for the Night Watch API. Read it before modifying code.

It is based on:

- `docs/reference/Night_Watch_Problem_Statement.pdf`
- `docs/reference/Night_Watch_Rule_Language.pdf`
- `docs/reference/Byte City - AI Hackathon RuleBook.pdf`
- `fixtures/Night_Watch_Night_0.json`

In case of ambiguity or conflict:

1. Follow the official competition documents.
2. Do not guess or invent behavior.
3. Follow the user's explicit instruction in this conversation only if it does not conflict with the official specification.
4. Mark ambiguities as unresolved verification items.

## 2. Project Overview

Night Watch is Mission 01 of the RUET CSE Fest 2K27 AI Hackathon.

The build is a public HTTPS HTTP service that receives synthetic banking events from an automated grader. It must:

- maintain isolated state for every simulated night;
- put events in sequence;
- maintain balances, holds, freezes, and fraud-payee state;
- compile and evaluate rules expressed in the competition's natural-language rule dialect;
- apply the exact banking decision pipeline;
- return each event response synchronously; and
- survive out-of-order delivery, duplicates, lost events, concurrent nights, and concurrency within one night.

The Mission 01 build window was scheduled for 10 December 2026, 6:00 PM–10:00 PM BST. The grader runs public and hidden test cases during the 48-hour evaluation window after submission.

Official source: Problem Statement §§1–6, 14; Round Timeline §4; Rulebook §3.1.

## 3. What the System Is Supposed to Do

For every event, the service must:

1. accept or reject the event through `POST /decide`;
2. put it into its correct place in the session sequence;
3. maintain session-local bank state;
4. read the live compiled ruleset;
5. evaluate enabled rules for money-out events that reach the rule engine;
6. apply hold, debit, freeze, credit, capacity, and analyst-verdict consequences; and
7. return the exact status and JSON response.

The service does not need a frontend.

No callbacks, polling endpoints, or external calls to resolve decisions are described by the problem. The grader streams events and receives one decision in the HTTP response.

Official source: Problem Statement §§2–3.

## 4. Competition and Submission Requirements

### 4.1 Mission 01 format

- The API is deployed by the team.
- The grader calls only `GET /health` and `POST /decide`.
- The hosted base URL must use public HTTPS.
- The team submits the hosted URL, public/shared GitHub repository, and explanation video.
- The API must remain unchanged and online until the evaluation period ends.
- The repository may be reviewed for originality.

Official source: Problem Statement §§5, 12–13; Rulebook §3.1.

### 4.2 Reliability limits

| Requirement       | Limit                                                      |
| ----------------- | ---------------------------------------------------------- |
| Health readiness  | Grader waits up to 90 seconds after the first health call  |
| `/decide` timeout | 8 seconds                                                  |
| Gap timeout       | `config.gap_timeout_ms`, 1500 ms in every supplied Night 0 |
| Rush size         | Approximately 30 requests                                  |
| Concurrent nights | Multiple nights                                            |
| Uptime            | Whole 48-hour evaluation window                            |

Official source: Problem Statement §§6.2, 12.

### 4.3 Scoring dimensions

The official dimensions are:

1. Facts and features — 18
2. Rule engine — 14
3. Concurrency — 12
4. Out-of-order handling — 12
5. Consequences (Taka) — 12
6. Ledger — 10
7. Idempotency — 9
8. Validation — 7
9. Isolation — 6

Official source: Problem Statement §11.

## 5. Technology Stack

### 5.1 Selected stack

| Area               | Choice                                     |
| ------------------ | ------------------------------------------ |
| Runtime            | Node.js                                    |
| Language           | TypeScript                                 |
| HTTP framework     | Fastify                                    |
| Request validation | Zod                                        |
| Database           | PostgreSQL                                 |
| Tests              | Vitest                                     |
| Cache/queue        | Redis excluded from initial implementation |

Fastify and Zod are implementation choices. The official problem allows any language, framework, and database.

### 5.2 Redis decision

Redis is not part of the initial architecture. PostgreSQL transactions, row locks, unique constraints, and persisted state are the preferred sources of truth.

Redis may be considered only after measured load or reliability testing demonstrates a need.

## 6. API Contract

### 6.1 `GET /health`

Response:

```http
HTTP/1.1 200 OK
Content-Type: application/json

{"status":"ok"}
```

### 6.2 `POST /decide`

Every event is sent as one JSON object.

Valid event response:

```json
{
  "decision": "APPROVE",
  "reason_codes": ["NONE"],
  "matched_rules": [],
  "actions": [],
  "balance_after": 65000,
  "facts": {},
  "explanation": "..."
}
```

The grader compares field values exactly where applicable.

Enum values are case-sensitive.

### 6.3 Shared envelope

Every event contains:

| Field         | Type             | Meaning                                 |
| ------------- | ---------------- | --------------------------------------- |
| `session_id`  | `string`         | Micro-night identifier                  |
| `seq`         | `integer`        | Event identity and night position       |
| `type`        | `string`         | One of the documented event types       |
| `ts`          | timestamp string | Bangladesh time when the event happened |
| `received_at` | timestamp string | When the bank server received the event |

Timestamp format: `YYYY-MM-DDTHH:MM:SS+06:00`.

`ts` is strictly increasing with `seq`. `received_at` is never earlier than `ts`, but has no meaningful order and must not participate in rules or the decision pipeline.

Fields not listed in the official request schema may appear and must be ignored.

Official source: Problem Statement §7.1–§7.2.

### 6.4 Event types

| Type              | Required fields besides envelope                                                                |
| ----------------- | ----------------------------------------------------------------------------------------------- |
| `ANALYST_VERDICT` | `ref_seq`, `verdict`                                                                            |
| `BENEFICIARY_ADD` | `customer`, `beneficiary`                                                                       |
| `BILL_PAY`        | `customer`, `account_id`, `amount`, `biller_category`                                           |
| `CARD_TXN`        | `customer`, `account_id`, `amount`, `card_id`, `merchant`, `entry_mode`                         |
| `DEVICE_CHANGE`   | `customer`, `old_device_id`, `new_device_id`                                                    |
| `LOGIN`           | `customer`, `device_id`, `geo`, `success`                                                       |
| `MFS_CASHOUT`     | `customer`, `account_id`, `amount`, `agent_id`, `geo`, optional `memo`                          |
| `PASSWORD_RESET`  | `customer`, `device_id`, `method`                                                               |
| `REMITTANCE_IN`   | `customer`, `account_id`, `amount`, `source_country`                                            |
| `RULES_UPDATE`    | `rules`                                                                                         |
| `SALARY_CREDIT`   | `customer`, `account_id`, `amount`, `source`                                                    |
| `SESSION_END`     | none                                                                                            |
| `SESSION_START`   | `config`                                                                                        |
| `SIM_SWAP`        | `customer`                                                                                      |
| `TRANSFER`        | `customer`, `account_id`, `amount`, `rail`, `device_id`, `geo`, `counterparty`, optional `memo` |

Official source: Problem Statement §7.3.

`memo` may be absent or `null`. Every other listed field is required.

### 6.5 Request field types

| Field                                                                                              | Exact type/value                                         |
| -------------------------------------------------------------------------------------------------- | -------------------------------------------------------- |
| `amount`                                                                                           | Positive whole integer Taka                              |
| `account_id`                                                                                       | String; source account must be an account in the session |
| `rail`                                                                                             | `NPSB`, `BEFTN`, `RTGS`, or `INTERNAL`                   |
| `device_id`, `geo`, `agent_id`, `card_id`, `method`, `source`, `source_country`, `biller_category` | String                                                   |
| `entry_mode`                                                                                       | `ONLINE` or `POS`                                        |
| `success`                                                                                          | Boolean                                                  |
| `old_device_id`, `new_device_id`                                                                   | String                                                   |
| `ref_seq`                                                                                          | Integer                                                  |
| `verdict`                                                                                          | `FRAUD` or `LEGIT`                                       |
| `memo`                                                                                             | String or null/absent                                    |

A `counterparty.account_id` on an `INTERNAL` transfer must be another `A-` account in the session. External payee account IDs use the `X-` form described by the schema.

Official source: Problem Statement §7.4.

### 6.6 Customer block

```json
{
  "id": "C-...",
  "segment": "STUDENT",
  "age_band": "18-25",
  "account_age_days": 365,
  "last_active_days": 10,
  "avg_monthly_out": 30000,
  "home_geo": "Rajshahi"
}
```

Exact enums:

- Segment: `STUDENT`, `SALARIED`, `BUSINESS`, `ELDERLY`, `EXPAT_FAMILY`, `GENERAL`
- Age band: `18-25`, `26-35`, `36-45`, `46-59`, `60+`
- `account_age_days`, `last_active_days`, and `avg_monthly_out`: integers
- `avg_monthly_out` may be zero

The customer's profile never changes within a night. One customer owns exactly one account.

Official source: Problem Statement §7.5.

### 6.7 Counterparty, beneficiary, and merchant blocks

#### Counterparty

```json
{
  "account_id": "X-...",
  "bank": "Eastern Bank",
  "name": "Rakib Traders",
  "first_seen": null
}
```

- `account_id`: string
- `bank`: string
- `name`: string
- `first_seen`: `YYYY-MM-DD` or `null`; the key itself is required

#### Beneficiary

```json
{
  "account_id": "A-...",
  "bank": "Byte City Bank",
  "name": "Payee"
}
```

#### Merchant

```json
{
  "id": "M-...",
  "category": "GROCERY",
  "country": "BD"
}
```

Official source: Problem Statement §7.6.

### 6.8 `SESSION_START.config`

```json
{
  "night_start": "2026-12-10T22:30:00+06:00",
  "night_end": "2026-12-11T04:00:00+06:00",
  "hold_capacity_per_hour": 5,
  "gap_timeout_ms": 1500,
  "accounts": [
    {
      "account_id": "A-113",
      "customer_id": "C-113",
      "balance": 80000
    }
  ],
  "rules": {
    "version": "R-1",
    "default": {
      "decision": "APPROVE",
      "reason": "NONE"
    },
    "rules": []
  }
}
```

Exact types:

- timestamps: timestamp strings
- `hold_capacity_per_hour`: integer
- `gap_timeout_ms`: integer
- `accounts`: array
- account balance: integer
- `rules`: documented ruleset

Official source: Problem Statement §7.7.

### 6.9 Response schema

```json
{
  "decision": "APPROVE | HOLD | DECLINE | ACK",
  "reason_codes": ["code"],
  "matched_rules": ["rule-id"],
  "actions": [
    {
      "type": "FREEZE",
      "account_id": "A-..."
    }
  ],
  "balance_after": 65000,
  "facts": {
    "f.feature_name": 0
  },
  "explanation": "..."
}
```

Rules:

- `decision`:
  - money-out events: `APPROVE`, `HOLD`, or `DECLINE`
  - money-in events: `APPROVE`
  - non-money events: `ACK`
- `reason_codes`:
  - ordered array
  - fraud reasons come from matched rules
  - system reasons come from the pipeline
  - `["NONE"]` means no reason
- `matched_rules`: rule IDs in evaluation order
- `actions`: `[]`, or exactly one freeze action
- `balance_after`: integer for money events, otherwise omit or `null`
- `facts`: built-in facts and features read by enabled live rules
- `explanation`: required string for every money event and not scored

For every non-money event, the response is:

```json
{
  "decision": "ACK",
  "reason_codes": ["NONE"],
  "matched_rules": [],
  "actions": []
}
```

Official source: Problem Statement §8.1–§8.2.

### 6.10 Reason codes

#### Fraud-family reasons

| Code                      | Meaning                                              |
| ------------------------- | ---------------------------------------------------- |
| `ACCOUNT_TAKEOVER`        | Someone other than the customer controls the account |
| `MULE_ACTIVITY`           | An account receives and passes stolen money          |
| `SOCIAL_ENGINEERING_SCAM` | A customer is induced by a criminal trick            |
| `CARD_TESTING`            | A stolen card is tested with small charges           |
| `DORMANT_REACTIVATION`    | A long-inactive account is suddenly emptied          |
| `NONE`                    | No reason                                            |

#### Pipeline reasons

| Code                     | Meaning                                               |
| ------------------------ | ----------------------------------------------------- |
| `ACCOUNT_FROZEN`         | The source account is frozen                          |
| `INSUFFICIENT_FUNDS`     | Available balance is lower than the amount            |
| `HOLD_CAPACITY_EXCEEDED` | Rules said HOLD but the hourly capacity was exhausted |

`ACCOUNT_FROZEN`, `INSUFFICIENT_FUNDS`, and `HOLD_CAPACITY_EXCEEDED` are system codes and must never be produced directly by rules.

Official source: Problem Statement §8.3.

### 6.11 Facts in responses

The response must include, with exact values, every feature and built-in fact read by an enabled rule in the live ruleset that reaches the rule engine.

Do not include:

- `event.*` fields;
- disabled-rule facts;
- facts/features from rules that are not live;
- features that no live enabled rule reads.

Missing facts use `null`. Names not in the official keyword table may be null or omitted.

Official source: Problem Statement §8.2.

### 6.12 Error contract

| HTTP status | Body error           | Condition                                                         |
| ----------- | -------------------- | ----------------------------------------------------------------- |
| 400         | `MALFORMED_JSON`     | Invalid JSON or JSON that is not an object                        |
| 400         | `MISSING_FIELD`      | Required field absent or explicitly null                          |
| 400         | `INVALID_FIELD`      | Wrong type or impossible value                                    |
| 400         | `UNKNOWN_TYPE`       | `type` is not one of the event types                              |
| 400         | `UNKNOWN_SESSION`    | Session ID has no `SESSION_START`                                 |
| 400         | `UNKNOWN_ACCOUNT`    | Invalid money-event account or invalid internal transfer receiver |
| 409         | `PAYLOAD_MISMATCH`   | Existing seq arrived with different payload                       |
| 409         | `STALE_SEQ`          | Event arrived after the night moved past its seq                  |
| 422         | `COMPILATION_FAILED` | `SESSION_START` or `RULES_UPDATE` rules could not be compiled     |

Error body:

```json
{ "error": "MISSING_FIELD" }
```

Invalid 400 events change no state and do not consume the sequence turn. A 422 takes the sequence turn.

Official source: Problem Statement §5.1, §8.4.

## 7. Session Lifecycle and Isolation

### 7.1 Session rules

- Every night has a different `session_id`.
- State never carries from one night to another.
- A `SESSION_START` has `seq=1`.
- The grader sends it alone and waits for an ACK before sending later events.
- `SESSION_END` has `seq=N`.
- Several nights may run concurrently.
- Every session has independent config, accounts, balances, holds, freezes, history, rules, and capacity counters.

Official source: Problem Statement §6.

### 7.2 Failed rule compilation

For a failed `SESSION_START`:

- the night exists;
- config and accounts exist;
- no ruleset is active;
- money-out events reaching the rule engine receive the ruleset default;
- the exact ruleset default is not specified if compilation fails to produce one, because the ruleset itself may be valid JSON but contain a rule text that the implementation cannot compile.

For a failed `RULES_UPDATE`:

- the previous ruleset remains live;
- the failed update takes its seq turn;
- the response is 422 and is stored as the duplicate response.

Official source: Rule Language §1.8.

## 8. Event Sequencing and Idempotency

### 8.1 Sequence behavior

- Events may arrive out of `ts`/`seq` order.
- New events must be processed in ascending `seq`.
- `ts` is the sequence chronology; `received_at` is ignored.
- Same `session_id + seq + same payload` is a duplicate.
- Same `session_id + seq + different payload` is `409 PAYLOAD_MISMATCH`.
- An event arriving after the slot has been given up is `409 STALE_SEQ`.

Official source: Problem Statement §6, §7.2, §8.4.

### 8.2 Duplicate behavior

On any duplicate:

1. identify the existing `(session_id, seq)`;
2. compare canonical event payloads;
3. return the exact stored HTTP status and body;
4. make no state, balance, hold, history, freeze, or capacity change.

This includes 422 compilation failures. Later rule updates must not change the stored duplicate response.

Official source: Problem Statement §6, §8.4.

### 8.3 Gap buffering

The service must buffer valid out-of-order events and process contiguous sequence positions.

Night 0 confirms staggered out-of-order delivery:

- first a normal wave;
- then seq 4 and seq 3 in the order 4, 3.

Supplied timing:

- gap timeout: `1500 ms` in every night;
- out-of-order stagger: at most 100 ms;
- late copy of a dropped event: at least 4 seconds after its slot was given up;
- rush: up to about 30 requests.

Official source: Problem Statement §6.2.

### 8.4 Unresolved sequencing question

The service must wait for missing events according to `config.gap_timeout_ms`, but the documents do not completely specify whether every missing position has an independent timer or one contiguous gap advances as a unit.

**Status: UNRESOLVED — requires organizer clarification or implementation must be tested against the grader.**

Do not invent a different configured gap behavior. The default from supplied Night 0 is 1500 ms.

### 8.5 Invalid events

An invalid test event:

- has exactly one problem;
- is HTTP 400;
- has no state effect;
- is not stored;
- does not take a sequence turn;
- may be followed later by a valid event with the same seq.

A 422:

- is valid for compilation-error purposes;
- takes the sequence turn;
- is stored for duplicate replay.

Official source: Problem Statement §8.4.

## 9. History and Feature Engine

### 9.1 History rules

History is every valid, non-duplicate event already processed in the night:

- in sequence order;
- regardless of its decision;
- independent of the ruleset live when it arrived;
- excluding invalid events;
- excluding lost/dropped events;
- excluding duplicates.

A feature sees events from before a rules update.

Features are computed only for events that reach rule-engine step 4 of the money pipeline.

Official source: Rule Language §§1.6, 1.8.

### 9.2 Window semantics

For a feature window of `W` minutes:

- both ends are included;
- the window is `[t-W, t]`;
- `t` is the current event's `ts`;
- whole elapsed minutes are rounded down;
- history is compared using `ts`, never `received_at`.

Past events with a key missing or mismatching the current event do not count.

Official source: Rule Language §1.6.

### 9.3 Built-in facts

| Keyword                                   | Definition                                                                     |
| ----------------------------------------- | ------------------------------------------------------------------------------ |
| `account.balance`                         | Available balance of `account_id` immediately before the event; money-out only |
| `txn.hour`                                | Dhaka clock hour 0–23; money-out only                                          |
| `txn.geo_is_home`                         | `geo == customer.home_geo`; money-out with geo only                            |
| `txn.amount_pct_of_monthly_avg`           | `floor(amount * 100 / max(1, avg_monthly_out))`; money-out only                |
| `counterparty.is_new`                     | `first_seen == null`; transfer only                                            |
| `counterparty.first_seen_days`            | Calendar days since Dhaka-dated `first_seen`; transfer only                    |
| `counterparty.confirmed_fraud`            | True if a FRAUD verdict previously confirmed this transfer payee               |
| `counterparty.mins_since_beneficiary_add` | Whole elapsed minutes since the latest matching beneficiary add; transfer only |

Official source: Rule Language §§1.5, 2.

### 9.4 Feature keywords

Implement only keywords from the official table.

#### Counts and distinct counts

- `f.agents_90m`
- `f.bills_20m`
- `f.card_30m`
- `f.card_cnt_5m`
- `f.card_count_10m`
- `f.card_txn_15m`
- `f.cash_count_60m`
- `f.cashouts_10m`
- `f.cp_senders_30m`
- `f.cust_amt_60m`
- `f.dev_big_60m`
- `f.dev_fail_30m`
- `f.dev_people_60m`
- `f.devices_60m`
- `f.failed_25m`
- `f.failed_logins_20m`
- `f.failed_logins_30m`
- `f.failed_logins_45m`
- `f.failed_logins_60m`
- `f.out_cnt_60m`
- `f.out_count_10m`
- `f.out_count_15m`
- `f.out_count_20m`
- `f.out_count_25m`
- `f.out_count_30m`
- `f.payers_60m`
- `f.senders_15m`
- `f.senders_to_cp_60m`
- `f.small_card_10m`

#### Amount and sum features

- `f.card_max_120m`
- `f.card_max_30m`
- `f.cash_max_45m`
- `f.cust_amt_60m`
- `f.out_new_sum_90m`
- `f.out_sum_30m_inc`
- `f.out_sum_15m`
- `f.out_sum_30m`
- `f.out_sum_60m`
- `f.out_sum_90m`
- `f.tr_max_60m`

#### Latest-value features

- `f.last_memo`
- `f.last_out_memo`
- `f.last_reset_method`
- `f.new_device`

#### Time-since features

- `f.mins_since_device_change`
- `f.mins_since_fail`
- `f.mins_since_login`
- `f.mins_since_out`
- `f.mins_since_reset`
- `f.mins_since_sim_swap`

Exact counting, filtering, key, window, and current-event inclusion semantics are in Rule Language §2.

### 9.5 Missing feature values

Count features default to zero. Sum features default to zero. "Largest" and "latest" features are missing if no qualifying history exists. Time-since features are missing if no matching earlier event exists.

Do not derive a missing feature for an undefined window or key. A rule mentioning a feature not in the table reads a missing fact.

Official source: Rule Language §§1.6, 2.

## 10. Rule Language

### 10.1 Ruleset structure

```json
{
  "version": "R-1",
  "default": {
    "decision": "APPROVE",
    "reason": "NONE"
  },
  "rules": [
    {
      "id": "R-ATO-02",
      "priority": 10,
      "enabled": true,
      "text": "English rule text"
    }
  ]
}
```

Only `version`, `default`, `id`, `priority`, and `enabled` arrive as JSON fields. Condition, outcome, freeze, and stop come from `text`.

Official source: Problem Statement §9; Rule Language §§1.1–1.2.

### 10.2 Compiled-rule structure

```json
{
  "id": "R-1",
  "when": {
    "all": [
      { "fact": "f.mins_since_sim_swap", "op": "lte", "value": 60 },
      { "fact": "counterparty.is_new", "op": "eq", "value": true }
    ]
  },
  "then": {
    "decision": "DECLINE",
    "reason": "ACCOUNT_TAKEOVER",
    "freeze": true
  },
  "stop": true
}
```

Conditions may be:

- a single fact leaf;
- `all`;
- `any`;
- `not`;
- nested up to five levels.

Rulesets from the grader are described as well formed, but a rule may intentionally mention a table keyword that is not implemented or defined.

Official source: Rule Language §§1.1–1.2.

### 10.3 Condition operators

| Operator                 | Behavior                                                          |
| ------------------------ | ----------------------------------------------------------------- |
| `eq`, `neq`              | Same strict JSON type                                             |
| `gt`, `gte`, `lt`, `lte` | Numeric comparison; fact must be a number                         |
| `in`, `not_in`           | Fact equals an element or no element                              |
| `contains_any`           | NFC-normalize and lower-case both sides; match a string substring |
| `is_missing`             | True for missing or null fact                                     |

Additional exact semantics:

- Missing, null, or incompatible facts are false for every operator except `is_missing`.
- `neq` and `not_in` do not match missing facts.
- `not` makes the false result true.
- Booleans are not numbers.
- JSON numbers are whole integers and may exceed 32 bits.
- An empty `in` list is false.
- An empty `not_in` list is true for a present compatible fact.
- An empty `contains_any` list is false.
- Empty `all` is true.
- Empty `any` is false.
- Empty-string list elements match any present string for `contains_any`.

Official source: Rule Language §§1.3–1.4.

### 10.4 Rule ordering and matching

1. Disabled rules are skipped completely.
2. Remaining rules are sorted ascending by `priority`.
3. Ties are sorted by `id` ascending by code-point order.
4. Each matching rule contributes its reason.
5. Each matching rule ID is appended to `matched_rules`.
6. A matching stop rule stops later rule evaluation.
7. A stop rule that does not match has no effect.
8. If no rule matches, use the ruleset default.

Official source: Rule Language §§1.1–1.2.

### 10.5 Outcomes

Supported decisions:

- `APPROVE`
- `HOLD`
- `DECLINE`

Supported reasons:

- `ACCOUNT_TAKEOVER`
- `MULE_ACTIVITY`
- `SOCIAL_ENGINEERING_SCAM`
- `CARD_TESTING`
- `DORMANT_REACTIVATION`
- `NONE`

Supported freeze:

- true only with `DECLINE`
- false when not stated

Official source: Rule Language §1.2.

### 10.6 Natural-language conventions

The official text conventions require:

- names use meanings rather than code names;
- numbers are digits, exact, and never rounded or grouped;
- open strings use the exact double-quoted text;
- enums use exact plain-language mappings;
- exact boundaries use:
  - `gte`: “or more” or “at least”
  - `lte`: “or less” or “no more than”
  - `gt`: “more than”
  - `lt`: “less than”
- `neq` is “is not equal to” or “is something other than”
- `not_in` and lists are explicitly worded
- nested conditions use clear “all”/“any” or spoken grouping
- outcomes and stop behavior use approved wording
- no purpose, extra condition, or invented code-name text is allowed

Words that must not be used as outcomes include “stop”, “block”, “reject”, “flag”, and “allow”.

Official source: Rule Language §1.7.

### 10.7 Compilation failure

If an implementation cannot compile a valid `SESSION_START` or `RULES_UPDATE` ruleset:

- return HTTP 422 with `{"error":"COMPILATION_FAILED"}`;
- consume the seq turn;
- store the 422 for duplicate replay;
- leave the previous ruleset in force for an update;
- use no rules with the default for a failed start.

The event's 422 is an implementation failure for grading; hidden later decisions will be scored against correct rules. Compilation is included in the 8-second limit.

Official source: Rule Language §1.8.

## 11. Exact Banking Decision Pipeline

Only `SALARY_CREDIT` and `REMITTANCE_IN` are money-in events.

Every valid, new money-out event proceeds in this order:

1. **Money coming in**
   - credit the amount;
   - return `APPROVE`;
   - return `["NONE"]`;
   - do not evaluate rules.

2. **Frozen account**
   - if the source account is frozen, return `DECLINE`;
   - return `["ACCOUNT_FROZEN"]`;
   - no rule evaluation;
   - `matched_rules=[]`;
   - `actions=[]`.

3. **Funds**
   - if available balance is less than amount, return `DECLINE`;
   - return `["INSUFFICIENT_FUNDS"]`;
   - no rule evaluation;
   - `matched_rules=[]`;
   - `actions=[]`.

4. **Rule engine**
   - evaluate the live ruleset;
   - compute only required facts/features;
   - begin with the ruleset default if no rule matches.

5. **Hold capacity**
   - if the rule decision is `HOLD` and the current Dhaka hour's capacity is exhausted:
     - decision becomes `APPROVE`;
     - reason becomes `["HOLD_CAPACITY_EXCEEDED"]`;
     - preserve `matched_rules`.
   - if not exhausted, remain `HOLD` and consume one capacity slot.

6. **Freeze**
   - if the final decision is `DECLINE` and any matched decline rule has `freeze=true`:
     - actions become one freeze action;
     - freeze the account for the rest of the night.
   - otherwise actions are empty.

7. **Apply and store**
   - debit, reserve, credit, or decline according to the final decision;
   - set `balance_after`;
   - store status/body under the event seq.

The first pipeline step that produces a response ends the pipeline, except that steps 5–7 follow step 4.

Official source: Problem Statement §10.1–§10.2.

## 12. Holds, Freezes, Verdicts, and Balance Effects

### 12.1 Available balance

Available balance is opening balance plus every credit minus:

- every approved debit; and
- every open hold reservation.

A HOLD lowers available balance until a verdict releases or captures it.

Official source: Problem Statement §10.1.

### 12.2 HOLD

- reserve the amount;
- lower available balance;
- count as a hold for this event's Dhaka hour;
- remain open until an analyst verdict or another resolution rule.

A HOLD converted to APPROVE at the capacity step does not use hold capacity.

Official source: Problem Statement §§10.1, 10.3.

### 12.3 Hold capacity

- maximum `hold_capacity_per_hour` final holds per hour;
- grouped by Dhaka clock hour;
- only events whose final decision is HOLD use capacity;
- a HOLD converted to APPROVE does not use capacity;
- capacity is not replenished when holds resolve.

Official source: Problem Statement §10.3.

### 12.4 Freeze

- only a final decline produced through a matched freeze rule freezes the account;
- all later money-out events are declined with `ACCOUNT_FROZEN`;
- money-in events are credited even into a frozen account;
- freezes cannot be undone during the night.

Official source: Problem Statement §10.5.

### 12.5 Analyst verdict

`ANALYST_VERDICT`:

- names an earlier event by `ref_seq`;
- contains `FRAUD` or `LEGIT`;
- always returns plain `ACK` for a valid event.

If the stored decision for the referenced event was HOLD and it is still open:

- `FRAUD` releases the reserved amount to the sender;
- `LEGIT` captures the reservation as a final debit;
- a LEGIT `INTERNAL` transfer credits the receiver.

If the event is not a HOLD, already resolved, never processed, given up, future, or not money:

- the verdict has no money effect.

A repeated verdict does not change resolved or already-processed state.

Official source: Problem Statement §10.4.

### 12.6 Confirmed-fraud payees

A FRAUD verdict on a TRANSFER marks `counterparty.account_id` as a confirmed fraudster regardless of the transfer's original decision.

After confirmation:

- `counterparty.confirmed_fraud=true`
- applies to every later transfer to that payee
- repeated FRAUD verdicts cause no additional state change

Official source: Problem Statement §10.4.

### 12.7 Internal transfers

- Approved INTERNAL transfer: debit sender immediately and credit receiver immediately.
- Held INTERNAL transfer: reserve sender amount; receiver is not credited until LEGIT.
- FRAUD verdict: sender reservation is released and receiver is not credited.
- The receiver must be an `A-` account from the session.

Official source: Problem Statement §10.1 and §10.4.

## 13. Concurrency and Reliability

### 13.1 Concurrency requirements

- Support concurrent sessions.
- Support roughly 30 simultaneous/rush requests.
- Serialize state changes for the same account.
- Prevent insufficient-funds races.
- Prevent hold-capacity races.
- Prevent duplicate processing races.
- Prevent concurrent out-of-order processors from storing the same seq twice.
- Keep ledger, hold, capacity, freeze, event history, and stored response changes atomic.

Official source: Problem Statement §§3, 6.2, 10.1.

### 13.2 Transaction boundaries

Use PostgreSQL transactions for:

1. session start plus opening account creation;
2. valid money-event processing plus response storage;
3. hold capacity increment plus hold creation;
4. freeze action plus account freeze;
5. analyst verdict resolution plus account and payee updates;
6. rule update plus ruleset replacement/retention;
7. contiguous out-of-order sequence processing.

### 13.3 PostgreSQL proposal

Architectural decision — not an official required schema:

#### `sessions`

- `session_id`
- `night_start`
- `night_end`
- `hold_capacity_per_hour`
- `gap_timeout_ms`
- `current_seq`
- `night_status`
- `active_ruleset_version`
- `rules_compile_status`
- `compiled_rules` JSONB

#### `accounts`

- `session_id`
- `account_id`
- `customer_id`
- `opening_balance`
- `available_balance`
- `frozen`
- composite uniqueness on `(session_id, account_id)`

#### `session_events`

- `session_id`
- `seq`
- `payload_json` JSONB
- `payload_hash` or canonical payload
- `response_status`
- `response_body` JSONB
- `processed_at`
- unique `(session_id, seq)`

#### `holds`

- `session_id`
- `ref_seq`
- `account_id`
- `counterparty_account_id`
- `amount`
- `status`
- `event_type`
- `opened_hour`
- `opened_at`

#### `hold_capacity`

- `session_id`
- `dhaka_hour`
- `used`
- unique `(session_id, dhaka_hour)`

#### `fraud_payees`

- `session_id`
- `payee_account_id`
- composite primary key `(session_id, payee_account_id)`

#### `beneficiary_additions`

- `session_id`
- `customer_id`
- `beneficiary_account_id`
- `ts`

No unnecessary tables or external caches are required initially.

## 14. Project Architecture

The proposed modules should keep HTTP handling, validation, sequence state, rule compilation, feature calculation, and banking mechanics independently testable.

### 14.1 Proposed structure

```text
src/
  app.ts
  server.ts
  routes/
    health.ts
    decide.ts
  validation/
    envelope.ts
    event-schemas.ts
    ruleset.ts
  session/
    session-store.ts
    sequence-controller.ts
    idempotency.ts
  bank/
    pipeline.ts
    ledger.ts
    holds.ts
    verdicts.ts
    capacity.ts
  rules/
    compiler.ts
    evaluator.ts
    condition.ts
    keyword-table.ts
  features/
    feature-registry.ts
    built-ins.ts
    history.ts
  db/
    client.ts
    migrations/
    repositories/
test/
  fixtures/
  unit/
  integration/
  contract/
```

This structure is an architectural proposal, not an official requirement.

### 14.2 Module responsibilities

#### HTTP

- parse JSON;
- validate envelope and event type;
- map validation failures to exact status/error codes;
- execute `/decide`;
- return JSON.

#### Zod validation

- validate known fields and exact types;
- distinguish missing/null from wrong types;
- reject unknown rails, entry modes, verdicts, timestamps, and event types;
- validate internal-transfer receiver state only after session lookup.

#### Session repository

- create and isolate sessions;
- read/write opening accounts;
- store active rulesets;
- store canonical events and responses;
- retrieve and update session-local state.

#### Sequence controller

- distinguish first processing, duplicate, mismatch, stale, out-of-order, and invalid;
- buffer valid events;
- give up missing seq values after the gap timeout;
- atomically process contiguous sequence positions.

#### Rule compiler

- translate official English rule text into compiled condition/rule structures;
- apply strict operator and keyword semantics;
- replace or retain rulesets according to compilation status.

#### Rule evaluator

- sort rules;
- read enabled rules;
- evaluate condition trees;
- produce default or matched decisions, reasons, freeze, stop, and matched IDs.

#### Feature engine

- read processed history;
- implement all official built-in facts;
- implement all official feature keywords;
- calculate exact window and key semantics;
- expose only facts required by enabled live rules.

#### Banking pipeline

- run money-in, freeze, funds, rule, capacity, freeze, and apply phases exactly;
- execute ledger effects and response storage in the same transaction.

#### Ledger

- lock accounts;
- calculate available balance;
- debit/credit/reserve/release/capture;
- enforce internal-transfer credit timing.

#### Holds and verdicts

- create holds;
- consume hold capacity;
- resolve holds once;
- mark fraud payees;
- handle internal-transfer credit timing.

## 15. Night 0 and Testing Strategy

### 15.1 Fixture location

`fixtures/Night_Watch_Night_0.json`

The file:

- identifies night `P-03`;
- uses session `S-014`;
- includes exact deliveries, waves, statuses, and bodies;
- provides two rulesets;
- contains one out-of-order wave.

Night 0 is explicitly practice/format material and is not the hidden test set.

Official source: Problem Statement §14.

### 15.2 Replay strategy

Replay every delivery in exact fixture order and compare:

- HTTP status;
- `decision`;
- `reason_codes`;
- `matched_rules`;
- `actions`;
- `balance_after`;
- exact required `facts`;
- valid money-event response shape.

Do not copy or hard-code fixture responses. Feed the fixture's event payload into the real implementation.

### 15.3 Night 0 expected behavior

| seq | Event                     | Expected behavior                                              |
| --- | ------------------------- | -------------------------------------------------------------- |
| 1   | `SESSION_START`           | HTTP 200 plain ACK                                             |
| 2   | failed login              | HTTP 200 plain ACK                                             |
| 3   | out-of-order failed login | HTTP 200 plain ACK                                             |
| 4   | SIM swap                  | HTTP 200 plain ACK                                             |
| 5   | R-2 rules update          | HTTP 200 plain ACK                                             |
| 6   | 15,000 Taka transfer      | HOLD with `ACCOUNT_TAKEOVER`, matched R-ATO-03, balance 65,000 |
| 7   | `SESSION_END`             | HTTP 200 plain ACK                                             |

At seq 6:

- `f.mins_since_sim_swap=15`
- `counterparty.is_new=true`
- `f.out_count_10m=0`
- `f.failed_logins_45m=2`

R-ATO-02 does not match at 15,000 Taka and with zero prior outgoing payments. R-ATO-03 matches.

Official source: fixture and Rule Language §1.7 example.

### 15.4 Additional test categories

- Every event type contract
- Missing/null/wrong-type fields
- Unknown type
- unknown session/account
- malformed JSON
- duplicate exact replay
- payload mismatch
- stale seq
- 422 compile success/failure
- rule priority and tie-breaking
- all operators
- missing facts
- empty conditions
- strict type mismatch
- all feature categories
- rule update history visibility
- disabled-rule fact omission
- out-of-order delivery
- dropped sequence
- late copy
- concurrent sessions
- concurrent withdrawals
- hold capacity boundary
- freeze behavior
- incoming funds to frozen account
- fraud/legit verdicts
- repeated verdicts
- confirmed fraud payee
- approved and held internal transfer
- 8-second timeout under load

## 16. Development Roadmap

### Milestone 1: HTTP and validation

- implement `/health`;
- implement `/decide`;
- add event-specific Zod validation;
- implement exact HTTP 400/409/422 behavior.

### Milestone 2: Session and idempotency

- create session state;
- store canonical event and original response;
- implement duplicate replay and payload mismatch.

### Milestone 3: Sequence buffering

- buffer valid out-of-order events;
- process seq positions in order;
- give up gaps after the gap timeout;
- implement stale-seq behavior.

### Milestone 4: PostgreSQL ledger

- create migrations;
- store opening accounts;
- implement balance, hold, credit, debit, and freeze state;
- add transaction and locking tests.

### Milestone 5: Rule compiler

- implement supported condition structures;
- implement operators;
- implement rule sorting;
- implement default and stop behavior;
- implement compilation failure behavior.

### Milestone 6: Feature engine

- implement built-in facts;
- implement every feature from Rule Language §2;
- implement window, key, and history semantics;
- implement response fact selection.

### Milestone 7: Decision pipeline

- implement all pipeline stages;
- implement hold capacity;
- implement freeze actions;
- implement atomic apply-and-store behavior.

### Milestone 8: Analyst verdicts

- implement hold resolution;
- implement internal-transfer effects;
- implement confirmed-fraud payees;
- ensure repeated/no-op verdict behavior.

### Milestone 9: Night 0 and robustness

- replay Night 0;
- run hidden-like edge and concurrency tests;
- run load checks;
- verify deployment health and uptime behavior.

## 17. Implementation Status

**Current repository status:** Initial foundation and PostgreSQL connection layer implemented.

- Node.js, TypeScript strict mode, Fastify, Zod, PostgreSQL client, Vitest, ESLint, and Prettier are configured.
- `GET /health` is implemented.
- `POST /decide` is registered with a temporary HTTP 501 implementation.
- App creation is separated from network startup for test use.
- PostgreSQL is registered as a Fastify plugin.
- PostgreSQL pool configuration and graceful shutdown are implemented.
- A credential-free connectivity check script is available with `npm run db:check`.
- Redis is not implemented and should not be introduced initially.
- Database migrations, route business logic, and event modules remain pending.

This section must be updated after milestones are completed.

## 18. Important Edge Cases and Common Mistakes

1. Do not use `received_at` for feature windows or sequence time.
2. Do not process events in HTTP arrival order.
3. Do not re-evaluate a stored duplicate.
4. Do not let 400 validation failures consume a seq turn.
5. Do not treat a 422 as an invalid 400 event.
6. Do not return a rule fact for disabled rules.
7. Do not include `event.*` fields in the `facts` object.
8. Do not allow booleans to compare numerically.
9. Do not invent windows or feature names.
10. Do not count "current event" in features that explicitly exclude it.
11. Do not count future history or history added after a future event is buffered.
12. Do not mutate balance outside the transaction that stores the response.
13. Do not allow one approved withdrawal to race past insufficient funds.
14. Do not replenish hold capacity after analyst resolution.
15. Do not freeze on a HOLD or APPROVE.
16. Do not let a money-in event be blocked by freeze or insufficient funds.
17. Do not credit a held internal transfer until LEGIT.
18. Do not apply repeated or future verdict effects.
19. Do not mark a payee confirmed-fraud from a LEGIT verdict.
20. Do not infer a feature from memo text or a reason code.
21. Do not infer a rule from an outcome example.
22. Do not expose extra fields with behavior not listed in the response contract.
23. Do not use rule IDs to define priority; sort by priority and then ID.
24. Do not use rule text as a purpose or extra condition.
25. Do not silently retry or rerun dropped events.

## 19. Unresolved Questions

These items are not resolved by the supplied documents:

1. The exact gap-buffer timer strategy for one or multiple missing contiguous seq positions.
2. Whether the missing participant-guidelines companion document is equivalent to or separate from `Byte City - AI Hackathon RuleBook.pdf`.
3. How to distinguish all specific malformed-rule text cases beyond the published language conventions.

Do not make assumptions for these items unless official clarification is provided.

## 20. Instructions for AI Coding Assistants

Before changing code:

1. Read this document.
2. Inspect the relevant official document section named in the task.
3. Inspect existing tests and database migrations.
4. Implement one roadmap milestone at a time.
5. Add focused Vitest cases for the milestone.
6. Use PostgreSQL transactions for state-changing operations.
7. Do not add Redis, queues, caches, or extra tables without measured need and an explicit architecture update.
8. Do not invent fields, event types, reason codes, feature names, operators, or banking behavior.
9. Distinguish official requirements from proposed architecture.
10. Use exact enum values and exact HTTP/error behavior.
11. Flag ambiguity instead of choosing an unsupported interpretation.
12. Run relevant tests before declaring work complete.
13. Update this file when architecture, implementation status, or important decisions change.

## 21. AI Working Agreement

- Read `docs/AI_CONTEXT.md` before modifying code.
- Follow the official specification over assumptions.
- Never invent API fields or business rules.
- Implement one milestone at a time.
- Run relevant tests before declaring work complete.
- Update `AI_CONTEXT.md` when architecture, implementation status or important decisions change.
- Flag ambiguities instead of guessing.
