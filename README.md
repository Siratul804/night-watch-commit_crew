# Night Watch

### Deterministic Banking Fraud Detection & Transaction Decision Engine

**Built by commit_crew**

**RUET CSE Fest 2K27 — Byte City AI Hackathon | Mission 01**

<p align="center">
  <strong>Live API:</strong>
  <a href="https://night-watch-commit-crew-8xfk.onrender.com">
    https://night-watch-commit-crew-8xfk.onrender.com
  </a>
</p>

---

## Overview

Night Watch is a stateful, event-driven banking fraud-decision engine that processes simulated banking events, evaluates natural-language fraud rules, manages account balances and transaction holds, and returns deterministic decisions through a REST API.

It is designed to handle concurrent banking activity, duplicate deliveries, out-of-order events, and financial state consistency across isolated banking sessions.

The system evaluates transactions using historical customer activity, computed risk features, counterparty information, and configurable banking rules.

Every money-out transaction receives one of three decisions:

- **APPROVE** — Authorize the transaction.
- **HOLD** — Reserve the transaction amount for analyst review.
- **DECLINE** — Reject the transaction.

Non-money events are acknowledged with `ACK`.

Night Watch focuses on deterministic decision-making, explainable outcomes, reliable event processing, and persistent financial state.

---

## Live API

Night Watch is deployed as a public HTTPS service on Render.

**Production Base URL**

```text
https://night-watch-commit-crew-8xfk.onrender.com
```

| Method | Endpoint | Full URL | Description |
|---|---|---|---|
| GET | `/health` | [Open Health Check](https://night-watch-commit-crew-8xfk.onrender.com/health) | Checks service availability |
| POST | `/decide` | `https://night-watch-commit-crew-8xfk.onrender.com/decide` | Processes banking events |

All API requests use the production base URL.

---

## Table of Contents

1. [Overview](#overview)
2. [Core Capabilities](#core-capabilities)
3. [Technology Stack](#technology-stack)
4. [System Architecture](#system-architecture)
5. [Event Processing Workflow](#event-processing-workflow)
6. [API Reference](#api-reference)
7. [Request Structure](#request-structure)
8. [Response Structure](#response-structure)
9. [Supported Event Types](#supported-event-types)
10. [Banking Decision Pipeline](#banking-decision-pipeline)
11. [Hold Management](#hold-management)
12. [Analyst Verdicts](#analyst-verdicts)
13. [Event Sequencing & Idempotency](#event-sequencing--idempotency)
14. [Batch Processing](#batch-processing)
15. [Rule Engine](#rule-engine)
16. [Feature Engine](#feature-engine)
17. [Database Architecture](#database-architecture)
18. [Error Handling](#error-handling)
19. [Project Structure](#project-structure)
20. [Getting Started](#getting-started)
21. [Environment Variables](#environment-variables)
22. [Database Migrations](#database-migrations)
23. [Testing & Verification](#testing--verification)
24. [Performance](#performance)
25. [Deployment](#deployment)
26. [Engineering Principles](#engineering-principles)
27. [Team](#team)

---

# 1. Core Capabilities

| Capability | Description |
|---|---|
| Event-driven processing | Processes multiple banking event types through a unified API. |
| Session isolation | Maintains independent banking state for every session. |
| Rule compilation | Converts supported natural-language fraud rules into deterministic executable conditions. |
| Feature engineering | Computes historical transaction features and built-in banking facts. |
| Fraud detection | Evaluates rules against customer activity and transaction context. |
| Transaction management | Handles approvals, declines, holds, and account freezes. |
| Event sequencing | Buffers out-of-order events and processes them in sequence order. |
| Idempotency | Returns the original response for identical duplicate deliveries. |
| Batch processing | Groups queued events for a session to reduce database round trips while preserving event order. |
| Analyst verdicts | Resolves held transactions through FRAUD and LEGIT verdicts. |
| Financial ledger | Records financial effects and transaction state changes. |
| Persistent storage | Uses PostgreSQL through Neon for durable application state. |
| Concurrent processing | Supports concurrent activity across independent banking sessions. |

---

# 2. Technology Stack

| Layer | Technology | Purpose |
|---|---|---|
| Runtime | Node.js 22.12+ | JavaScript runtime |
| Language | TypeScript | Type-safe application development |
| HTTP Framework | Fastify | API routing and request handling |
| Validation | Zod | Request and configuration validation |
| Database | PostgreSQL | Persistent banking and event state |
| Database Hosting | Neon | Managed cloud PostgreSQL |
| Database Driver | `pg` | PostgreSQL connection pooling |
| Testing | Vitest | Unit and integration testing |
| Code Quality | ESLint | Code linting |
| Formatting | Prettier | Consistent code formatting |
| Deployment | Render | Public HTTPS API hosting |

The decision engine is deterministic. Financial authorization decisions are produced by explicit rules and computed features rather than probabilistic AI-generated transaction decisions.

---

# 3. System Architecture

Night Watch follows a modular backend architecture. Each major responsibility is separated into an independent module.

## High-Level Architecture

```mermaid
flowchart TD
    CLIENT["Banking Event Source / Grader"]
    API["Fastify HTTP API"]
    VALIDATE["Request Validation"]
    SESSION["Session Management"]
    SEQUENCE["Event Sequencer & Batch Processor"]
    FEATURES["Feature Calculation Engine"]
    RULES["Rule Compiler & Evaluator"]
    BANK["Banking Decision Engine"]
    ANALYST["Analyst Verdict Handler"]
    DB[("Neon PostgreSQL")]

    CLIENT --> API
    API --> VALIDATE
    VALIDATE --> SESSION
    SESSION --> SEQUENCE

    SEQUENCE <--> DB
    SEQUENCE --> FEATURES
    FEATURES <--> DB
    FEATURES --> RULES
    RULES --> BANK
    BANK <--> DB

    ANALYST <--> DB
    SEQUENCE --> ANALYST

    BANK --> API
    ANALYST --> API
    API --> CLIENT
```

## Architectural Components

| Component | Responsibility |
|---|---|
| API Layer | Exposes health and decision endpoints. |
| Validation Layer | Validates event types, required fields, timestamps, and values. |
| Session Manager | Creates and isolates independent banking sessions. |
| Event Processor | Handles incoming banking events. |
| Event Sequencer | Handles event ordering, buffering, duplicates, and stale events. |
| Batch Processor | Processes consecutive queued events under controlled session-level locking and database transactions. |
| Feature Engine | Computes historical features and built-in facts for rule evaluation. |
| Rule Compiler | Parses supported natural-language rules into executable structures. |
| Rule Evaluator | Evaluates enabled rules according to priority and matching conditions. |
| Banking Engine | Applies approval, decline, hold, freeze, and balance operations. |
| Analyst Handler | Resolves pending holds and records fraud verdicts. |
| Database Layer | Persists sessions, accounts, events, holds, and ledger entries. |

## Architectural Design

The application uses PostgreSQL as its persistent source of truth.

Financial state is not dependent on process-local memory. Database transactions maintain consistency between account balances, reservations, ledger entries, event processing state, and stored responses.

---

# 4. Event Processing Workflow

Every event submitted to `/decide` follows the appropriate processing path.

```mermaid
flowchart TD
    A["Receive Banking Event"] --> B["Validate Request"]
    B --> C{"Valid Request?"}

    C -->|No| D["Return Validation Error"]
    C -->|Yes| E["Identify Session"]

    E --> F["Check Sequence & Duplicate"]
    F --> G{"Processable Now?"}

    G -->|Future Sequence| H["Buffer Event"]
    G -->|Expected Sequence| I["Processable Events"]

    H --> I
    I --> J["Batch Consecutive Events"]
    J --> K["Read Account State & History"]
    K --> L["Calculate Features & Facts"]
    L --> M["Evaluate Active Rules"]
    M --> N["Apply Banking Decision"]
    N --> O["Persist State & Response"]
    O --> P["Return JSON Response"]
```

## Processing Stages

1. **Receive:** Accept a JSON banking event.
2. **Validate:** Check the event envelope, event type, and required fields.
3. **Identify:** Resolve the session and account context.
4. **Sequence:** Identify duplicates, stale events, and future events.
5. **Buffer:** Wait for missing sequence numbers when necessary.
6. **Batch:** Process consecutive available events in sequence order.
7. **Context:** Read account state and relevant event history.
8. **Features:** Calculate the features and facts required by enabled rules.
9. **Evaluate:** Execute the active compiled ruleset.
10. **Decide:** Apply the banking decision pipeline.
11. **Persist:** Store event responses and financial state changes.
12. **Respond:** Return the appropriate JSON response.

---

# 5. API Reference

Night Watch exposes two public API endpoints.

## Endpoint Summary

| Method | Endpoint | Request Body | Successful Response | Purpose |
|---|---|---|---|---|
| GET | `/health` | None | `{"status":"ok"}` | Health check |
| POST | `/decide` | Banking event JSON | Decision JSON | Process banking events |

**Production Base URL**

```text
https://night-watch-commit-crew-8xfk.onrender.com
```

---

## 5.1 GET `/health`

Checks whether the application is running and ready to receive requests.

### Request

```http
GET /health
```

### cURL

```bash
curl -i https://night-watch-commit-crew-8xfk.onrender.com/health
```

### Response

**HTTP 200 OK**

```json
{
  "status": "ok"
}
```

The health endpoint does not depend on a database query.

---

## 5.2 POST `/decide`

The main decision endpoint.

All event types, including session initialization, transactions, rule updates, and analyst verdicts, are submitted through this endpoint.

### Request

```http
POST /decide
Content-Type: application/json
```

### Production URL

```text
https://night-watch-commit-crew-8xfk.onrender.com/decide
```

### Example 1: SESSION_START

Creates a new isolated banking session and initializes its accounts, configuration, and ruleset.

**Request**

```json
{
  "session_id": "smoke-1",
  "seq": 1,
  "type": "SESSION_START",
  "ts": "2026-12-10T22:30:00+06:00",
  "received_at": "2026-12-10T22:30:00+06:00",
  "config": {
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
}
```

**Response — HTTP 200**

```json
{
  "decision": "ACK",
  "reason_codes": ["NONE"],
  "matched_rules": [],
  "actions": []
}
```

### Example 2: TRANSFER

Requests a transfer from a customer's account.

**Request**

```json
{
  "session_id": "smoke-1",
  "seq": 2,
  "type": "TRANSFER",
  "ts": "2026-12-10T22:40:00+06:00",
  "received_at": "2026-12-10T22:40:02+06:00",
  "customer": {
    "id": "C-113",
    "segment": "SALARIED",
    "age_band": "26-35",
    "account_age_days": 1460,
    "last_active_days": 1,
    "avg_monthly_out": 30000,
    "home_geo": "Rajshahi"
  },
  "account_id": "A-113",
  "amount": 15000,
  "rail": "NPSB",
  "device_id": "D-ff02",
  "geo": "Dhaka",
  "counterparty": {
    "account_id": "X-771",
    "bank": "Eastern Bank",
    "name": "Rakib Traders",
    "first_seen": null
  },
  "memo": "transfer payment"
}
```

**Illustrative Response — HTTP 200**

```json
{
  "decision": "HOLD",
  "reason_codes": ["ACCOUNT_TAKEOVER"],
  "matched_rules": ["R-ATO-03"],
  "actions": [],
  "balance_after": 65000,
  "facts": {
    "f.failed_logins_45m": 2,
    "f.mins_since_sim_swap": 15,
    "counterparty.is_new": true
  },
  "explanation": "The transaction matched an account takeover rule and was held for analyst review."
}
```

The example illustrates the response structure. Actual decisions, facts, and matched rules depend on the active ruleset and session history.

### Example 3: Non-Money Event

Events such as LOGIN, SIM_SWAP, DEVICE_CHANGE, PASSWORD_RESET, and BENEFICIARY_ADD are acknowledged.

**Response — HTTP 200**

```json
{
  "decision": "ACK",
  "reason_codes": ["NONE"],
  "matched_rules": [],
  "actions": []
}
```

---

# 6. Request Structure

Every event uses a common envelope and event-specific fields.

## Common Event Envelope

| Field | Type | Description |
|---|---|---|
| `session_id` | string | Unique identifier for a simulated banking night. |
| `seq` | integer | Event sequence number within the session. |
| `type` | string | Event type. |
| `ts` | timestamp | Time when the event occurred. |
| `received_at` | timestamp | Time when the event was received. |

Timestamps use ISO 8601 format.

Example:

```text
2026-12-10T22:30:00+06:00
```

The event type determines the additional required fields.

---

# 7. Response Structure

Every successfully accepted event returns a JSON response.

## Response Fields

| Field | Type | Description |
|---|---|---|
| `decision` | string | `APPROVE`, `HOLD`, `DECLINE`, or `ACK`. |
| `reason_codes` | string array | Fraud reason codes or system decision codes. |
| `matched_rules` | string array | IDs of matched rules in evaluation order. |
| `actions` | array | Actions resulting from the decision, such as account freezing. |
| `balance_after` | number | Available account balance after a money event. |
| `facts` | object | Features and built-in facts read by enabled rules. |
| `explanation` | string | Human-readable explanation for a money decision. |

`balance_after` and `explanation` are applicable to money events.

Facts depend on the rules evaluated for the event.

## Decision Values

| Decision | Meaning |
|---|---|
| `APPROVE` | The transaction is approved. |
| `HOLD` | The transaction amount is reserved pending analyst review. |
| `DECLINE` | The transaction is rejected. |
| `ACK` | A non-money event is acknowledged. |

---

# 8. Supported Event Types

All event types are submitted through `POST /decide`.

| Event Type | Category | Description |
|---|---|---|
| `SESSION_START` | Session | Initializes a new banking night. |
| `SESSION_END` | Session | Ends a banking night. |
| `RULES_UPDATE` | Rules | Replaces the active ruleset. |
| `LOGIN` | Security | Records a successful or failed login. |
| `SIM_SWAP` | Security | Records a SIM replacement. |
| `DEVICE_CHANGE` | Security | Records a device change. |
| `PASSWORD_RESET` | Security | Records a password reset. |
| `BENEFICIARY_ADD` | Security | Records a new beneficiary. |
| `TRANSFER` | Money-out | Processes a bank transfer. |
| `MFS_CASHOUT` | Money-out | Processes a mobile financial service cash-out. |
| `CARD_TXN` | Money-out | Processes a card transaction. |
| `BILL_PAY` | Money-out | Processes a bill payment. |
| `SALARY_CREDIT` | Money-in | Credits salary payments. |
| `REMITTANCE_IN` | Money-in | Credits incoming remittances. |
| `ANALYST_VERDICT` | Analyst | Resolves an earlier held transaction. |

---

# 9. Banking Decision Pipeline

Every valid money event follows a deterministic banking pipeline.

## Money-In Events

Two event types always credit an account:

- `SALARY_CREDIT`
- `REMITTANCE_IN`

They are approved with reason code `NONE` and do not go through fraud-rule evaluation.

Incoming salary and remittance credits are permitted even when the receiving account is frozen.

## Money-Out Events

Money-out events follow these checks in order:

1. **Frozen account:** Decline with `ACCOUNT_FROZEN`.
2. **Insufficient funds:** Decline with `INSUFFICIENT_FUNDS`.
3. **Rule evaluation:** Evaluate the active ruleset.
4. **Hold capacity:** Convert HOLD to APPROVE if the hourly analyst capacity is exhausted.
5. **Freeze:** Freeze the account when the final decision is DECLINE and a matched DECLINE rule requests freezing.
6. **Apply and persist:** Update balances, reservations, ledger entries, and stored responses.

## Decision Pipeline

```mermaid
flowchart TD
    A["Money-Out Event"] --> B{"Account Frozen?"}
    B -->|Yes| C["DECLINE: ACCOUNT_FROZEN"]
    B -->|No| D{"Sufficient Available Balance?"}
    D -->|No| E["DECLINE: INSUFFICIENT_FUNDS"]
    D -->|Yes| F["Evaluate Active Rules"]
    F --> G{"Final Decision"}
    G -->|APPROVE| H["Debit Account"]
    G -->|HOLD| I{"Hold Capacity Available?"}
    I -->|No| J["APPROVE: HOLD_CAPACITY_EXCEEDED"]
    I -->|Yes| K["Reserve Transaction Amount"]
    G -->|DECLINE| L["Check Freeze Rule"]
    L --> M["Freeze if Required"]
    H --> N["Persist Ledger & Response"]
    J --> N
    K --> N
    M --> N
```

## Financial Effects

| Decision | Account Effect |
|---|---|
| APPROVE | Debits the transaction amount. |
| HOLD | Reserves the transaction amount and reduces available balance. |
| DECLINE | Does not change the account balance. |

The available balance accounts for approved debits, reservations, and credits.

---

# 10. Hold Management

A HOLD decision reserves the transaction amount while awaiting an analyst verdict.

### Hold Capacity

- Holds are limited by `hold_capacity_per_hour`.
- Capacity is calculated using the Dhaka clock.
- Only final HOLD decisions consume capacity.
- Capacity does not return when a hold is resolved.
- If capacity is exhausted, a would-be HOLD becomes APPROVE with reason `HOLD_CAPACITY_EXCEEDED`.

### Hold Lifecycle

```mermaid
flowchart TD
    A["Transaction Matches HOLD Rule"] --> B["Reserve Funds"]
    B --> C["Create Hold Record"]
    C --> D{"Analyst Verdict"}
    D -->|FRAUD| E["Release Reservation"]
    D -->|LEGIT| F["Capture Reservation"]
    F --> G["Credit Internal Receiver if Applicable"]
```

---

# 11. Analyst Verdicts

An `ANALYST_VERDICT` resolves a previously held event.

| Verdict | Effect |
|---|---|
| `FRAUD` | Releases the reserved amount back to the sender. |
| `LEGIT` | Captures the reserved amount as a final debit. |
| `LEGIT` on INTERNAL transfer | Also credits the receiving account. |

Additional behaviour:

- A FRAUD verdict on a transfer marks its payee as a confirmed fraudster.
- Future transfers to that payee receive the corresponding fraud context.
- Repeated verdicts do not apply financial effects more than once.
- Verdicts on events that were not open holds do not change money.

---

# 12. Event Sequencing & Idempotency

Banking events can arrive out of order, more than once, or after a delay.

Night Watch maintains sequence state independently for each session.

## Sequencing Behaviour

| Scenario | Behaviour |
|---|---|
| Expected sequence arrives | Process the event. |
| Future sequence arrives | Buffer until the missing event arrives or the gap timeout expires. |
| Identical duplicate | Return the original stored response. |
| Same sequence with a different documented payload | Return `409 PAYLOAD_MISMATCH`. |
| Event arrives after its sequence was given up | Return `409 STALE_SEQ`. |
| Unknown session | Return `400 UNKNOWN_SESSION`. |

The configured `gap_timeout_ms` determines how long the service waits for a missing event.

## Idempotency

Each processed event has a stored response associated with its sequence.

A duplicate event does not repeat its financial effects.

The duplicate comparison ignores differences in `received_at` and undocumented additional fields, while documented event fields determine payload identity.

---

# 13. Batch Processing

Night Watch uses controlled batch processing to reduce database round trips during event bursts.

Requests queued for the same session can be handled together under a session-level lock.

### Batch Processing Workflow

1. Acquire the session lock.
2. Collect processable queued deliveries.
3. Identify consecutive events in sequence order.
4. Process the events sequentially within a controlled database transaction.
5. Persist each event's response and financial effects.
6. Commit the batch atomically.
7. Roll back the batch if processing fails, then retry the events individually.

### Correctness Guarantees

Batching does not:

- Disable sequence validation.
- Allow events to skip missing sequence numbers.
- Apply financial effects twice.
- Allow same-session financial events to execute out of sequence.
- Replace PostgreSQL with in-memory financial state.

The goal is to reduce repeated database operations without sacrificing ordering, idempotency, or financial consistency.

---

# 14. Rule Engine

Night Watch uses a deterministic rule compiler and evaluator.

Rules arrive as natural-language descriptions and are translated into executable conditions based on the official Rule Language specification.

## Rule Structure

A ruleset contains:

- `version`
- `default`
- `rules`

Each rule contains:

- `id`
- `priority`
- `enabled`
- `text`

## Rule Evaluation

The engine:

1. Reads the active ruleset.
2. Uses enabled rules.
3. Evaluates rules in ascending priority, then ascending rule ID.
4. Evaluates supported conditions and logical operators.
5. Records matched rule IDs.
6. Applies configured decisions, reasons, freeze actions, and stop behaviour.
7. Returns the facts required by the rules evaluated.

## Supported Decision Outcomes

- `APPROVE`
- `HOLD`
- `DECLINE`

## Rule Updates

`RULES_UPDATE` replaces the active ruleset.

- A successfully compiled ruleset becomes active for subsequent events.
- A failed compilation returns HTTP 422 with `COMPILATION_FAILED`.
- A failed update preserves the previous active ruleset.

The compiler supports recognized rule-language patterns. Unrecognized natural-language wording is rejected rather than interpreted probabilistically.

---

# 15. Feature Engine

The feature engine calculates historical customer and transaction indicators used by the rule evaluator.

It reads session event history from PostgreSQL and computes the features required by enabled rules.

### Feature Categories

| Category | Examples |
|---|---|
| Login activity | Failed login counts and recent authentication activity. |
| Device activity | New device indicators and device-related event history. |
| SIM activity | Time since the most recent SIM swap. |
| Transaction activity | Transaction counts and amounts over rolling time windows. |
| Counterparty activity | New beneficiary and confirmed fraud indicators. |
| Cash-out activity | Cash-out counts and transaction patterns. |
| Card activity | Card transaction counts and amounts. |
| Customer activity | Customer transaction history and activity indicators. |
| Geographic context | Home geography and transaction location indicators. |

### Feature Calculation Principles

- Historical features are calculated from the relevant session history.
- Feature windows use event timestamps.
- Event history is isolated by session.
- Features are calculated according to the official feature definitions.
- Enabled rules determine which facts need to be returned.
- Missing values are represented according to the applicable fact definition.

---

# 16. Database Architecture

Night Watch uses PostgreSQL hosted on Neon as its persistent source of truth.

The database stores session-specific banking state and event-processing records.

## Main Data Areas

| Data Area | Responsibility |
|---|---|
| Sessions | Session configuration, lifecycle, and sequencing state. |
| Accounts | Account balances and account-level state. |
| Events | Event history, sequence information, and stored responses. |
| Holds | Reserved transaction amounts and analyst resolution state. |
| Ledger Entries | Persistent records of financial changes. |
| Ruleset State | Active ruleset and version information. |
| Schema Migrations | Tracks applied database migrations. |

## Transaction Consistency

Financial state changes and their associated records are persisted transactionally.

Examples include:

- Applying a debit and writing its ledger entry.
- Reserving funds and recording a HOLD response.
- Releasing or capturing a hold.
- Crediting the receiving account after an eligible internal transfer.
- Storing event responses and sequencing progress.

This prevents partial financial updates from being treated as completed transactions.

## Migrations

Database migrations are versioned and applied in order.

```text
001-sessions
002-banking
003-sequencing
```

---

# 17. Error Handling

Invalid requests return structured JSON error responses.

| HTTP Status | Error Code | Meaning |
|---|---|---|
| 400 | `MALFORMED_JSON` | Invalid JSON or non-object request body. |
| 400 | `MISSING_FIELD` | Required field is missing or null. |
| 400 | `INVALID_FIELD` | Field has an invalid type or value. |
| 400 | `UNKNOWN_TYPE` | Event type is not supported. |
| 400 | `UNKNOWN_SESSION` | Session has not been initialized. |
| 400 | `UNKNOWN_ACCOUNT` | Referenced account does not exist in the session. |
| 409 | `PAYLOAD_MISMATCH` | Existing sequence number has a different payload. |
| 409 | `STALE_SEQ` | Event arrived after its sequence was given up. |
| 422 | `COMPILATION_FAILED` | A valid ruleset could not be compiled. |

### Example Error Response

```json
{
  "error": "UNKNOWN_SESSION"
}
```

---

# 18. Project Structure

```text
night-watch/
│
├── docs/
│   └── AI_CONTEXT.md
│
├── fixtures/
│   └── night-0.json
│
├── migrations/
│   ├── 001-sessions.sql
│   ├── 002-banking.sql
│   └── 003-sequencing.sql
│
├── src/
│   ├── app.ts
│   ├── server.ts
│   │
│   ├── config/
│   │   └── env.ts
│   │
│   ├── plugins/
│   │   └── database.ts
│   │
│   ├── routes/
│   │   ├── health.route.ts
│   │   └── decide.route.ts
│   │
│   ├── modules/
│   │   ├── sessions/
│   │   ├── events/
│   │   ├── sequencing/
│   │   ├── rules/
│   │   ├── features/
│   │   ├── banking/
│   │   └── analysts/
│   │
│   ├── shared/
│   │   ├── types/
│   │   ├── errors/
│   │   └── utils/
│   │
│   └── scripts/
│
├── tests/
│   ├── unit/
│   └── integration/
│
├── .env.example
├── .gitignore
├── package.json
├── tsconfig.json
└── README.md
```

---

# 19. Getting Started

## Requirements

- Node.js 22.12 or newer
- npm
- PostgreSQL database
- Neon account or another PostgreSQL-compatible database

## 1. Clone the Repository

```bash
git clone https://github.com/Siratul804/night-watch-commit_crew.git

cd night-watch-commit_crew
```

## 2. Install Dependencies

```bash
npm install
```

## 3. Configure Environment Variables

Create a local environment file:

```bash
cp .env.example .env
```

Configure the database connection:

```env
DATABASE_URL=postgresql://username:password@host/database?sslmode=require
```

Use your own Neon connection string.

Never commit `.env` or expose database credentials.

## 4. Check Database Connectivity

```bash
npm run db:check
```

## 5. Apply Database Migrations

```bash
npm run db:migrate
```

## 6. Start the Development Server

```bash
npm run dev
```

The service listens on the configured `HOST` and `PORT`.

---

# 20. Environment Variables

| Variable | Required | Description |
|---|---|---|
| `DATABASE_URL` | Yes | PostgreSQL / Neon connection string. |
| `NODE_ENV` | No | Application environment. |
| `HOST` | No | Server bind address. |
| `PORT` | No | Server port; hosting platforms may provide this automatically. |
| `TEST_DATABASE_URL` | Testing only | PostgreSQL connection used by database-dependent tests, when configured. |

Environment variables provided by the hosting environment take precedence over local environment files.

---

# 21. Database Migrations

Run migrations:

```bash
npm run db:migrate
```

Check database connectivity:

```bash
npm run db:check
```

For a built application, migrations can also be executed using:

```bash
node dist/scripts/db-migrate.js
```

Migrations must be applied before the service processes banking events against a new database.

---

# 22. Testing & Verification

Night Watch uses Vitest for unit and integration testing.

## Available Commands

| Command | Description |
|---|---|
| `npm run dev` | Starts the development server. |
| `npm run build` | Compiles the TypeScript application. |
| `npm start` | Starts the production server. |
| `npm test` | Runs the test suite. |
| `npm run test:watch` | Runs tests in watch mode. |
| `npm run typecheck` | Runs TypeScript type checking. |
| `npm run lint` | Runs ESLint. |
| `npm run format:check` | Checks formatting with Prettier. |
| `npm run db:check` | Checks database connectivity. |
| `npm run db:migrate` | Applies pending database migrations. |

## Test Coverage

| Test Area | What It Verifies |
|---|---|
| API Validation | Required fields, invalid values, malformed requests, and unknown event types. |
| Session Management | Session creation, isolation, and lifecycle. |
| Event Handling | Correct handling of supported event types. |
| Rule Compilation | Parsing supported natural-language rules and handling compilation failures. |
| Rule Evaluation | Conditions, logical operators, priorities, matched rules, and decisions. |
| Feature Engine | Historical feature calculations and built-in facts. |
| Banking Pipeline | Approvals, declines, holds, insufficient funds, and account freezes. |
| Financial Ledger | Correct balance changes and transaction records. |
| Analyst Verdicts | FRAUD and LEGIT outcomes and repeated verdict handling. |
| Idempotency | Original response returned for duplicate deliveries. |
| Sequencing | Out-of-order, stale, missing, and buffered events. |
| Batch Processing | Consecutive event processing, rollback, and duplicate handling within a batch. |
| Concurrency | Multiple sessions and concurrent deliveries. |
| Night 0 Regression | Replays the official fixture in actual delivery order. |
| Database Integration | Persistent state and transaction consistency against PostgreSQL. |

## Night 0 Regression

The official Night 0 fixture is located at:

```text
fixtures/night-0.json
```

It is used to verify event processing against the provided reference scenario.

The replay preserves the fixture's actual delivery order, including out-of-order waves.

## Latest Recorded Verification

The latest development verification reported:

| Check | Result |
|---|---|
| NeonDB test suite | 458 / 458 passed |
| Night 0 replay | 7 / 7 deliveries matched |
| Shuffled 30-event same-session burst | Passed |
| Six sessions × five events | Passed |
| Thirty independent sessions | Passed |
| Build | Passed |
| Typecheck | Passed |
| Lint | Passed |
| Formatting | Passed |

---

# 23. Performance

The latest recorded performance measurements were obtained from the development machine connecting to NeonDB.

## Shuffled Burst Optimization

The same-session shuffled 30-event burst initially caused excessive database round trips.

Batch processing was introduced to group queued events under one session lock and process consecutive events in sequence order.

### Before and After

| Scenario | Before p99 | After p99 |
|---|---:|---:|
| One night, 30 shuffled events | 25.5 s | 7.4 s |
| Six nights × five events | 3.5 s | 1.7 s |
| Thirty independent nights | 1.6 s | 1.6 s |

### Shuffled Burst Result

| Metric | Result |
|---|---:|
| Events | 30 |
| Requests exceeding 8 seconds | 0 |
| Errors | 0 |
| After-optimization p50 | 6.8 s |
| After-optimization p95 | 6.8 s |
| After-optimization p99 | 7.4 s |

The shuffled burst result is close to the 8-second request timeout.

These are development-machine measurements, not a guarantee of identical performance from the deployed service. Production latency depends on the hosting region, database connectivity, and workload.

---

# 24. Deployment

Night Watch is deployed as a public HTTPS service on Render, using Neon PostgreSQL for persistent storage.

## Production API

| Setting | Value |
|---|---|
| Hosting | Render |
| Runtime | Node.js 22.12+ |
| Database | Neon PostgreSQL |
| Protocol | HTTPS |
| Base URL | `https://night-watch-commit-crew-8xfk.onrender.com` |
| Health Endpoint | `/health` |
| Decision Endpoint | `/decide` |
| Application Instances | 1 |

## Render Configuration

| Setting | Value |
|---|---|
| Build Command | `npm ci --include=dev && npm run build` |
| Start Command | `npm start` |
| Health Check Path | `/health` |
| Environment | `NODE_ENV=production` |
| Database Variable | `DATABASE_URL` |
| Node Version | 22.12 or later |
| Region | Singapore |

The application binds to `0.0.0.0` and uses the hosting platform's assigned `PORT`.

## Verify the Live Service

### Health Check

```bash
curl -i https://night-watch-commit-crew-8xfk.onrender.com/health
```

Expected response:

**HTTP 200 OK**

```json
{
  "status": "ok"
}
```

### Submit a Banking Event

```bash
curl -X POST \
  https://night-watch-commit-crew-8xfk.onrender.com/decide \
  -H "Content-Type: application/json" \
  -d @event.json
```

A valid `SESSION_START` event must be submitted before sending subsequent events for a new session.

---

# 25. Engineering Principles

Night Watch is built around several core engineering principles.

### Determinism

The same event history and active ruleset should produce the same decision.

### Financial Consistency

Transaction state and ledger effects must remain consistent.

### Session Isolation

Each simulated banking night maintains independent state.

### Idempotency

Repeated deliveries must not apply financial effects twice.

### Ordered Processing

Events are processed according to their sequence numbers, not network arrival order.

### Explainability

Decisions include matched rules, reason codes, relevant facts, and explanations.

### Persistence

PostgreSQL provides durable application state.

### Efficiency

Batched processing reduces repeated database operations without sacrificing ordering or correctness.

---

# Team

**commit_crew**

Built for:

**RUET CSE Fest 2K27 — Byte City AI Hackathon**

**Mission 01: Night Watch**

---

<p align="center">
  <strong>Night Watch</strong><br/>
  Deterministic Decisions. Consistent Banking. Explainable Outcomes.
</p>
