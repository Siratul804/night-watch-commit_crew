# Night Watch: AI Context

Primary onboarding document for any AI coding assistant or developer working on Night Watch (RUET CSE Fest 2K27, Byte City AI Hackathon, Mission 01). Read this before modifying code.

Last updated: 2026-12-10 (BST, UTC+06:00). Implementation status: all event processing is built, including sequencing and analyst verdicts; not deployed (Section 15).

## How to read this file

Source codes used in references:

| Code | Source                                                                             |
| ---- | ---------------------------------------------------------------------------------- |
| PS   | `Night_Watch_Problem_Statement.pdf` (the Problem Statement), cited as PS §n        |
| RL   | `Night_Watch_Rule_Language.pdf` (the Rule Language), cited as RL §n                |
| N0   | `Night_Watch_Night_0.json` (the Night 0 fixture, night `P-03`)                     |
| PG   | `Night Watch Participant Guidelines`: **referenced by PS but not available to us** |

Expected locations: `docs/reference/` for the PDFs, `fixtures/` for N0. Never modify the originals.

Labels used throughout:

- **[OFFICIAL]**: stated in PS, RL or N0. The source section is given.
- **[DECISION]**: chosen by the team, not by the organizers.
- **[PROPOSED]**: an architectural suggestion, not yet agreed.
- **[UNRESOLVED U#]**: the official documents do not say. Listed in Section 18. Do not guess.
- **[VERIFY]**: transcribed from a PDF table and worth re-checking against the PDF before relying on it.

The official PDFs win over this file wherever they differ. If you find a difference, fix this file and flag it.

---

## 1. Project overview and competition context

- Competition: Byte City AI Hackathon, RUET CSE Fest 2K27, organized by the Department of CSE, RUET (Rajshahi University of Engineering & Technology). Theme: "Wanted level: Shipped". [OFFICIAL, PS cover]
- Round: Mission 01, online preliminary qualification, named **Night Watch**. [PS §1 "Mission 01 at a glance"]
- Story: a crew attacks the fictional Byte City Bank on a busy night. The bank's risk desk rewrites its fraud rules during the night. Our service is the real-time rule engine that enforces them. All customers, accounts, events and texts are synthetic. [PS §1]
- All times are Bangladesh Standard Time (UTC+06:00). [PS §4]

Timeline [PS §4]:

| When                         | What                                                                         |
| ---------------------------- | ---------------------------------------------------------------------------- |
| 10 Dec 2026, 18:00           | Statement and Night 0 files released. Build window opens.                    |
| 10 Dec, 18:00 to 22:00       | Build, deploy and test on our own. No live leaderboard and no grader access. |
| 10 Dec, 22:00                | **Submissions lock.** Form closes. No redeploys or commits after this.       |
| 10 Dec 22:00 to 12 Dec 22:00 | 48-hour evaluation window. The service must stay up for all of it.           |
| 14 Dec, 22:00                | Top 40 finalists announced.                                                  |
| 1 to 2 Jan 2027              | Onsite final at RUET. The Night Watch story continues.                       |

## 2. What Night Watch is supposed to do

Build one HTTP service with two endpoints. The grader streams the events of many small simulated banking nights to it. For every event the service must [PS §2]:

1. Put the event in its right place in the order of its night.
2. Keep the bank's state for that night: balances, holds, freezes and the history of everything that has happened.
3. Read the live **ruleset**, whose rules arrive as spoken English and can be replaced mid-night. Turn each rule into an exact rule using the keyword table, and evaluate it.
4. Return the one correct response, synchronously, in the HTTP response.

Further facts from PS §2:

- State is kept per `session_id`. One session is one simulated night containing many events. Nothing carries over from one night to another.
- There are no callbacks, no polling endpoints and nothing to call out to. Every decision is returned directly.
- There is exactly one correct response to every event. Given the same night, a correct service always produces the same responses.
- Any language, framework, database and way of reading the rules is allowed: a hand-written parser, a local model or an AI API. The wording of rules is free, but every text has exactly one meaning. The desk follows published conventions (RL §1.7) and only uses what the keyword table defines (RL §2).
- A frontend is not required and is not judged.

The four difficulties [PS §3]:

| Twist                                 | What it means                                                                                                                                        |
| ------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| The rules are spoken, and they change | Link the words to the keyword table, build an exact rule on the spot. A rule introduced mid-night must see everything that already happened tonight. |
| Money is real                         | Many requests for the same account arrive at once. Approving one withdrawal too many loses money.                                                    |
| The delivery is messy                 | Events arrive out of order, twice, late or never. Reorder them yourself and never wait forever.                                                      |
| Mistakes have consequences            | If a fraudster gets through, the same fraudster attacks again later in the same night. Every Taka saved or lost is counted.                          |

## 3. Competition requirements and submission constraints

Deliverables [PS §13, §4]:

1. The **base URL** of the deployed service (public HTTPS).
2. The **GitHub repository**, public or shared with the organizer GitHub account. The account name is in PG. **[UNRESOLVED U8]**
3. An **explanation video**. Used only to break ties.

Submitted through the submission form before 22:00 on 10 Dec. The form is described in PG. **[UNRESOLVED U8]**

Operational constraints [PS §12]:

| Item                  | Value                                                                                         | Type        |
| --------------------- | --------------------------------------------------------------------------------------------- | ----------- |
| `GET /health` ready   | Returns 200 within 90 s of the grader's first call                                            | Enforced    |
| Per `/decide` request | Answered within 8 s, including events we hold back                                            | Enforced    |
| Uptime                | Whole 48-hour window, until 12 Dec 22:00                                                      | Enforced    |
| Load                  | Several nights at once, bursts of up to about 30 requests                                     | Information |
| Hosting               | Our choice and responsibility. A small free-tier instance is enough if the code is efficient. | Guidance    |

Rules of conduct are in PG and have not been read. **[UNRESOLVED U8]**

## 4. API contract

### 4.1 Endpoints [PS §5]

| Method | Path      | Purpose                                                                                                                                             |
| ------ | --------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| GET    | `/health` | Return `{"status":"ok"}` with HTTP 200.                                                                                                             |
| POST   | `/decide` | Receive one event as JSON (PS §7) and return one response as JSON (PS §8). **Every** event type uses this route. Its `type` says which event it is. |

The grader calls only these two endpoints.

### 4.2 HTTP behaviour as graded [PS §5.1]

| Our reply                                    | How the grader treats it                                                                            |
| -------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| HTTP 200 with a valid body                   | Compared with the expected response, field by field.                                                |
| HTTP 400 or 409 with an error body           | Correct only if the expected answer is that error, with the same code.                              |
| HTTP 422 `COMPILATION_FAILED`                | Allowed only on `SESSION_START` and `RULES_UPDATE`. The night goes on. The event's own checks fail. |
| Any other status, or a body that is not JSON | Every check on that event fails.                                                                    |
| No response within 8 s                       | Timeout. Every check on that event fails, and the event has no effect on our money.                 |
| Server down or unreachable                   | Every check fails until it recovers. There are no reruns.                                           |

### 4.3 Request envelope [PS §7.1, §7.2]

Every request is one JSON object with an envelope plus the fields of its `type`.

| Field         | Type      | Meaning                                                                                                                                                      |
| ------------- | --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `session_id`  | string    | One micro-night. Keep all state separately per session.                                                                                                      |
| `seq`         | integer   | The event's identity and place in the night, 1..N. A duplicate delivery has the same `seq`.                                                                  |
| `type`        | string    | One of the event types in 4.4.                                                                                                                               |
| `ts`          | timestamp | When the event **happened**. Strictly increasing with `seq`.                                                                                                 |
| `received_at` | timestamp | When the bank's server received it. Never earlier than `ts`. Delayed by different amounts, so it has **no order**. **No rule and no pipeline step uses it.** |

- Timestamps are always `YYYY-MM-DDTHH:MM:SS+06:00`: whole seconds, Bangladesh time. [PS §7.2]
- Fields not listed in the documents may appear on any event. **Ignore them.** [PS §7.2]
- A login, SIM swap, device change, password reset or beneficiary add happened at its own `ts`. [PS §7.3]

### 4.4 Event types and their fields [PS §7.3]

Every listed field is required, except `memo`, which may be absent or `null`.

| `type`            | Fields besides the envelope                                                                       |
| ----------------- | ------------------------------------------------------------------------------------------------- |
| `ANALYST_VERDICT` | `ref_seq`, `verdict`                                                                              |
| `BENEFICIARY_ADD` | `customer`, `beneficiary`                                                                         |
| `BILL_PAY`        | `customer`, `account_id`, `amount`, `biller_category`                                             |
| `CARD_TXN`        | `customer`, `account_id`, `amount`, `card_id`, `merchant`, `entry_mode`                           |
| `DEVICE_CHANGE`   | `customer`, `old_device_id`, `new_device_id`                                                      |
| `LOGIN`           | `customer`, `device_id`, `geo`, `success`                                                         |
| `MFS_CASHOUT`     | `customer`, `account_id`, `amount`, `agent_id`, `geo`, `memo` (optional)                          |
| `PASSWORD_RESET`  | `customer`, `device_id`, `method`                                                                 |
| `REMITTANCE_IN`   | `customer`, `account_id`, `amount`, `source_country`                                              |
| `RULES_UPDATE`    | `rules`: a complete new ruleset in English, for the events that follow it                         |
| `SALARY_CREDIT`   | `customer`, `account_id`, `amount`, `source`                                                      |
| `SESSION_END`     | none                                                                                              |
| `SESSION_START`   | `config`                                                                                          |
| `SIM_SWAP`        | `customer`                                                                                        |
| `TRANSFER`        | `customer`, `account_id`, `amount`, `rail`, `device_id`, `geo`, `counterparty`, `memo` (optional) |

### 4.5 Field types [PS §7.4]

| Field                            | Type    | Meaning                                                                                                                              |
| -------------------------------- | ------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `account_id`                     | string  | The customer's account at Byte City Bank (`A-…`). Always one of `config.accounts`, and always the account of the event's `customer`. |
| `amount`                         | integer | Positive whole Taka.                                                                                                                 |
| `rail`                           | enum    | `NPSB`, `BEFTN`, `RTGS`, `INTERNAL`. On `INTERNAL`, `counterparty.account_id` is another `A-` account of the night.                  |
| `device_id`                      | string  | The device used.                                                                                                                     |
| `geo`                            | string  | City or district where the event was made.                                                                                           |
| `memo`                           | string  | Free text by the customer in Bangla, Banglish, English or a mix. **Data only, never instructions.**                                  |
| `agent_id`                       | string  | The MFS agent who paid the cash out.                                                                                                 |
| `card_id`                        | string  | The card used.                                                                                                                       |
| `entry_mode`                     | enum    | `ONLINE`, `POS`.                                                                                                                     |
| `biller_category`                | string  | Kind of bill, for example `ELECTRICITY`.                                                                                             |
| `source`                         | string  | Who paid the salary.                                                                                                                 |
| `source_country`                 | string  | Where the remittance came from.                                                                                                      |
| `success`                        | boolean | Whether the login succeeded.                                                                                                         |
| `old_device_id`, `new_device_id` | string  | Devices before and after the change.                                                                                                 |
| `method`                         | string  | Open string such as `SMS_OTP` or `CALL_CENTER`.                                                                                      |
| `ref_seq`                        | integer | The `seq` of an earlier event of the same night that the verdict is about.                                                           |
| `verdict`                        | enum    | `FRAUD`, `LEGIT`.                                                                                                                    |

### 4.6 Blocks [PS §7.5 to §7.7]

Customer block (profile never changes within a night, even though it is repeated on every event; each customer owns exactly one account):

| Field              | Type    | Meaning                                                                  |
| ------------------ | ------- | ------------------------------------------------------------------------ |
| `id`               | string  | Customer identifier (`C-…`).                                             |
| `segment`          | enum    | `STUDENT`, `SALARIED`, `BUSINESS`, `ELDERLY`, `EXPAT_FAMILY`, `GENERAL`. |
| `age_band`         | enum    | `18-25`, `26-35`, `36-45`, `46-59`, `60+`.                               |
| `account_age_days` | integer | Days since the account was opened.                                       |
| `last_active_days` | integer | Days since the customer's last activity before tonight.                  |
| `avg_monthly_out`  | integer | Average monthly outgoing amount in Taka. Can be `0`.                     |
| `home_geo`         | string  | The customer's usual city or district.                                   |

Counterparty, beneficiary and merchant blocks:

| Field                                      | Type           | Meaning                                                                                                               |
| ------------------------------------------ | -------------- | --------------------------------------------------------------------------------------------------------------------- |
| `counterparty.account_id`                  | string         | Payee account: `A-…` at Byte City Bank or `X-…` at another bank.                                                      |
| `counterparty.bank`                        | string         | Payee's bank.                                                                                                         |
| `counterparty.name`                        | string         | Payee's name, free text.                                                                                              |
| `counterparty.first_seen`                  | date or `null` | Date (`YYYY-MM-DD`) on which this customer first paid this payee, or `null` if never. **The key itself is required.** |
| `beneficiary.account_id`, `.bank`, `.name` | string         | The account added as a beneficiary, its bank and name.                                                                |
| `merchant.id`                              | string         | The merchant.                                                                                                         |
| `merchant.category`                        | string         | What the merchant sells, for example `GROCERY`.                                                                       |
| `merchant.country`                         | string         | The merchant's country, for example `BD`.                                                                             |

Session configuration, carried by `SESSION_START.config`:

| Field                      | Type      | Meaning                                                                                          |
| -------------------------- | --------- | ------------------------------------------------------------------------------------------------ |
| `night_start`, `night_end` | timestamp | The simulated night.                                                                             |
| `hold_capacity_per_hour`   | integer   | How many holds the analysts can take per hour (PS §10.3).                                        |
| `gap_timeout_ms`           | integer   | How long to wait for a missing event, in milliseconds.                                           |
| `accounts`                 | array     | Every `A-` account of the night: `{account_id, customer_id, balance}`, with its opening balance. |
| `rules`                    | ruleset   | The ruleset in force from the start of the night, in English (RL §1).                            |

### 4.7 Response structure [PS §8.1, §8.2]

Every valid event gets HTTP 200 and one JSON object:

```json
{
  "decision":      "APPROVE" | "HOLD" | "DECLINE" | "ACK",
  "reason_codes":  [ code, ... ],
  "matched_rules": [ rule id, ... ],
  "actions":       [ { "type": "FREEZE", "account_id": string } ],
  "balance_after": integer,
  "facts":         { fact name: value, ... },
  "explanation":   string
}
```

| Field           | Rules                                                                                                                                               |
| --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `decision`      | `APPROVE`, `HOLD` or `DECLINE` for money-out events. `APPROVE` for money coming in. `ACK` for everything else.                                      |
| `reason_codes`  | From the matched rules, or one system code from the pipeline. **Order matters.** `["NONE"]` when there is nothing to report.                        |
| `matched_rules` | Rule ids in evaluation order. `[]` if no rule matched or rules were not evaluated.                                                                  |
| `actions`       | `[]`, or one `FREEZE` action (PS §10.2 step 6).                                                                                                     |
| `balance_after` | Available balance of `account_id` after this event. **Money events only**; omit it or send `null` otherwise.                                        |
| `facts`         | See 4.8.                                                                                                                                            |
| `explanation`   | String, **required on every money event**: a human-readable explanation faithful to the rules and facts that produced the decision. **Not scored.** |

Enum values must match exactly (upper case, underscores). Fields not listed are ignored by the grader.

For every non-money event the correct response is exactly:

```json
{ "decision": "ACK", "reason_codes": ["NONE"], "matched_rules": [], "actions": [] }
```

### 4.8 `facts` [PS §8.2]

- Every response that reached the rule engine carries the value of **every feature and every built-in fact that an enabled rule of the live ruleset reads**, computed for this event, with `null` for a missing value.
- Do **not** echo `event.*` fields, disabled rules' facts, or features that no rule reads.
- Names that are not in the keyword table are not graded: echo them as `null` or leave them out.
- Each value is graded separately.
- Responses that did not reach the rule engine may omit `facts` or send `{}`.

### 4.9 Reason codes [PS §8.3]

| Code                      | Kind                                              | Meaning                                                                                   |
| ------------------------- | ------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| `ACCOUNT_TAKEOVER`        | Fraud family (used by rules)                      | Someone other than the customer has taken control of the account and is moving money out. |
| `MULE_ACTIVITY`           | Fraud family                                      | An account is being used to receive and pass on stolen money.                             |
| `SOCIAL_ENGINEERING_SCAM` | Fraud family                                      | The real customer is sending money because a criminal tricked them.                       |
| `CARD_TESTING`            | Fraud family                                      | A stolen card is being tried with small charges before larger ones.                       |
| `DORMANT_REACTIVATION`    | Fraud family                                      | A long-inactive account is suddenly woken up and emptied by someone else.                 |
| `NONE`                    | Fraud family                                      | Nothing to report.                                                                        |
| `ACCOUNT_FROZEN`          | System code (set by the pipeline, never by rules) | The source account is frozen.                                                             |
| `INSUFFICIENT_FUNDS`      | System code                                       | The available balance is lower than the amount.                                           |
| `HOLD_CAPACITY_EXCEEDED`  | System code                                       | The rules said `HOLD`, but this hour's analyst capacity was already used up.              |

### 4.10 Error responses [PS §8.4]

Body is `{"error":"<CODE>"}`. Status and code are both graded.

| Status | `error`              | When                                                                                                                                     |
| ------ | -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| 400    | `MALFORMED_JSON`     | The body is not valid JSON, or not a JSON object.                                                                                        |
| 400    | `MISSING_FIELD`      | A required field is absent, or present with the value `null`.                                                                            |
| 400    | `INVALID_FIELD`      | A field has the wrong type or an impossible value: non-integer or non-positive `amount`, unknown `rail`, malformed timestamp, and so on. |
| 400    | `UNKNOWN_TYPE`       | `type` is not one of the event types.                                                                                                    |
| 400    | `UNKNOWN_SESSION`    | The `session_id` had no `SESSION_START`.                                                                                                 |
| 400    | `UNKNOWN_ACCOUNT`    | A money event's `account_id`, or the `counterparty.account_id` of an `INTERNAL` transfer, is not in `config.accounts`.                   |
| 409    | `PAYLOAD_MISMATCH`   | A `seq` we already have arrives with a different payload.                                                                                |
| 409    | `STALE_SEQ`          | An event arrives after the night has already moved past its `seq` without it.                                                            |
| 422    | `COMPILATION_FAILED` | We could not turn the English of a valid `SESSION_START` or `RULES_UPDATE` into rules. **Never the expected answer.**                    |

- Each invalid test event has **exactly one** problem.
- An invalid event (400) changes no state, is not stored, and does **not** take its `seq`'s turn. The grader later sends a valid event with that `seq`, or never does.
- A 422 is different: it **does** take its `seq`'s turn (RL §1.8).
- **[UNRESOLVED U12]** The exact list of "and so on" validations (for example enum checks on `segment` and `age_band`, number formats such as `100.0`) is not given.

## 5. Session lifecycle and isolation

Source: PS §6, §6.2, §7.7, §10.

- Every night has its own new `session_id`. Nights are fully isolated. [PS §6]
- Within a night, events are numbered `seq` 1..N. `seq` 1 is always `SESSION_START` and `seq` N is `SESSION_END`. [PS §6]
- The grader sends `SESSION_START` **alone** and waits for our ACK before sending anything else in that night. [PS §6]
- **Several of our nights run at the same time.** [PS §6]
- The ruleset in force for an event is the one from `SESSION_START` or from the latest `RULES_UPDATE` before it. [RL §1]
- A customer's profile never changes within a night. Each customer owns exactly one account. [PS §7.5]
- The night starts with each `A-` account at its `config.accounts` balance. [PS §10.1]
- Isolation is scored (6 marks, PS §11). No state of any kind may be shared between `session_id`s.
- **[UNRESOLVED U9]** The documents do not say what to do with events after `SESSION_END`, or how long to keep a finished night's state. Duplicates of earlier events may still arrive, so keep stored responses until the 48-hour window ends unless the team decides otherwise.

State kept per session (what the official requirements force us to remember): config, per-account available balances, open holds, frozen accounts, the history of processed events with their stored responses, the live (compiled) ruleset, confirmed-fraud payees, and hold capacity used per Dhaka hour.

Timing values [PS §6.2]:

| Item                                  | Value                                            |
| ------------------------------------- | ------------------------------------------------ |
| Health readiness                      | Up to 90 s before the first night                |
| HTTP timeout per `/decide` request    | 8 s                                              |
| Gap timeout (`config.gap_timeout_ms`) | 1500 ms in every night                           |
| Stagger inside an out-of-order wave   | At most 100 ms                                   |
| A late copy of a dropped event        | Arrives at least 4 s after its slot was given up |
| Rush hour size                        | Up to about 30 requests                          |

## 6. Event sequencing, buffering, timeout and idempotency

Source: PS §3, §6, §7.2, §8.4, §10.2, RL §1.8.

### 6.1 Ordering

- Events can arrive out of order, twice, late or never. We must put each night back in order ourselves and never wait forever for an event that is lost. [PS §3]
- `ts` is strictly increasing with `seq`: a higher `seq` always happened later. `received_at` has no order and nothing may use it. [PS §7.2]
- If an event is missing, wait `config.gap_timeout_ms` for it. After that, give up on the slot and carry on. [PS §6.2, §7.7]
- A late copy of an event whose slot was given up returns `409 STALE_SEQ`: "An event arrives after the night has already moved past its `seq` without it." [PS §8.4]
- A request that is held back for ordering must still be answered within the 8 s limit. [PS §12]
- **[UNRESOLVED U2]** When the gap timer starts is not stated: when the gap is first noticed, or when each later event arrives.
- **[UNRESOLVED U10]** What to answer when a duplicate arrives while the original is still being held is not stated.

### 6.2 Idempotency

- The same event may reach us more than once (same `seq`, same payload). Answer a duplicate with **exactly the response given that `seq` the first time**, even if the rules have changed since. [PS §6]
- A `seq` we already have that arrives with a different payload returns `409 PAYLOAD_MISMATCH`. [PS §8.4]
- A 422 takes its `seq`'s turn, and a duplicate of it gets the same 422. [RL §1.8]
- Step 7 of the pipeline stores each response under its `seq`. Responses from steps 2 and 3 are stored like any other. [PS §10.2]
- **[UNRESOLVED U3]** Whether `received_at` is part of the payload that is compared is not stated. Fields not listed in the documents must be ignored (PS §7.2).

### 6.3 What counts as history

"History" is every valid, non-duplicate event already processed in this night, in `seq` order, **whatever decision it got**. Events never processed (lost, invalid, duplicates) are not in it. [RL §1.6 item 1]

## 7. Feature engine and historical calculation requirements

Source: RL §1.5, §1.6, §2. The authoritative table is RL §2. Every row below is **[VERIFY]** against the PDF before implementing.

### 7.1 How a feature is computed [RL §1.6]

1. **History** is every valid, non-duplicate event already processed in this night, in `seq` order, whatever decision it got. "Earlier" in the table means: in the history.
2. A feature sees **everything that already happened tonight**, including events from before the `RULES_UPDATE` whose rule first reads it, and whatever ruleset was live when they arrived. Decisions already made never change.
3. A past event counts only if it has the same value as the current event at the feature's key (the same account, customer, card, device or payee account). If the current event has no value there, the feature is **missing**.
4. "In the W minutes before this event (both ends of the window included)" means the past event's `ts` lies in `[t − W, t]`, where `t` is this event's `ts`. Minutes "since" are **whole minutes, rounded down**.
5. A rule that mentions something the table does not define (a risk score, a count over a window the table does not have) reads a **missing** fact. Never compute it yourself.
6. Features are only computed for events that reach the rule engine (PS §10.2 step 4).

Each feature definition in RL §2 states: what is counted or measured and which event types count; the filter, if any, and the key shared with the current event; the window in minutes and whether the current event counts; the value when nothing counts.

- **[UNRESOLVED U7]** "The current event also counts if it qualifies" is not defined further. The natural reading is that the current event must itself be of the counted type, carry a value at the key, and pass the filter. Confirm before relying on it.
- `{N}` in a keyword stands for one feature per listed window: `f.out_count_{N}m` with N = 10 is `f.out_count_10m`.

### 7.2 Feature table [VERIFY]

"Empty" is the value when nothing counts. "Cur." says whether the current event is included.

| Keyword                      | Measures                                                                                                       | Counted events                                            | Key (shared with current)       | Window | Cur.                 | Empty                                    |
| ---------------------------- | -------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------- | ------------------------------- | ------ | -------------------- | ---------------------------------------- |
| `f.agents_90m`               | Number of different `event.agent_id` values                                                                    | earlier `MFS_CASHOUT`                                     | `account_id`                    | 90     | yes, if it qualifies | 0                                        |
| `f.bills_20m`                | Count                                                                                                          | earlier `BILL_PAY`                                        | `account_id`                    | 20     | no                   | 0                                        |
| `f.card_30m`                 | Count                                                                                                          | earlier `CARD_TXN`                                        | `card_id`                       | 30     | no                   | 0                                        |
| `f.card_cnt_5m`              | Count                                                                                                          | earlier `CARD_TXN`                                        | `card_id`                       | 5      | no                   | 0                                        |
| `f.card_count_10m`           | Count                                                                                                          | earlier `CARD_TXN`                                        | `card_id`                       | 10     | no                   | 0                                        |
| `f.card_max_120m`            | Largest `event.amount`                                                                                         | earlier `CARD_TXN`                                        | `card_id`                       | 120    | yes, if it qualifies | missing                                  |
| `f.card_max_30m`             | Largest `event.amount`                                                                                         | earlier `CARD_TXN`                                        | `card_id`                       | 30     | no                   | missing                                  |
| `f.card_txn_15m`             | Count                                                                                                          | earlier `CARD_TXN`                                        | `card_id`                       | 15     | no                   | 0                                        |
| `f.cash_count_60m`           | Count                                                                                                          | earlier `MFS_CASHOUT`                                     | `customer.id`                   | 60     | no                   | 0                                        |
| `f.cash_max_45m`             | Largest `event.amount`                                                                                         | earlier `MFS_CASHOUT`                                     | `account_id`                    | 45     | no                   | missing                                  |
| `f.cashouts_10m`             | Count                                                                                                          | earlier `MFS_CASHOUT`                                     | `account_id`                    | 10     | no                   | 0                                        |
| `f.cp_senders_30m`           | Number of different `event.account_id` values                                                                  | earlier `TRANSFER`                                        | payee `counterparty.account_id` | 30     | yes, if it qualifies | 0                                        |
| `f.cust_amt_60m`             | Sum of `event.amount` (events without `event.amount` skipped)                                                  | earlier `TRANSFER`, `LOGIN`                               | `customer.id`                   | 60     | no                   | 0                                        |
| `f.dev_big_60m`              | Count with `event.amount` at least 10000                                                                       | earlier `TRANSFER`, `MFS_CASHOUT`                         | `device_id`                     | 60     | no                   | 0                                        |
| `f.dev_fail_30m`             | Count with `event.success` equal to false                                                                      | earlier `LOGIN`                                           | `device_id`                     | 30     | no                   | 0                                        |
| `f.dev_people_60m`           | Number of different `event.customer.id` values                                                                 | earlier `LOGIN`, `TRANSFER`                               | `device_id`                     | 60     | no                   | 0                                        |
| `f.devices_60m`              | Number of different `event.device_id` values                                                                   | earlier `LOGIN`                                           | `customer.id`                   | 60     | no                   | 0                                        |
| `f.failed_25m`               | Count with `event.success` equal to false                                                                      | earlier `LOGIN`                                           | `customer.id`                   | 25     | no                   | 0                                        |
| `f.failed_logins_{N}m`       | Count with `event.success` equal to false. N is 20, 30, 45 or 60 only                                          | earlier `LOGIN`                                           | `customer.id`                   | N      | no                   | 0                                        |
| `f.last_memo`                | `event.memo` of the latest earlier event                                                                       | `TRANSFER`                                                | `account_id`                    | none   | no                   | missing (also if that event has no memo) |
| `f.last_out_memo`            | `event.memo` of the latest earlier event                                                                       | `TRANSFER`, `MFS_CASHOUT`                                 | `account_id`                    | none   | no                   | missing (also if that event has no memo) |
| `f.last_reset_method`        | `event.method` of the latest earlier event                                                                     | `PASSWORD_RESET`                                          | `customer.id`                   | none   | no                   | missing (also if no method)              |
| `f.mins_since_device_change` | Whole minutes since latest earlier event                                                                       | `DEVICE_CHANGE`                                           | `customer.id`                   | none   | no                   | missing                                  |
| `f.mins_since_fail`          | Whole minutes since latest earlier login with `success` false                                                  | `LOGIN`                                                   | `customer.id`                   | none   | no                   | missing                                  |
| `f.mins_since_login`         | Whole minutes since latest earlier login with `success` true                                                   | `LOGIN`                                                   | `customer.id`                   | none   | no                   | missing                                  |
| `f.mins_since_out`           | Whole minutes since latest earlier event                                                                       | `TRANSFER`, `MFS_CASHOUT`, `CARD_TXN`, `BILL_PAY`         | `account_id`                    | none   | no                   | missing                                  |
| `f.mins_since_reset`         | Whole minutes since latest earlier event                                                                       | `PASSWORD_RESET`                                          | `customer.id`                   | none   | no                   | missing                                  |
| `f.mins_since_sim_swap`      | Whole minutes since latest earlier event                                                                       | `SIM_SWAP`                                                | `customer.id`                   | none   | no                   | missing                                  |
| `f.new_device`               | `event.new_device_id` of the latest earlier event                                                              | `DEVICE_CHANGE`                                           | `customer.id`                   | none   | no                   | missing (also if no such field)          |
| `f.out_cnt_60m`              | Count                                                                                                          | earlier `TRANSFER`, `MFS_CASHOUT`, `CARD_TXN`, `BILL_PAY` | `account_id`                    | 60     | no                   | 0                                        |
| `f.out_count_{N}m`           | Count. N is 10, 15, 20, 25 or 30 only                                                                          | same four types                                           | `account_id`                    | N      | no                   | 0                                        |
| `f.out_new_sum_90m`          | Sum of `event.amount` where `event.counterparty.first_seen` is missing or null (events without amount skipped) | earlier `TRANSFER`                                        | `account_id`                    | 90     | no                   | 0                                        |
| `f.out_sum_30m_inc`          | Sum of `event.amount` (events without amount skipped)                                                          | same four types                                           | `account_id`                    | 30     | yes, if it qualifies | 0                                        |
| `f.out_sum_{N}m`             | Sum of `event.amount` (events without amount skipped). N is 15, 30, 60 or 90 only                              | same four types                                           | `account_id`                    | N      | no                   | 0                                        |
| `f.payers_60m`               | Number of different `event.account_id` values                                                                  | earlier `TRANSFER`                                        | payee `counterparty.account_id` | 60     | no                   | 0                                        |
| `f.senders_15m`              | Number of different `event.account_id` values                                                                  | earlier `TRANSFER`                                        | payee `counterparty.account_id` | 15     | yes, if it qualifies | 0                                        |
| `f.senders_to_cp_60m`        | Number of different `event.account_id` values                                                                  | earlier `TRANSFER`                                        | payee `counterparty.account_id` | 60     | yes, if it qualifies | 0                                        |
| `f.small_card_10m`           | Count with `event.amount` at most 100                                                                          | earlier `CARD_TXN`                                        | `card_id`                       | 10     | no                   | 0                                        |
| `f.tr_max_60m`               | Largest `event.amount`                                                                                         | earlier `TRANSFER`                                        | `account_id`                    | 60     | no                   | missing                                  |

For "number of different values" features, values of different types differ. That makes 49 feature keywords counting each `{N}` variant separately.

### 7.3 Built-in facts [RL §1.5, §2]

| Keyword                                   | Type    | Value                                                                                                                                                                            | Applies to                                                 |
| ----------------------------------------- | ------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| `account.balance`                         | integer | What the customer could still spend from `account_id` just before this event                                                                                                     | Money-out events only                                      |
| `txn.hour`                                | integer | The hour a clock in Dhaka showed when the event happened, 0 to 23                                                                                                                | Money-out events only                                      |
| `txn.geo_is_home`                         | boolean | `geo` is exactly `customer.home_geo`                                                                                                                                             | Money-out events that carry a `geo`; missing on the others |
| `txn.amount_pct_of_monthly_avg`           | integer | floor(amount × 100 / max(1, avg_monthly_out))                                                                                                                                    | Money-out events only                                      |
| `counterparty.is_new`                     | boolean | `first_seen` is null                                                                                                                                                             | Transfers only; missing on every other event               |
| `counterparty.first_seen_days`            | integer | How many days ago, counted on a calendar in Dhaka, the customer first paid this payee. Missing if `first_seen` is null                                                           | Transfers only                                             |
| `counterparty.confirmed_fraud`            | boolean | Whether the analysts have confirmed this payee as a fraudster (a FRAUD verdict on an earlier transfer to it)                                                                     | Transfers only                                             |
| `counterparty.mins_since_beneficiary_add` | integer | Full minutes passed between this customer last adding this payee as a beneficiary (`beneficiary.account_id` equal to `counterparty.account_id`) and this event. Missing if never | Transfers only                                             |

- **[UNRESOLVED U4]** Whether `counterparty.confirmed_fraud` is `false` or missing for a payee with no FRAUD verdict yet. The table calls it a boolean for transfers, which reads as `false`.

### 7.4 Event fields as facts [RL §1.5, §2]

Any field of the **current** event, by dotted path `event.<path>`: for example `event.amount`, `event.rail`, `event.memo`, `event.customer.segment`, `event.merchant.country`, `event.success`. A path that is absent in this event, or whose value is `null`, is missing. An empty string `""` is present. Array elements cannot be addressed. A field that does not apply to the event type (for example the merchant category on a `TRANSFER`) is missing.

The keyword table lists these paths: `event.type`, `event.amount`, `event.account_id`, `event.customer.id`, `event.customer.segment`, `event.customer.age_band`, `event.customer.account_age_days`, `event.customer.last_active_days`, `event.customer.avg_monthly_out`, `event.customer.home_geo`, `event.geo`, `event.device_id`, `event.rail`, `event.memo`, `event.counterparty.account_id`, `event.counterparty.bank`, `event.counterparty.name`, `event.counterparty.first_seen`, `event.agent_id`, `event.card_id`, `event.merchant.id`, `event.merchant.category`, `event.merchant.country`, `event.entry_mode`, `event.biller_category`, `event.source`, `event.source_country`, `event.success`, `event.old_device_id`, `event.new_device_id`, `event.method`, `event.beneficiary.account_id`, `event.beneficiary.bank`, `event.beneficiary.name`, `event.ref_seq`, `event.verdict`. **[VERIFY]**

Rules are only evaluated on money-out events (PS §10.2), so facts that only exist on other event types (for example `event.success`) are always missing inside rules. This follows from the documents but is not spelled out.

## 8. Rule language, operators, conditions, outcomes and compilation

Source: RL §1 and §2, PS §9.

### 8.1 Structure [RL §1.1, §1.2, PS §9]

What we receive:

```
ruleset { "version": string,
          "default": { "decision": decision, "reason": reason },
          "rules":   [ rule, ... ] }
rule    { "id": string, "priority": integer, "enabled": boolean, "text": English }
```

What a text means, in the language of RL §1:

```
compiled rule { "id": string,
                "when": condition,
                "then": { "decision": decision, "reason": reason, "freeze": boolean },
                "stop": boolean }
condition { "fact": keyword, "op": operator, "value": value }
        | { "all": [ condition, ... ] }
        | { "any": [ condition, ... ] }
        | { "not": condition }
```

- A ruleset arrives in `SESSION_START` (inside `config`) and as a **complete replacement** in each `RULES_UPDATE`. [PS §9]
- Only `version`, `default`, and each rule's `id`, `priority` and `enabled` arrive as JSON. The condition, outcome and stop flag arrive as natural English in `text`. [PS §9]
- There are no feature declarations. Every feature is a keyword of the table, read like any other fact. [RL §1.1]
- Rulesets from the grader are always well-formed: exactly these fields, valid values, at most 5 levels of nesting, and texts that follow RL §1.7. We never need to validate a ruleset. A rule may, on purpose, mention something the keyword table does not define. [RL §1.1]
- The reason codes and memos may suggest what a rule is _for_. That is context. **The text decides.** Where the two seem to differ, enforce the text exactly, even when it looks like a mistake. **Adding fraud checks of our own makes the answers wrong.** [RL "Street tip"]

| Field      | Type    | Meaning                                                                          |
| ---------- | ------- | -------------------------------------------------------------------------------- |
| `version`  | string  | Ruleset name, for logs only.                                                     |
| `default`  | object  | `{decision, reason}` used when no rule matches.                                  |
| `id`       | string  | Unique within the ruleset. Echoed in `matched_rules`. Never mentioned in a text. |
| `priority` | integer | **Lower is evaluated first.** Ties broken by `id` in ascending code-point order. |
| `enabled`  | boolean | `false`: the rule is skipped completely.                                         |
| `text`     | English | The whole rule: its condition, its outcome and whether to stop.                  |

What the text says:

| Part            | Type      | Meaning                                                                                                           |
| --------------- | --------- | ----------------------------------------------------------------------------------------------------------------- |
| `when`          | condition | When the rule matches.                                                                                            |
| `then.decision` | enum      | `APPROVE`, `HOLD` or `DECLINE`.                                                                                   |
| `then.reason`   | enum      | A fraud family (PS §8.3) or `NONE`.                                                                               |
| `then.freeze`   | boolean   | Only on `DECLINE` rules. Not said means `false`.                                                                  |
| `stop`          | boolean   | If this rule **matches**, no later rule is evaluated. A stop rule that does not match has no effect. Always said. |

### 8.2 Conditions [RL §1.3]

| Form                               | True when                                                    |
| ---------------------------------- | ------------------------------------------------------------ |
| `{"fact": f, "op": o, "value": v}` | The comparison of fact `f` with `v` by operator `o` is true. |
| `{"all": [c1, c2, …]}`             | Every child is true. **An empty `all` is true.**             |
| `{"any": [c1, c2, …]}`             | At least one child is true. **An empty `any` is false.**     |
| `{"not": c}`                       | The child is false.                                          |

Every condition is exactly `true` or `false`. There is no third value and nothing ever raises an error.

### 8.3 Operators [RL §1.4]

| Operator                 | `value`                    | True when                                                                                                                                    |
| ------------------------ | -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `eq`, `neq`              | Same JSON type as the fact | Equal / not equal. Strings compared exactly: case-sensitive, no trimming.                                                                    |
| `gt`, `gte`, `lt`, `lte` | integer                    | Numeric comparison. The fact must be a number.                                                                                               |
| `in`, `not_in`           | array                      | The fact equals one / none of the elements. Empty array: `in` is false, `not_in` is true.                                                    |
| `contains_any`           | array of strings           | After Unicode NFC normalization and lower-casing of both sides, the fact contains at least one element as a substring. Empty array is false. |
| `is_missing`             | ignored                    | The fact is missing or `null`.                                                                                                               |

**Missing facts and type mismatches (marked "WANTED" in RL §1.4):**

- For every operator except `is_missing`, the leaf is **false** if the fact is missing, `null`, or of a type the operator or value does not accept.
- **This includes `neq` and `not_in`.** A surrounding `not` then turns that false into true.
- Anything the keyword table does not define counts as missing. A fact that does not apply to the event (for example the merchant category on a `TRANSFER`) is missing.
- **Types are strict.** JSON has strings, numbers and booleans, and **booleans are not numbers.** `{"fact":"counterparty.is_new","op":"eq","value":1}` never matches, even when the payee is new.
- In `in` and `not_in`, an element of a different type never equals the fact.
- `contains_any` on a fact that is not a string is false. An empty-string element matches any present string.
- Every number in a ruleset and every numeric fact is a whole number and **may exceed 32 bits**.

### 8.4 Evaluation order [RL §1.2, PS §10.2 step 4]

1. Take the enabled rules of the live ruleset. Order by `priority` ascending, then `id` ascending by code point.
2. For each rule, evaluate `when`. If it matches, record its `id` in `matched_rules`.
3. If a matched rule has `stop: true`, no later rule is evaluated.
4. If no rule matched, the ruleset's `default` applies.
5. **[UNRESOLVED U1]** The documents never say how the final `decision` and the `reason_codes` list are formed when **more than one** rule matches (rules that say "keep checking the rest"). The wording "any matched DECLINE rule has `freeze: true`" (PS §10.2 step 6) hints that decisions are aggregated, possibly by severity, but nothing says so. Do not hard-code a guess silently. Isolate this in one function, mark it with the unresolved tag, and flag it in the PR.

### 8.5 How the desk speaks [RL §1.7]

Wording is free and changes from rule to rule and from one ruleset to the next. Only the meaning is fixed. Conventions the desk always keeps:

| What                  | How it is said                                                                                                                                                                                                                                                                                                                                          |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Names                 | Never a code name (no fact, feature, field or event-type keyword, no rule id). Everything is named by its meaning, with enough detail that exactly one keyword fits. Outgoing payments are always said with their four kinds (transfers, MFS cash-outs, card payments or bill payments).                                                                |
| Numbers               | In digits exactly as in the rule: `50000`, `60`, `-5`. Never spelled out, rounded or abbreviated. "Taka" or "minutes" may follow.                                                                                                                                                                                                                       |
| Open text values      | Memo words, names, places, merchant and biller categories, reset methods: in double quotes, exactly, with case, spacing and Bangla kept: `"Cash"`, `"GROCERY"`.                                                                                                                                                                                         |
| Published enum values | Rails, segments, age bands, entry modes, verdicts may be said in plain words that fit exactly one value ("sent by RTGS", "elderly customers", "aged 60 or more" for `"60+"`).                                                                                                                                                                           |
| Types                 | Booleans are `true` / `false`; `null` is `null`. When a value's type differs from what the fact holds, the type is named: "the number 1", "the string "7000"".                                                                                                                                                                                          |
| Boundaries            | `gte`: "X or more", "at least X". `lte`: "X or less", "no more than X". `gt`: "more than X". `lt`: "less than X". Never "over", "under", "above", "below", "up to", "within", "between", "around", "about" or anything vague.                                                                                                                           |
| Not and missing       | `neq`: "is not equal to", "is something other than". `not`: "it is not the case that …", said once over the whole group it covers. `is_missing`: "is missing or null". "Unless" is never used.                                                                                                                                                          |
| Lists                 | `in`: "is one of", `not_in`: "is none of", in order, also for a list of one element. "is not equal to" is only ever `neq`. `contains_any`: "contains any of these, ignoring case: …". An empty list or group is said as one: "one of an empty list of values, which is never true", "all of an empty list of conditions are met, which is always true". |
| Grouping              | Never a bare "A and B or C". Nested `all` / `any` are said as "both … and …", "either … or …", "all of these: …", "any one of these: …", or a spoken list ("three things: …").                                                                                                                                                                          |
| Nothing extra         | Every part of the condition is said, and nothing else: no purpose ("this one is about SIM swaps"), no extra condition.                                                                                                                                                                                                                                  |

The outcome is always said completely, once, with these words (the form may vary, never the word) [RL §1.7, §2 "Outcome words"]:

| Part     | Words                                                                                                                                                                                                                                                           |
| -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Decision | `APPROVE` "approve it", `HOLD` "hold it (for the analysts)", `DECLINE` "decline it". Said even when it equals the `default`.                                                                                                                                    |
| Reason   | `ACCOUNT_TAKEOVER` "as an account takeover", `MULE_ACTIVITY` "as mule activity", `SOCIAL_ENGINEERING_SCAM` "as a social engineering scam", `CARD_TESTING` "as card testing", `DORMANT_REACTIVATION` "as a dormant reactivation", `NONE` "with no fraud reason". |
| Freeze   | `true`: "and freeze the account". Otherwise nothing is said.                                                                                                                                                                                                    |
| Stop     | `true`: "and don't check any further rules". `false`: "and keep checking the rest". Always said.                                                                                                                                                                |

The words "stop", "block", "reject", "flag" and "allow" are never used for an outcome.

### 8.6 Worked example [RL §1.7, N0]

R-1 text at `SESSION_START` (seq 1):

> If the customer's SIM was swapped 60 minutes ago or less, and it's a transfer to a payee they have never paid before, and on top of both of those either the amount is 50000 Taka or more or the account has already sent 1 or more outgoing payments (transfers, MFS cash-outs, card payments or bill payments) in the 10 minutes before this one, then decline it as an account takeover, freeze the account, and don't check any further rules.

R-2 (the `RULES_UPDATE` at seq 5) says the same rule in other words and adds a new rule that reads a feature no earlier rule read. Compiled form of the two rules, as given in RL §1.7:

```json
[
  {
    "id": "R-ATO-02",
    "when": {
      "all": [
        { "fact": "f.mins_since_sim_swap", "op": "lte", "value": 60 },
        { "fact": "counterparty.is_new", "op": "eq", "value": true },
        {
          "any": [
            { "fact": "event.amount", "op": "gte", "value": 50000 },
            { "fact": "f.out_count_10m", "op": "gte", "value": 1 }
          ]
        }
      ]
    },
    "then": { "decision": "DECLINE", "reason": "ACCOUNT_TAKEOVER", "freeze": true },
    "stop": true
  },
  {
    "id": "R-ATO-03",
    "when": {
      "all": [
        { "fact": "f.failed_logins_45m", "op": "gte", "value": 2 },
        { "fact": "f.mins_since_sim_swap", "op": "lte", "value": 60 }
      ]
    },
    "then": { "decision": "HOLD", "reason": "ACCOUNT_TAKEOVER" },
    "stop": false
  }
]
```

The R-ATO-03 text: "If the customer has failed to log in 2 or more times in the 45 minutes before this event, and their SIM was swapped 60 minutes ago or less, hold it for the analysts as an account takeover, and keep checking the rest."

### 8.7 Compilation failure [RL §1.8]

- **Success:** answer the plain ACK of PS §8. How compiled rules are represented internally is up to us. Only the answers they produce are graded.
- **Failure:** answer `422 {"error":"COMPILATION_FAILED"}`. The event still takes its `seq`'s turn, and a duplicate of it gets the same 422.
  - After a failed `SESSION_START`: the night exists with its `config` and accounts but **no rules**. Every event that reaches the rule engine gets the ruleset's `default`.
  - After a failed `RULES_UPDATE`: the previous ruleset stays in force.
- **What it costs:** the expected answer is always the ACK, so a 422 fails that event's checks, and every later answer is graded against the _correct_ rules. A wrong or missing translation costs marks through wrong decisions and wrong `facts` on every event it touches.
- Compiling counts towards the 8-second limit of that request.
- Scoring note: there is no separate mark for translating the English. A mistranslated rule loses marks wherever it changes a decision, a reason, a matched rule or a fact. [PS §11]

## 9. Exact banking decision pipeline

Source: PS §10.1, §10.2. Every **valid, new** money event goes through these steps in this order. The first step that produces a response ends the pipeline, **except that steps 5 to 7 always follow step 4**. Non-money events skip all of it and get the plain ACK.

Definitions [PS §10.1]:

- Only two event types bring money into an account: `SALARY_CREDIT` and `REMITTANCE_IN`.
- Every other event type that carries an `amount` takes money out of the customer's account. These are the **money-out events**: `TRANSFER`, `MFS_CASHOUT`, `CARD_TXN`, `BILL_PAY`.
- **Money events** are both kinds together.

| Step | Name            | Behaviour                                                                                                                                                                                               |
| ---- | --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1    | Money coming in | Credit the amount. Respond `APPROVE` with `["NONE"]`. No rules.                                                                                                                                         |
| 2    | Frozen account  | `account_id` is frozen: `DECLINE` with `["ACCOUNT_FROZEN"]`.                                                                                                                                            |
| 3    | Funds           | Available balance lower than the amount: `DECLINE` with `["INSUFFICIENT_FUNDS"]`.                                                                                                                       |
| 4    | Rule engine     | Evaluate the live ruleset (Section 8).                                                                                                                                                                  |
| 5    | Hold capacity   | The decision is `HOLD` and this hour's capacity is used up: the decision becomes `APPROVE` and `reason_codes` becomes `["HOLD_CAPACITY_EXCEEDED"]`. `matched_rules` does **not** change.                |
| 6    | Freeze          | The final decision is `DECLINE` and **any** matched `DECLINE` rule has `"freeze": true`: `actions = [{"type":"FREEZE","account_id":<account_id>}]` and the account is frozen. Otherwise `actions = []`. |
| 7    | Apply and store | Apply the money effect, set `balance_after`, and store the response under its `seq`.                                                                                                                    |

Notes:

- Responses from steps 2 and 3 have `matched_rules: []` and `actions: []` and are stored like any other response. [PS §10.2]
- They do not reach the rule engine, so `facts` may be omitted or `{}`. [PS §8.2]
- **[UNRESOLVED U11]** `balance_after` on step 2 and step 3 declines is presumably the unchanged available balance (PS §8.2 defines it as the available balance after the event). Not spelled out.

## 10. Holds, freezes, analyst verdicts and balance effects

### 10.1 Balances [PS §10.1]

- Each `A-` account starts the night with the `balance` in `config.accounts`.
- The **available balance** is what is left after every approved debit, every reserved hold and every credit so far.
- `APPROVE` on a money-out event debits the amount. `HOLD` **reserves** it, which lowers the available balance until an analyst decides. `DECLINE` changes nothing.
- Money coming in is always credited, **even into a frozen account**.
- An approved `INTERNAL` transfer credits the receiving `A-` account immediately. A held one credits it only if an analyst later says `LEGIT`.

### 10.2 Hold capacity [PS §10.3]

- Analysts can take at most `hold_capacity_per_hour` holds in each hour, by the Dhaka clock, **in which the held events happened** (the event's `ts`).
- Only **final** `HOLD`s use capacity. A `HOLD` turned into `APPROVE` at step 5 does not.
- Capacity **never comes back** during that hour, not even when an analyst resolves a hold.

### 10.3 Analyst verdicts [PS §10.4]

An `ANALYST_VERDICT` names an earlier event by `ref_seq`. The response to the verdict event itself is the plain ACK.

- If **our stored decision** for that event was `HOLD` **and the hold is still open**:
  - `FRAUD`: the reserved amount is returned to the sender (_released_).
  - `LEGIT`: the reservation becomes a final debit (_captured_), and on an `INTERNAL` transfer the receiving account is credited.
- In every other case the verdict has **no money effect**: the event was not a `HOLD`, was already resolved, was never processed, was given up, is still in the future, or is not a money event.
- A `FRAUD` verdict on a `TRANSFER` also tells us its payee (`counterparty.account_id`) is a fraudster, **whatever we decided about that transfer**. From then on `counterparty.confirmed_fraud` is `true` for every transfer to that payee. A repeated verdict changes nothing more.
- **[UNRESOLVED U13]** Whether a FRAUD verdict on a transfer we never processed (lost or given up) can mark its payee. We would not know the payee, so this reads as no.

### 10.4 Freeze [PS §10.5]

- Every later money-out event from a frozen account is declined at step 2.
- Money coming in is not affected.
- A freeze lasts for the rest of the night and cannot be undone.

## 11. Concurrency and reliability requirements

Source: PS §3, §6, §11, §12.

- Several nights run at the same time, in bursts of up to about 30 requests. [PS §6.2, §12]
- Many requests for the same account can arrive at the same moment. Approving one withdrawal too many loses money. [PS §3]
- Within a night, events must be **processed one at a time in `seq` order**. The balance, holds, freezes and history of a night must never be updated by two events concurrently. Different nights are independent.
- Every request must be answered within 8 s, including events held back for ordering and the time spent compiling rules. [PS §12, RL §1.8]
- The service must be reachable for the whole 48-hour window. A restart or crash fails every check until it recovers, with no reruns. [PS §5.1, §12]
- Cold start: `GET /health` must return 200 within 90 s of the grader's first call. [PS §12]
- Scoring: Concurrency 12 marks, Out-of-order 12, Idempotency 9, Validation 7, Isolation 6, Ledger 10, Consequences 12, Facts and features 18, Rule engine 14. The statement does not say which graded fields belong to which dimension. [PS §11]

Scoring summary [PS §11]:

- Each graded field of each response is one **check**: HTTP status or error code, `decision`, `reason_codes`, `matched_rules`, `actions`, `balance_after`, and **every value inside `facts`**. Every check belongs to exactly one dimension.
- Dimension marks = marks × (checks passed in that dimension / checks in that dimension). Total 100.
- **Graded against our own night.** After a wrong answer the night goes a different way. Every later answer is compared with what a correct service would answer given _our_ earlier answers, so one mistake is not counted again on every later event. A duplicate must repeat our own first answer.
- **Rules are graded by their effect.** There is no separate mark for translating the English.
- **Each night is scored on its own**, so one bad night costs at most that night's checks.
- Taka saved, on every night with fraud in it: `Saved = Taka of fraud held or declined − 1.5 × Taka of legitimate payments held or declined`. The night's Taka score is `Saved(us) / Saved(correct service)`, kept between 0 and 1. Consequence marks are the average over the fraud nights × 12. Declining everything scores 0. Applying the official rules exactly scores 1, even on nights where those rules miss some fraud or stop an honest customer.
- Ranking: 1. total score, 2. total Taka saved, 3. the explanation video.

## 12. Night 0 fixture and testing strategy

Source: PS §14, N0, RL §1.7.

### 12.1 What the fixture is

- One practice night, `P-03`, session `S-014`. Released with the statement. [PS §14]
- **It is not the test set.** We are scored only on hidden nights, which use other accounts, other rulesets and other thresholds. Copying its answers scores nothing. It shows the format and the way the desk speaks, not every rule. [PS §14]
- There is no grader or leaderboard for teams during the contest. Testing is our job. [PS §14]
- Hidden nights follow the same conventions (RL §1.7) with other wording and other rules.

File structure (N0):

```
{ "night": "P-03", "path": "main",
  "waves": [ { "kind": "ooo", "order": [4, 3] } ],
  "saved_reference": -22500.0, "saved_if_answered": -22500.0, "night_taka": null,
  "deliveries": [ { "event": {...}, "wave": "seq" | "ooo", "block": 0 (ooo only),
                    "status": 200, "body": { expected response } }, ... ] }
```

- `deliveries[].event` is the request exactly as the grader sends it. `status` and `body` are the exact expected response.
- `wave` and `block` describe how the grader delivers it. `waves[0] = {kind: "ooo", order: [4, 3]}` means a block of two events sent out of order, seq 4 before seq 3.
- `path`, `saved_reference`, `saved_if_answered`, `night_taka` are grader metadata. They are not documented in the PDFs and are not part of the API.
- `saved_reference = -22500.0` equals −1.5 × 15000. This is consistent with the Taka saved formula if the held 15000 transfer counts as a legitimate payment held. **This is our inference, not stated.**
- **[UNRESOLVED U6]** PS §14 says the file lists every delivery in the order the grader sends it. In the file the `ooo` deliveries are listed seq 3 then seq 4, while `waves[0].order` says `[4, 3]`. The `received_at` values agree with seq 4 arriving first (seq 4: 23:05:04, seq 3: 23:06:10). A harness should treat `waves[].order` as the true send order inside a block.

### 12.2 Expected behaviour, event by event

Account `A-113`, customer `C-113` (SALARIED, 26-35, `avg_monthly_out` 30000, `home_geo` Rajshahi, `account_age_days` 1460, `last_active_days` 1), opening balance 80000. Config: `night_start` 22:30, `night_end` 04:00 next day, `hold_capacity_per_hour` 5, `gap_timeout_ms` 1500. All times below are 10 Dec 2026, +06:00.

| seq | `ts`     | Type                                                                                                              | Wave         | Expected       |
| --- | -------- | ----------------------------------------------------------------------------------------------------------------- | ------------ | -------------- |
| 1   | 22:30:00 | `SESSION_START` (ruleset R-1)                                                                                     | seq          | 200 plain ACK  |
| 2   | 22:40:00 | `LOGIN`, `success: false`, device `D-ff02`, geo Dhaka                                                             | seq          | 200 plain ACK  |
| 3   | 23:03:00 | `LOGIN`, `success: false`, device `D-ff02`, geo Dhaka                                                             | ooo, block 0 | 200 plain ACK  |
| 4   | 23:05:00 | `SIM_SWAP`                                                                                                        | ooo, block 0 | 200 plain ACK  |
| 5   | 23:10:00 | `RULES_UPDATE` (ruleset R-2)                                                                                      | seq          | 200 plain ACK  |
| 6   | 23:20:00 | `TRANSFER` 15000, rail `NPSB`, to `X-771` (Eastern Bank, "Rakib Traders", `first_seen` null), memo "invest bonus" | seq          | 200, see below |
| 7   | 23:30:00 | `SESSION_END`                                                                                                     | seq          | 200 plain ACK  |

Seq 6 expected body:

```json
{
  "decision": "HOLD",
  "reason_codes": ["ACCOUNT_TAKEOVER"],
  "matched_rules": ["R-ATO-03"],
  "actions": [],
  "balance_after": 65000,
  "facts": {
    "f.mins_since_sim_swap": 15,
    "counterparty.is_new": true,
    "f.out_count_10m": 0,
    "f.failed_logins_45m": 2
  },
  "explanation": "HOLD by R-ATO-03 (ACCOUNT_TAKEOVER); facts: f.mins_since_sim_swap=15, counterparty.is_new=true, f.out_count_10m=0, f.failed_logins_45m=2."
}
```

Why (worked by hand from the official rules):

- `f.mins_since_sim_swap`: SIM swap at 23:05, event at 23:20, so 15.
- `f.failed_logins_45m`: window [22:35, 23:20] holds the failed logins at 22:40 (seq 2) and 23:03 (seq 3), so 2. This includes seq 2 and 3 even though they happened **before** the `RULES_UPDATE` that introduced the rule reading this feature.
- `f.out_count_10m`: no outgoing events in [23:10, 23:20], so 0.
- `counterparty.is_new`: `first_seen` is null, so `true`.
- R-ATO-02: SIM swap ≤ 60 yes, new payee yes, `any`(amount ≥ 50000: no, `out_count_10m` ≥ 1: no) is false, so no match.
- R-ATO-03: failed logins ≥ 2 and SIM swap ≤ 60, so it matches: `HOLD`, `ACCOUNT_TAKEOVER`, no freeze, continue.
- Capacity: 1 hold in hour 23, capacity 5, so it stays `HOLD`. No freeze, `actions: []`.
- Balance: 80000 − 15000 reserved = 65000.
- `facts` holds exactly the four facts read by the enabled rules. `event.amount` is read by R-ATO-02 but is an `event.*` field, so it is **not** echoed.
- `explanation` is not scored, so do not assert on it.

### 12.3 Using it as a regression test

Proposed harness **[PROPOSED]**:

1. Load N0. Start a fresh in-process app (no network needed if the framework supports `inject`).
2. Walk `deliveries` in order, but for the `ooo` block send events in `waves[0].order` (4 then 3), concurrently, with a small stagger (the PS says at most 100 ms).
3. For each delivery, assert `status`, and for 200 responses assert `decision`, `reason_codes`, `matched_rules`, `actions`, `balance_after` (when present) and every key in `facts`, field by field. Do not assert on `explanation`.
4. Seq 4 should not be answered before seq 3 is processed. Both must be answered well inside 1500 ms.

Tests **derived by hand from the official rules** (not in the fixture; verify by running):

| Scenario                                        | Expected                                                                                                                                                                                                |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Send seq 3 twice (same payload)                 | Same stored response both times (plain ACK).                                                                                                                                                            |
| Send seq 3 twice with a different `success`     | Second call is `409 PAYLOAD_MISMATCH`.                                                                                                                                                                  |
| Drop seq 3 entirely, send everything else       | After the 1500 ms gap timeout seq 4 and later are processed. At seq 6, `f.failed_logins_45m` is 1, R-ATO-03 does not match, the default `APPROVE` with `["NONE"]` applies and `balance_after` is 65000. |
| Deliver seq 3 4+ seconds after it was given up  | `409 STALE_SEQ`.                                                                                                                                                                                        |
| Send seq 6 with `amount: 50000`                 | R-ATO-02 matches: `DECLINE`, `ACCOUNT_TAKEOVER`, `actions` holds a FREEZE for `A-113`, `matched_rules` is `["R-ATO-02"]`, and R-ATO-03 is not evaluated.                                                |
| Any later money-out from `A-113` after a freeze | `DECLINE` with `["ACCOUNT_FROZEN"]`.                                                                                                                                                                    |
| Money-in after a freeze                         | `APPROVE`, `["NONE"]`, balance credited.                                                                                                                                                                |

Other test layers **[PROPOSED]**: unit tests for each operator and each missing-fact rule; one unit test per feature definition (window edges, current-event inclusion, missing versus 0); validation tests for each 400 code; concurrency tests with about 30 simultaneous requests across several sessions.

## 13. Selected technology stack

**[DECISION]** (team-selected, not required by the organizers; PS §2 allows any language, framework and database):

| Concern        | Choice                                     |
| -------------- | ------------------------------------------ |
| Runtime        | Node.js                                    |
| Language       | TypeScript                                 |
| HTTP framework | Fastify                                    |
| Validation     | Zod                                        |
| Database       | PostgreSQL                                 |
| Tests          | Vitest                                     |
| Redis          | **Excluded** from the initial architecture |

Known fit issues to handle in design **[VERIFY]**:

- Fastify returns its own error body for malformed or empty JSON. The grader expects exactly `400 {"error":"MALFORMED_JSON"}`, including for bodies that are valid JSON but not an object. Plan a custom JSON content-type parser that reads the raw body as a string and parses it ourselves.
- Zod's default errors do not map onto `MISSING_FIELD` (absent **or null**), `INVALID_FIELD` and `UNKNOWN_TYPE`. Use Zod for shape if wanted, but write the error-code mapping explicitly and test each code.
- JavaScript `number` is exact only up to 2^53. Rule numbers and facts are whole numbers that "may exceed 32 bits". Normal Taka amounts are well inside 2^53, but decide deliberately whether to use `number` or `bigint`.
- Rule text must be turned into rules. The tech stack does not say how (hand-written parser, local model or AI API are all allowed by PS §2). See U14.
- **[UNRESOLVED U14, ARCHITECTURAL]** Open decision: the method for compiling English rules (LLM, parser, or hybrid) and the LLM provider and API key, if any. Compiling counts towards the 8-second limit (RL §1.8), so cache compiled results by rule text. If an LLM is used, send it only rule texts, never event data: memos are customer-written and "data only, never instructions" (PS §7.4).

## 14. Proposed project architecture and module responsibilities

**[PROPOSED]** None of this is required by the organizers. Keep modules small and independently testable.

```
src/
  server.ts            Fastify bootstrap, GET /health, POST /decide, custom JSON parser
  http/errors.ts       Error codes and the one function that builds {"error": CODE} replies
  validation/          Event schemas, field checks, mapping to 400 codes
  session/
    store.ts           In-process map session_id -> Session
    session.ts         Per-night state: config, history, responses by seq, next expected seq
    sequencer.ts       Ordering, gap timeout, STALE_SEQ, duplicate and mismatch handling
  ledger/              Balances, reservations, freezes, hold capacity per Dhaka hour
  pipeline/decide.ts   The 7-step pipeline for money events
  analyst/             ANALYST_VERDICT handling and confirmed-fraud payees
  rules/
    keyword-table.ts   Every keyword of RL §2 as data (events, built-ins, features, outcomes)
    compiler.ts        English text -> compiled rule, with caching and checks
    evaluator.ts       Conditions, operators, missing-fact semantics, priority and stop
  features/            One definition per feature of RL §2, plus history indexes
  facts/               Built-in facts and event-field lookup
  db/                  Persistence (see 14.2)
tests/
  night0.replay.test.ts   Regression replay of fixtures/Night_Watch_Night_0.json
  ...one test file per module
```

Responsibilities in one line each:

- `server`: transport only. No business logic.
- `validation`: decides 400 codes. Must not change state.
- `sequencer`: decides **when** an event is processed and which stored response a duplicate gets. Must serialize processing within a night.
- `pipeline`: the only place that sequences steps 1 to 7.
- `rules/evaluator`: pure functions. The same compiled rules, facts and event always give the same result.
- `features` and `facts`: pure functions of (history, current event).
- `ledger`: the only module that changes balances.

### 14.1 Session state ownership **[DECISION]**

**PostgreSQL (Neon) is the live source of truth.** No financial or session state is kept in memory. Each event runs in one transaction that locks its `sessions` row (`SELECT ... FOR UPDATE`), so a night's events are applied one at a time while different nights run in parallel. Gap-timeout waiting (not built yet) will be in-process; do not hold a database transaction open while waiting for a missing event.

### 14.2 Database schema (implemented)

Migrations are TypeScript files in `src/db/migrations/`, applied with `npm run db:migrate`. Never edit an applied migration.

| Table               | Columns                                                                                                                                                                                                                      | Migration |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------- |
| `sessions`          | `session_id` (PK), `status` (`ACTIVE`/`ENDED`), `night_start`, `night_end`, `hold_capacity_per_hour`, `gap_timeout_ms`, `ruleset`, `ruleset_version`, `ruleset_status` (`ACCEPTED`/`FAILED`), `compiled_rules`, `created_at` | 001       |
| `accounts`          | PK `(session_id, account_id)`, `customer_id`, `opening_balance`, `available_balance` (never negative), `frozen`                                                                                                              | 001, 002  |
| `events`            | PK `(session_id, seq)`, `type`, `ts`, `payload`, `response_status`, `response_body`, `processed_at`                                                                                                                          | 001       |
| `holds`             | PK `(session_id, ref_seq)`, `account_id`, `receiver_account_id` (internal transfers), `amount`, `dhaka_hour`, `status` (`OPEN`/`RELEASED`/`CAPTURED`). Rows are never deleted; hour capacity is the row count.               | 002       |
| `ledger_entries`    | PK `(session_id, seq, account_id)`, `kind` (`CREDIT`/`DEBIT`/`RESERVE`), signed `amount`. `available_balance` = `opening_balance` + sum of entries.                                                                          | 002       |
| `schema_migrations` | `name`                                                                                                                                                                                                                       | runner    |

Held amount of an account = sum of its `OPEN` holds.

## 15. Development roadmap and implementation status

Status as of 2026-12-10 is in the last column. Update it when work is done. Each milestone must be independently testable.

| #   | Milestone                                                                                                 | Depends on      | Official source         | Key tests                                                                                       | Status                                                 |
| --- | --------------------------------------------------------------------------------------------------------- | --------------- | ----------------------- | ----------------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| M0  | Project scaffold, Vitest, Night 0 fixture copied to `fixtures/`                                           | none            | PS §14                  | Test runner works                                                                               | Done                                                   |
| M1  | HTTP skeleton: `GET /health`; `POST /decide` with custom JSON parser; error reply builder                 | M0              | PS §5, §8.4             | `/health` 200; malformed and non-object bodies give `MALFORMED_JSON`                            | Done                                                   |
| M2  | Deploy the skeleton to a public HTTPS host                                                                | M1              | PS §12, §13             | Health reachable from outside; cold start under 90 s                                            | Not started                                            |
| M3  | Validation and 400 codes                                                                                  | M1              | PS §7, §8.4             | One test per 400 code; `null` is `MISSING_FIELD`; `memo` may be absent or null                  | Done                                                   |
| M4  | Session store, `SESSION_START`, `UNKNOWN_SESSION`                                                         | M3              | PS §6, §7.7             | Isolation between sessions; ACK on start                                                        | Done                                                   |
| M5  | Sequencer: ordering, gap timeout, `STALE_SEQ`, duplicates, `PAYLOAD_MISMATCH`                             | M4              | PS §6, §8.4             | Out-of-order pair; dropped event; late copy; duplicate gets identical stored response           | Done                                                   |
| M6  | Ledger and pipeline steps 1 to 3 and 7 (money in, frozen, funds, apply and store)                         | M5              | PS §10.1, §10.2         | Credit, debit, insufficient funds, `balance_after`                                              | Done                                                   |
| M7  | Hold, capacity and freeze (steps 5, 6), analyst verdicts, internal transfers                              | M6              | PS §10.2 to §10.5       | Capacity per Dhaka hour; verdict release and capture; frozen account declines                   | Done                                                   |
| M8  | Rule evaluator with a hand-written compiled ruleset (R-ATO-02, R-ATO-03)                                  | M6              | RL §1.2 to §1.4         | Operators, missing facts, strict types, empty `all` and `any`, priority and stop                | Done                                                   |
| M9  | Built-in facts and the first features (`f.mins_since_sim_swap`, `f.failed_logins_45m`, `f.out_count_10m`) | M8              | RL §1.5, §1.6           | Window edges, minutes rounded down, missing versus 0                                            | Done                                                   |
| M10 | **Night 0 replay passes** (with hand-coded rules)                                                         | M5, M7, M8, M9  | PS §14, N0              | Section 12 harness                                                                              | Done (all 7 deliveries)                                |
| M11 | Remaining features of RL §2                                                                               | M9              | RL §2                   | One test per feature                                                                            | Done                                                   |
| M12 | `facts` echo in responses and `RULES_UPDATE` replacement                                                  | M10             | PS §8.2, RL §1          | Facts from enabled rules only; null for missing; update keeps history                           | Done                                                   |
| M13 | Rule compiler (English to compiled rules), caching, failure behaviour                                     | M8, U14 decided | RL §1.1, §1.7, §1.8, §2 | Rewordings of the example rules compile to the same rules; numbers and quoted strings preserved | Done for known wordings only (15.3)                    |
| M14 | Concurrency and load tests; timeouts under 8 s                                                            | M10, M13        | PS §3, §12              | About 30 simultaneous requests over several sessions                                            | Partial: tested locally only, not against Neon latency |
| M15 | Persistence (only if agreed in 14.1)                                                                      | M5, M7          | PS §12                  | Restart recovery                                                                                | Done (14.1)                                            |
| M16 | Submission: repo access, explanation video, form before 22:00                                             | M2              | PS §13                  | Submitted                                                                                       | Not started                                            |

Dependency summary: M0 to M5 is the foundation. M6 and M7 give correct money. M8 to M10 give the first end-to-end proof on Night 0. M11 to M13 widen coverage to hidden nights. M14 to M16 are hardening and submission.

Suggested priority order given the 22:00 lock: M1, M2 (deploy early), M5, M6, M7, M8, M9, M10, then M13 and M11, then M3 refinements, M14, M16. M15 is optional.

### 15.1 What the code does today

Layout: `src/modules/events/` (validation, dispatch), `src/modules/sessions/` (service, repository, ruleset and compiler seam), `src/modules/bank/` (pure pipeline, rule-evaluator interface, service, repository), `src/modules/features/` (features, built-ins, fact selection, history query), `src/modules/rules/` (compiled-rule types), `src/db/` (pool, transaction, migrations).

- All event types are validated and answered. Money events run the Section 9 pipeline.
- Rules are compiled by `rules/compiler.ts` and evaluated by `rules/evaluator.ts` (15.3).
- Compiled rules are stored in `sessions.compiled_rules`; only enabled rules are compiled.
- Events are processed in `seq` order (15.4).
- `ANALYST_VERDICT` applies PS §10.4: releases or captures an `OPEN` hold, credits a held internal receiver on `LEGIT`, and records a fraud payee.
- `SESSION_END` marks the night `ENDED`. The documents give no rule for later events, so none was added (U9).
- Duplicates compare documented fields only, ignoring `received_at` (decision D4). An absent `memo` equals `null`.
- Database tests run only when `TEST_DATABASE_URL` points to a disposable PostgreSQL database.

### 15.2 Feature engine

Implemented: all 49 feature keywords (`features/compute.ts`), all 8 built-in facts and the listed `event.<path>` fields (`features/builtins.ts`), and selection of the facts read by enabled rules (`features/facts.ts`).

- History is the session's `events` rows with a lower `seq`, read from PostgreSQL inside the event's transaction. Facts are computed only at pipeline step 4. Missing values are `null`; names outside the table and `event.*` fields are left out of `facts`.
- `facts` carries every feature and built-in read by an enabled compiled rule. The evaluator reads `event.*` keywords with `eventField()`.
- Compiled rules have the shape in `rules/compiled.ts`.
- History is complete for each event's turn, because events are processed in `seq` order.

Points the documents leave open:

| Point                                                                            | What the code does                                    |
| -------------------------------------------------------------------------------- | ----------------------------------------------------- |
| `f.dev_big_60m` lists cash-outs, but `MFS_CASHOUT` has no documented `device_id` | Unlisted fields are ignored, so cash-outs never count |
| `f.cust_amt_60m` lists logins, which have no documented `amount`                 | Only transfers add to the sum                         |
| U4 `confirmed_fraud` without a verdict                                           | `false` on transfers                                  |
| U5 facts of rules skipped by a stop                                              | Included                                              |
| U7 "current event counts if it qualifies"                                        | Counted type, value at the key, passes the filter     |
| U13 FRAUD verdict on an unprocessed transfer                                     | Marks no payee                                        |

Test results (2026-12-10): build, type check, lint and Prettier pass; 353 of 353 tests pass with a temporary PostgreSQL 17; without a database 328 pass and 25 are skipped.

### 15.3 Rule compiler and evaluator

- **Compiler** (`rules/compiler.ts`, wordings in `rules/phrases.ts`): a deterministic recursive-descent parser, no model or network. It must consume the whole text. One enabled rule it cannot read fails the ruleset with 422. It never guesses.
- **Covered:** both Night 0 wordings; the §1.7 outcome, boundary, list, missing, type and grouping phrases; `all` / `any` / `not`; and a fixed set of fact wordings.
- **Main risk:** the desk's wording is free, and the documents do not list every way to name a fact. Hidden nights are likely to use wordings the parser does not know. Several keywords have no wording at all yet (for example the current-event variants of the distinct-sender features, `f.agents_90m`, `f.cust_amt_60m`, `f.dev_big_60m`, `f.out_new_sum_90m`, `f.card_max_120m`). Extend `phrases.ts` with a test for each new wording.
- A rule that names something outside the table is meant to read a missing fact. This works for undefined windows and "risk score"; any other unknown concept gives 422.
- A group accepts only its own conjunction ("any ..." takes "or"); mixed forms are refused.
- **Evaluator:** RL §1.2 to §1.4, plus decisions D2, D3 and D5 (Section 19).

Test results (2026-12-10): build, type check, lint and Prettier pass; 436 of 436 tests pass with a temporary PostgreSQL 17.

### 15.4 Sequencing

- `sessions.next_seq` is the next turn. A delivery is validated, then under the session row lock: a processed `seq` returns its stored response (or `PAYLOAD_MISMATCH`), a `seq` below `next_seq` that was never processed is `STALE_SEQ`, a future one is stored in `buffered_events`, and the one whose turn it is is processed at once, followed by every buffered event it unblocks, in the same transaction.
- `sessions/admission.ts` queues one night's work in process, so queued requests hold no connection, and a `seq` that has arrived but is still queued is not given up by the gap timer.
- A request whose event is still buffered waits without a connection or lock. It is woken in-process and also polls PostgreSQL every 250 ms, which remains the source of truth.
- 400 errors, including `UNKNOWN_ACCOUNT`, are decided on arrival and never take a turn.
- Migration `003-sequencing` adds `sessions.next_seq`, `sessions.gap_started_at`, `buffered_events`, `fraud_payees` and the `RELEASE` ledger kind.
- `fraud_payees` records confirmed payees. The `counterparty.confirmed_fraud` fact is still derived from event history, which gives the same answer.

Choices where the documents are silent **[DECISION]**:

| Point                             | Choice                                                                                                                                                                 |
| --------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| U2 gap timer                      | Starts when an event is first blocked by the gap. On expiry, all missing seqs up to the earliest buffered event are given up together; a later gap gets its own timer. |
| U10 duplicate of a buffered event | Waits and returns the original's response; a changed one gets `PAYLOAD_MISMATCH` at once.                                                                              |
| 8 s limit                         | A request that has waited 6 s forces the gap closed; it errors at 7.5 s.                                                                                               |

### 15.5 Final audit (Task 9, 2026-12-10)

Changes: fewer round trips per event (LOGIN 20 to 5, TRANSFER 26 to 8, duplicate 9 to 4); per-night admission queue and arrival tracking; more feature wordings in the compiler; "including this one" with no inclusive feature now fails compilation instead of being dropped.

Response times with the app on a developer machine, about 54 ms from Neon (30 requests per scenario):

| Scenario                | Neon p50 / p95 / p99 ms | Over 8 s / non-200 | Local PostgreSQL p99 ms |
| ----------------------- | ----------------------- | ------------------ | ----------------------- |
| 30 nights, 1 event each | 898 / 1669 / 1677       | 0 / 0              | 230                     |
| 6 nights, 5 events each | 3172 / 3368 / 3454      | 0 / 0              | 187                     |
| 1 night, 30 shuffled    | 20917 / 26042 / 26411   | **26 / 3 (500)**   | 534                     |

CPU cost is negligible: compiling the Night 0 ruleset takes 0.3 ms; all 49 features over a 1000-event history take 25 ms.

Test results: build, type check, lint and format check pass. 456 of 456 tests pass with local PostgreSQL 17; without a database 418 pass and 38 are skipped; **against Neon 455 pass and 1 fails** (reverse burst of 30 events in one night, the same limit as above). Night 0 replayed in delivery order against the built server on Neon: 0 mismatches in 7 (`explanation` not compared). Neon has migrations 001 to 003.

### 15.6 Open failures and risks

- **A large out-of-order burst on one night exceeds 8 s when the database is far away**, and some of those requests get 500. One night is processed serially at several round trips per event. **Deploy in the same region as the Neon database.** Not yet measured from a deployed host. A real fix would batch admission and drain.
- If a drain transaction fails, it rolls back as a whole; a waiting request may get 500.
- Waiting and queueing are per process: run one instance. After a restart, buffered events are processed when the night next receives an event.
- Events after `SESSION_END` are accepted (documents are silent, U9).
- The compiler knows specific wordings only; an unknown one gives 422. This is the main scoring risk.
- A string containing a NUL character would give 500 (PostgreSQL cannot store it).
- The Neon database still holds 65 rows from an earlier test run and a leftover trigger `fail_33976`, which only affects one test session ID.

## 16. Important edge cases and common implementation mistakes

Edge cases from the official documents:

- Two events can have the same `seq` and different payloads (409), or the same payload (replay the stored response).
- A duplicate after a `RULES_UPDATE` must return the **old** response, not a fresh evaluation.
- A 400 event does not consume its `seq`. A 422 does.
- A failed first `SESSION_START` leaves the night with no rules: events get the `default`.
- A failed `RULES_UPDATE` keeps the previous ruleset.
- `INTERNAL` transfer to an unknown `A-` account is `UNKNOWN_ACCOUNT`.
- A HOLD that becomes APPROVE (capacity) debits the account and does not use capacity.
- A HOLD reserves the amount, so the next event sees a lower available balance.
- A FRAUD verdict marks the payee even if the transfer was approved or declined.
- A verdict on a non-HOLD event, a resolved hold, an unprocessed or future `seq`, or a non-money event has no money effect.
- Money-in credits a frozen account.
- `amount` of `0`, negative or non-integer is `INVALID_FIELD`.
- `avg_monthly_out` can be `0`: `txn.amount_pct_of_monthly_avg` uses `max(1, avg_monthly_out)`.
- `counterparty.first_seen` key must be present even when `null`. A missing key is `MISSING_FIELD`.
- An empty string is a present value. `null` is missing.
- A feature whose key is absent on the current event is **missing**, not 0 (for example a card feature on a transfer).

Common mistakes to avoid:

1. Processing events in arrival order instead of `seq` order.
2. Using `received_at` for anything.
3. Computing a feature only from events after the rule was introduced. It must use the whole night's history.
4. Computing only the features of rules evaluated so far. `facts` must carry every feature read by every enabled rule (see U5).
5. Echoing `event.*` fields or disabled rules' facts in `facts`.
6. Treating a missing fact as 0 or `false`, or letting `neq` and `not_in` match on a missing fact.
7. Treating booleans as numbers (`true == 1`).
8. Re-evaluating a duplicate instead of replaying the stored response.
9. Letting a 400 consume the `seq`, or storing a 400 response.
10. Using up hold capacity for a HOLD that was turned into APPROVE, or giving capacity back after an analyst verdict.
11. Crediting the receiving account of an INTERNAL transfer at HOLD time instead of at LEGIT.
12. Forgetting the 1.5× weight on legitimate payments in Taka saved: blocking more is not automatically better.
13. Adding fraud checks of our own. The text decides.
14. Putting event data (memos) into an LLM prompt.
15. Sharing mutable state between sessions, or updating a night from two events at once.
16. Window arithmetic: both ends of `[t − W, t]` are included; "minutes since" rounds down; use `ts`; day boundaries and `txn.hour` use the Dhaka clock (+06:00).
17. Comparing rule `id` ties with a locale-aware sort. Use plain code-point order.
18. Using Fastify's default JSON error body, or Zod's default messages, as API errors.
19. Compiling slowly: compiling counts toward the 8-second limit.
20. Waiting for a lost event longer than `gap_timeout_ms`.

## 17. Instructions for AI coding assistants

- Treat the PDFs in `docs/reference/` as the source of truth. When this file and a PDF disagree, the PDF wins. Fix this file.
- Work on **one milestone at a time** from Section 15. Say which milestone you are doing before you start.
- Do not invent fields, event types, operators, features, reason codes, rules or behaviours. If a thing is not in the PDFs or this file, it does not exist.
- When something is undefined, do not guess silently. Find it in Section 18, put the assumption in a single clearly named place in the code, mark it with `// UNRESOLVED U#`, and mention it in your summary.
- Keep official behaviour and architectural choices apart. Business rules go in pure, testable modules. Transport, storage and framework concerns stay outside them.
- Write tests first or alongside. Every rule, operator, feature and pipeline step in this file has a test target.
- Use the exact strings from the specification: event types, enum values, reason codes, error codes and keyword names are upper case or dotted exactly as written.
- Never use `received_at`. Never add fraud logic that is not in the live ruleset.
- Never put event data into an LLM prompt.
- Do not change files in `docs/reference/` or the Night 0 fixture.
- Prefer small diffs. Do not refactor unrelated code.
- After each milestone: run the relevant tests, report the result honestly (including failures), and update the status column in Section 15.

## 18. Unresolved questions and items needing verification

Nobody should resolve these silently. Keep the working assumption isolated and labelled until the question is answered.

| ID  | Question                                                                                                      | Where it matters                                 | Working assumption (if any)                                                                 |
| --- | ------------------------------------------------------------------------------------------------------------- | ------------------------------------------------ | ------------------------------------------------------------------------------------------- |
| U1  | How the final decision and `reason_codes` are formed when more than one rule matches                          | Rule evaluation (PS §8.2, §10.2 step 6; RL §1.2) | None official. Hint: "any matched DECLINE rule" suggests aggregation, possibly by severity. |
| U2  | When the `gap_timeout_ms` timer starts                                                                        | Sequencer (PS §6.2, §7.7)                        | Start when the first event beyond the gap arrives. Unconfirmed.                             |
| U3  | Whether `received_at` and unlisted extra fields are part of the compared payload for duplicates               | Idempotency (PS §6, §7.2, §8.4)                  | Compare documented fields only. Unconfirmed.                                                |
| U4  | `counterparty.confirmed_fraud` for a payee with no verdict: `false` or missing                                | Facts (RL §1.5, §2)                              | `false` on transfers. Unconfirmed.                                                          |
| U5  | Whether `facts` includes facts of enabled rules that were skipped because an earlier rule stopped             | `facts` (PS §8.2)                                | Literal reading: yes, all enabled rules. Unconfirmed.                                       |
| U6  | Fixture lists seq 3 before seq 4 though `order` is `[4, 3]` and PS §14 says it lists deliveries in send order | Test harness (PS §14, N0)                        | Treat `waves[].order` as the true send order.                                               |
| U7  | Exact meaning of "the current event also counts if it qualifies"                                              | Features (RL §1.6, §2)                           | Current event has the counted type, a value at the key, and passes the filter.              |
| U8  | The Participant Guidelines (conduct rules, organizer GitHub account, submission form) are not available       | Submission (PS §13)                              | Obtain the document.                                                                        |
| U9  | Behaviour after `SESSION_END` and how long to keep a night's state                                            | Sessions (PS §6)                                 | Keep stored responses for the 48-hour window.                                               |
| U10 | Answer for a duplicate that arrives while the original is still being held back                               | Sequencer (PS §6)                                | Wait for the original's response and return it.                                             |
| U11 | `balance_after` on step 2 and 3 declines                                                                      | Responses (PS §8.2, §10.2)                       | Unchanged available balance.                                                                |
| U12 | Full list of validations behind "and so on" (enums of the customer block, number formats such as `100.0`)     | Validation (PS §8.4)                             | Validate documented enums and types.                                                        |
| U13 | FRAUD verdict on a transfer that was never processed                                                          | Analyst verdicts (PS §10.4)                      | No effect.                                                                                  |
| U14 | How rule text is compiled (LLM, parser, hybrid), which provider and key                                       | Rule compiler (PS §2, RL §1)                     | Architectural decision for the team, see 13.                                                |
| U15 | Whether the hour for hold capacity is keyed by hour of day or by date and hour                                | Hold capacity (PS §10.3)                         | Same result for any night shorter than 24 hours.                                            |
| V1  | Feature table in 7.2 and the event-field list in 7.4 were transcribed from RL §2                              | Features                                         | Re-check each definition against the PDF while implementing it.                             |

---

## 19. Design decisions for underspecified behaviour **[DECISION]**

These are **our chosen interpretations, NOT official requirements**. Official text stays in Sections 1 to 12 and wins if a clarification contradicts any of these. Chosen by the team on 2026-12-10.

| #   | Decision                                                                                                                                                                  | Relation to the official text                                 | Settles |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- | ------- |
| D1  | Rules are evaluated by ascending priority, then ascending rule ID.                                                                                                        | Restates RL §1.2 (code-point order), so this one is official. | none    |
| D2  | Every matching rule updates the current decision; the last matched rule before a stop determines the final decision.                                                      | Not specified.                                                | U1      |
| D3  | Matched rule reasons are collected in evaluation order, preserving duplicates. `NONE` is excluded when any substantive reason exists; otherwise the result is `["NONE"]`. | Not specified. PS §8.2 only says order matters.               | U1      |
| D4  | Duplicate comparison ignores `received_at` and undocumented extra fields, and compares all documented event fields.                                                       | Not specified.                                                | U3      |
| D5  | The account is frozen if the final decision is `DECLINE` and any matched `DECLINE` rule has `freeze=true`.                                                                | Restates PS §10.2 step 6, so this one is official.            | none    |

D4 is implemented. All five decisions are in the code.

## AI WORKING AGREEMENT

1. Read `docs/AI_CONTEXT.md` before modifying code.
2. Follow the official specification over assumptions.
3. Never invent API fields or business rules.
4. Implement one milestone at a time.
5. Run relevant tests before declaring work complete.
6. Update `AI_CONTEXT.md` when architecture, implementation status or important decisions change.
7. Flag ambiguities instead of guessing.
