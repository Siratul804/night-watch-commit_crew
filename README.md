# Night Watch

**Deterministic Banking Fraud Detection & Transaction Decision Engine**

Built for **RUET CSE Fest 2K27 — Byte City AI Hackathon, Mission 01**.

Night Watch is a stateful, event-driven banking decision engine that processes simulated banking events, evaluates natural-language fraud rules, manages account balances and transaction holds, and returns deterministic decisions through a REST API.

It is designed to handle concurrent banking activity, duplicate deliveries, out-of-order events, and financial state consistency across isolated banking sessions.

---

## Table of Contents

- [Overview](#overview)
- [Core Capabilities](#core-capabilities)
- [Technology Stack](#technology-stack)
- [System Architecture](#system-architecture)
- [Event Processing Workflow](#event-processing-workflow)
- [API Reference](#api-reference)
  - [GET /health](#1-get-health)
  - [POST /decide](#2-post-decide)
- [Request Structure](#request-structure)
- [Response Structure](#response-structure)
- [Supported Event Types](#supported-event-types)
- [Banking Decision Pipeline](#banking-decision-pipeline)
- [Event Sequencing & Idempotency](#event-sequencing--idempotency)
- [Rule Engine](#rule-engine)
- [Database Architecture](#database-architecture)
- [Error Handling](#error-handling)
- [Project Structure](#project-structure)
- [Getting Started](#getting-started)
- [Environment Variables](#environment-variables)
- [Database Migrations](#database-migrations)
- [Testing & Verification](#testing--verification)
- [Deployment](#deployment)

---

## Overview

Traditional transaction processing systems must make decisions while maintaining financial consistency under unpredictable event delivery.

Night Watch addresses this through a deterministic decision engine that:

1. Receives banking events through a single API endpoint.
2. Validates event structure and session information.
3. Reconstructs event order using sequence numbers.
4. Computes customer and transaction features from historical activity.
5. Compiles and evaluates natural-language fraud rules.
6. Applies banking decisions while preserving financial consistency.
7. Stores transaction outcomes and returns structured JSON responses.

Each `session_id` represents an independent simulated banking night. Account balances, transaction history, rules, holds, and fraud state remain isolated between sessions.

---

## Core Capabilities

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

---

## Technology Stack

| Layer | Technology | Purpose |
|---|---|---|
| Runtime | Node.js 22.12+ | JavaScript runtime |
| Language | TypeScript | Type-safe application development |
| HTTP framework | Fastify | API routing and request handling |
| Validation | Zod | Request and configuration validation |
| Database | PostgreSQL | Persistent banking and event state |
| Database hosting | Neon | Managed cloud PostgreSQL |
| Database driver | `pg` | PostgreSQL connection pooling |
| Testing | Vitest | Unit and integration testing |
| Code quality | ESLint, Prettier | Linting and formatting |

The decision engine is deterministic. Fraud decisions are produced by explicit rules and computed features rather than probabilistic AI-generated transaction decisions.

---

## System Architecture

```mermaid
flowchart TD
    CLIENT["Banking Event Source / Grader"]
    API["Fastify API"]
    HEALTH["GET /health"]
    DECIDE["POST /decide"]
    VALIDATE["Request Validation"]
    SESSION["Session Management"]
    SEQUENCER["Event Sequencer & Batch Processor"]
    HISTORY["Event History & Feature Engine"]
    RULES["Rule Compiler & Evaluator"]
    BANK["Banking Decision Pipeline"]
    ANALYST["Analyst Verdict Handler"]
    DB[("Neon PostgreSQL")]

    CLIENT --> API
    API --> HEALTH
    API --> DECIDE
    DECIDE --> VALIDATE
    VALIDATE --> SESSION
    SESSION --> SEQUENCER
    SEQUENCER --> HISTORY
    HISTORY --> RULES
    RULES --> BANK
    BANK --> ANALYST

    SESSION <--> DB
    SEQUENCER <--> DB
    HISTORY <--> DB
    RULES <--> DB
    BANK <--> DB
    ANALYST <--> DB

    HEALTH --> RESPONSE["HTTP JSON Response"]
    ANALYST --> RESPONSE
    BANK --> RESPONSE
```

### Architectural Components

| Component | Responsibility |
|---|---|
| API Layer | Exposes health and decision endpoints. |
| Validation Layer | Validates event types, required fields, timestamps, and values. |
| Session Manager | Creates and isolates independent banking sessions. |
| Event Sequencer | Handles event ordering, buffering, duplicate deliveries, and stale events. |
| Batch Processor | Processes consecutive queued events under controlled session-level locking and database transactions. |
| Feature Engine | Computes historical features and built-in facts for rule evaluation. |
| Rule Compiler | Parses supported natural-language rules into executable structures. |
| Rule Evaluator | Evaluates enabled rules according to priority and matching conditions. |
| Banking Engine | Applies approval, decline, hold, freeze, and balance operations. |
| Analyst Handler | Resolves pending holds and records fraud verdicts. |
| PostgreSQL Layer | Persists sessions, accounts, events, holds, and ledger entries. |

---

## Event Processing Workflow

Every event submitted to `/decide` follows the appropriate processing path.

```mermaid
flowchart TD
    A["Receive Event"] --> B["Validate Request"]
    B --> C{"Valid Request?"}
    C -->|No| D["Return HTTP 400 / 409"]
    C -->|Yes| E["Identify Session"]
    E --> F["Check Sequence & Duplicate"]
    F --> G{"Processable Now?"}
    G -->|No| H["Buffer Until Gap Timeout"]
    H --> I["Batch Consecutive Events"]
    G -->|Yes| I
    I --> J["Read Session State & History"]
    J --> K["Compute Features & Facts"]
    K --> L["Evaluate Active Rules"]
    L --> M["Apply Banking Decision"]
    M --> N["Persist State, Ledger & Response"]
    N --> O["Return JSON Response"]
```

### Processing stages

1. **Receive:** Accept a JSON banking event.
2. **Validate:** Check the event envelope, event type, and required fields.
3. **Sequence:** Identify duplicates, stale events, and future events.
4. **Order:** Buffer future events until missing sequence numbers arrive or the configured gap timeout expires.
5. **Batch:** Process consecutive available events in sequence order under controlled session locking.
6. **Context:** Read account state and relevant event history.
7. **Features:** Calculate the features and facts required by enabled rules.
8. **Evaluate:** Execute the active compiled ruleset.
9. **Decide:** Apply the banking decision pipeline.
10. **Persist:** Store event responses and financial state changes.
11. **Respond:** Return the appropriate JSON response.

---

# API Reference

The challenge grader communicates with exactly two API endpoints.

| Method | Endpoint | Description | Success Status |
|---|---|---|---|
| GET | `/health` | Checks service availability. | `200 OK` |
| POST | `/decide` | Processes every supported banking event. | `200 OK` |

**Base URL:** https://night-watch-commit-crew-8xfk.onrender.com/

Example:

```text
https://night-watch-commit-crew-8xfk.onrender.com/
```

## 1. GET `/health`

Checks whether the application is running and ready to receive events.

### Request

```http
GET /health
```

### Response

**HTTP 200 OK**

```json
{
  "status": "ok"
}
```

The health endpoint does not require a database query.

---

## 2. POST `/decide`

The main decision endpoint.

All event types, including session initialization, transactions, rule updates, and analyst verdicts, are submitted through this endpoint.

### Request

```http
POST /decide
Content-Type: application/json
```

The request contains a common event envelope and additional fields determined by the event type.

### Example 1: SESSION_START

Creates a new isolated banking session and initializes its accounts, configuration, and ruleset.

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

### Response

**HTTP 200 OK**

```json
{
  "decision": "ACK",
  "reason_codes": [
    "NONE"
  ],
  "matched_rules": [],
  "actions": []
}
```

### Example 2: TRANSFER

Requests a transfer from a customer's account.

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
  "memo": "invest bonus"
}
```

### Example response: HOLD

The actual decision depends on the active ruleset, account state, and computed facts.

```json
{
  "decision": "HOLD",
  "reason_codes": [
    "ACCOUNT_TAKEOVER"
  ],
  "matched_rules": [
    "R-ATO-03"
  ],
  "actions": [],
  "balance_after": 65000,
  "facts": {
    "f.failed_logins_45m": 2,
    "f.mins_since_sim_swap": 15,
    "counterparty.is_new": true
  },
  "explanation": "The transfer was held because the active fraud rule matched the customer's recent login failures, recent SIM swap, and new payee."
}
```

**Note:** This is an illustrative response structure, not a guaranteed response for the sample request. Actual facts and matched rules depend on the active ruleset and event history.

---

## Request Structure

Every event uses the following common envelope:

| Field | Type | Description |
|---|---|---|
| `session_id` | string | Unique identifier for a simulated banking night. |
| `seq` | integer | Event sequence number within the session. |
| `type` | string | Event type. |
| `ts` | timestamp | Time when the event occurred. |
| `received_at` | timestamp | Time when the event was received by the bank. |

Timestamps use:

```text
YYYY-MM-DDTHH:MM:SS+06:00
```

The event type determines the additional required fields.

Fields not defined by the official request schema may be present and are ignored.

---

## Response Structure

Every successfully accepted event returns a JSON response.

| Field | Type | Description |
|---|---|---|
| `decision` | string | `APPROVE`, `HOLD`, `DECLINE`, or `ACK`. |
| `reason_codes` | array | Fraud reason codes or system decision codes. |
| `matched_rules` | array | IDs of matched rules in evaluation order. |
| `actions` | array | Actions resulting from the decision, such as account freezing. |
| `balance_after` | integer | Available account balance after a money event. |
| `facts` | object | Features and built-in facts read by enabled rules. |
| `explanation` | string | Human-readable explanation for a money decision. |

`balance_after` and `explanation` are applicable to money events. Facts depend on the rules evaluated for the event.

### Decision values

| Decision | Meaning |
|---|---|
| `APPROVE` | The transaction is approved. |
| `HOLD` | The transaction amount is reserved pending analyst review. |
| `DECLINE` | The transaction is rejected. |
| `ACK` | A non-money event is acknowledged. |

---

## Supported Event Types

All event types use `POST /decide`.

| Event Type | Purpose | Important Fields |
|---|---|---|
| `SESSION_START` | Initializes a new banking night. | `config` |
| `SESSION_END` | Ends a banking night. | Envelope only |
| `LOGIN` | Records a customer login attempt. | `customer`, `device_id`, `geo`, `success` |
| `SIM_SWAP` | Records a SIM replacement event. | `customer` |
| `DEVICE_CHANGE` | Records a device change. | `customer`, `old_device_id`, `new_device_id` |
| `PASSWORD_RESET` | Records a password reset. | `customer`, `device_id`, `method` |
| `BENEFICIARY_ADD` | Records a beneficiary addition. | `customer`, `beneficiary` |
| `RULES_UPDATE` | Replaces the active ruleset. | `rules` |
| `TRANSFER` | Processes a bank transfer. | `customer`, `account_id`, `amount`, `rail`, `device_id`, `geo`, `counterparty` |
| `MFS_CASHOUT` | Processes a mobile financial service cash-out. | `customer`, `account_id`, `amount`, `agent_id`, `geo` |
| `CARD_TXN` | Processes a card transaction. | `customer`, `account_id`, `amount`, `card_id`, `merchant`, `entry_mode` |
| `BILL_PAY` | Processes a bill payment. | `customer`, `account_id`, `amount`, `biller_category` |
| `SALARY_CREDIT` | Credits salary to an account. | `customer`, `account_id`, `amount`, `source` |
| `REMITTANCE_IN` | Credits an incoming remittance. | `customer`, `account_id`, `amount`, `source_country` |
| `ANALYST_VERDICT` | Resolves a previously held transaction. | `ref_seq`, `verdict` |

---

# Banking Decision Pipeline

Every valid money event follows a deterministic banking pipeline.

### Money In

Two event types always credit an account:

- `SALARY_CREDIT`
- `REMITTANCE_IN`

They are approved with reason code `NONE` and do not go through fraud-rule evaluation.

Money coming in is credited even if the account is frozen.

### Money Out

Other events carrying an amount are money-out events.

The decision pipeline follows this order:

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
    L --> M["Apply Freeze if Required"]
    H --> N["Persist Ledger & Response"]
    J --> N
    K --> N
    M --> N
```

### Financial Effects

| Decision | Account Effect |
|---|---|
| APPROVE | Debits the transaction amount. |
| HOLD | Reserves the transaction amount and reduces available balance. |
| DECLINE | Does not change the account balance. |

### Hold Capacity

- Holds are limited by `hold_capacity_per_hour`.
- Capacity is calculated using the Dhaka clock.
- Only final HOLD decisions consume capacity.
- Capacity does not return when a hold is resolved.

### Account Freezing

An account is frozen when a final DECLINE decision matches a rule configured with `freeze: true`.

Later money-out transactions from that account are declined.

Incoming salary and remittance credits are unaffected.

---

## Analyst Verdicts

An `ANALYST_VERDICT` resolves a previously held event.

| Verdict | Effect |
|---|---|
| `FRAUD` | Releases the reserved amount back to the sender. |
| `LEGIT` | Captures the reserved amount as a final debit. |
| `LEGIT` on an INTERNAL transfer | Also credits the receiving account. |

Additional behaviour:

- A FRAUD verdict on a transfer marks its payee as a confirmed fraudster.
- Future transfers to that payee receive the corresponding fraud context.
- Repeated verdicts do not apply financial effects more than once.
- Verdicts on events that were not open holds do not change money.

---

## Event Sequencing & Idempotency

Events within a session are identified and ordered by their `seq` values.

The service handles:

- Events arriving in sequence order.
- Events arriving out of order.
- Duplicate event deliveries.
- Late events.
- Missing sequence numbers.
- Multiple concurrent sessions.
- Multiple deliveries for the same session.

### Sequencing behaviour

| Scenario | Behaviour |
|---|---|
| Expected sequence arrives | Process the event. |
| Future sequence arrives | Buffer until the missing sequence arrives or the gap timeout expires. |
| Identical duplicate | Return the original stored response. |
| Same sequence with a different documented payload | Return `409 PAYLOAD_MISMATCH`. |
| Event arrives after its sequence was given up | Return `409 STALE_SEQ`. |
| Unknown session | Return `400 UNKNOWN_SESSION`. |

The configured `gap_timeout_ms` determines how long the service waits for a missing event.

### Batched Processing

To reduce database round trips during bursts:

1. Acquire the session-level lock.
2. Collect processable queued deliveries.
3. Identify consecutive events in sequence order.
4. Process the events sequentially within a controlled database transaction.
5. Persist each event's response and financial effects.
6. Commit the batch atomically.
7. Roll back the batch if processing fails.

Batching does not change the logical event order or allow multiple financial events from the same session to execute out of sequence.

---

## Rule Engine

Night Watch uses a deterministic rule compiler and evaluator.

Rules arrive as natural-language descriptions and are translated into executable conditions based on the official Rule Language specification.

### Rule Structure

A ruleset contains:

- `version`
- `default`
- `rules`

Each rule contains:

- `id`
- `priority`
- `enabled`
- `text`

### Rule Evaluation

The engine:

1. Reads the active ruleset.
2. Uses enabled rules.
3. Evaluates rules in ascending priority, then ascending rule ID.
4. Evaluates the supported conditions and logical operators.
5. Records matched rule IDs.
6. Applies the configured decision, reason, freeze, and stop behaviour.
7. Returns the facts required by the rules that were evaluated.

### Supported Decision Outcomes

- `APPROVE`
- `HOLD`
- `DECLINE`

### Rule Updates

`RULES_UPDATE` replaces the active ruleset.

A successfully compiled ruleset becomes active for subsequent events.

If compilation fails, the service returns:

```http
422 Unprocessable Entity
```

```json
{
  "error": "COMPILATION_FAILED"
}
```

The previous active ruleset is retained when a replacement cannot be compiled.

**Implementation note:** The compiler supports recognized rule-language patterns. Unrecognized natural-language wording may return `COMPILATION_FAILED`; arbitrary English phrasing should not be assumed to be supported.

---

# Database Architecture

Night Watch uses PostgreSQL hosted on Neon as its persistent source of truth.

The database stores session-specific banking state and event-processing records.

### Main Data Areas

| Data Area | Responsibility |
|---|---|
| Sessions | Session configuration, lifecycle, and sequencing state. |
| Accounts | Account balances and account-level state. |
| Events | Event history, sequence information, and stored responses. |
| Holds | Reserved transaction amounts and analyst resolution state. |
| Ledger Entries | Persistent records of financial changes. |
| Rulesets | Active and updated ruleset state. |
| Schema Migrations | Tracks applied database migrations. |

### Financial Consistency

Financial state changes and their associated records are persisted transactionally.

The database is the durable source of truth; in-memory state is not used as the authoritative financial ledger.

### Migrations

Database migrations are versioned and applied in order.

Current migration sequence:

```text
001-sessions
002-banking
003-sequencing
```

---

## Error Handling

Invalid requests return structured JSON error responses.

| HTTP Status | Error Code | Description |
|---|---|---|
| `400` | `MALFORMED_JSON` | Request body is invalid JSON or not an object. |
| `400` | `MISSING_FIELD` | Required field is missing or null. |
| `400` | `INVALID_FIELD` | Field has an invalid type or value. |
| `400` | `UNKNOWN_TYPE` | Event type is not supported. |
| `400` | `UNKNOWN_SESSION` | Session has not been initialized. |
| `400` | `UNKNOWN_ACCOUNT` | Referenced account does not exist in the session. |
| `409` | `PAYLOAD_MISMATCH` | Existing sequence number has a different payload. |
| `409` | `STALE_SEQ` | Event arrived after its sequence was given up. |
| `422` | `COMPILATION_FAILED` | A valid ruleset could not be compiled. |

### Example Error Response

```json
{
  "error": "UNKNOWN_SESSION"
}
```

Invalid events do not modify banking state or consume their sequence turn.

---

# Project Structure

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

# Getting Started

## Requirements

- Node.js 22.12 or newer
- npm
- PostgreSQL database
- Neon account or another PostgreSQL-compatible database

## 1. Clone the repository

```bash
git clone https://github.com/Siratul804/night-watch-commit_crew.git

cd night-watch-commit_crew
```

## 2. Install dependencies

```bash
npm install
```

## 3. Configure environment variables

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

## 4. Check database connectivity

```bash
npm run db:check
```

## 5. Apply database migrations

```bash
npm run db:migrate
```

## 6. Start the development server

```bash
npm run dev
```

The service listens on the configured `HOST` and `PORT`.

---

# Environment Variables

| Variable | Required | Description |
|---|---|---|
| `DATABASE_URL` | Yes | PostgreSQL / Neon connection string. |
| `NODE_ENV` | No | Application environment. |
| `HOST` | No | Server bind address. |
| `PORT` | No | Server port; hosting platforms may provide this automatically. |
| `TEST_DATABASE_URL` | Testing only | PostgreSQL connection used by database-dependent tests, when configured. |

Environment variables already provided by the hosting environment take precedence over local environment files.

---

# Database Migrations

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

# Testing & Verification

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
| `npm run db:migrate` | Applies pending migrations. |

## Test Coverage Areas

| Test Area | What It Verifies |
|---|---|
| API validation | Required fields, invalid values, malformed requests, and unknown event types. |
| Session management | Session creation, isolation, and lifecycle. |
| Event handling | Correct handling of all supported event types. |
| Rule compilation | Parsing supported natural-language rules and handling compilation failures. |
| Rule evaluation | Conditions, logical operators, priorities, matched rules, and decisions. |
| Feature engine | Historical feature calculations and built-in facts. |
| Banking pipeline | Approvals, declines, holds, insufficient funds, and account freezes. |
| Financial ledger | Correct balance changes and transaction records. |
| Analyst verdicts | FRAUD and LEGIT outcomes and repeated verdict handling. |
| Idempotency | Original response returned for duplicate deliveries. |
| Sequencing | Out-of-order, stale, missing, and buffered events. |
| Batch processing | Consecutive event processing, rollback, and duplicate handling within a batch. |
| Concurrency | Multiple sessions and concurrent deliveries. |
| Night 0 regression | Replays the official fixture in actual delivery order. |
| Database integration | Persistent state and transaction consistency against PostgreSQL. |

## Night 0 Regression

The official Night 0 fixture is located at:

```text
fixtures/night-0.json
```

It is used to verify event processing against the provided reference scenario.

The replay must preserve the fixture's actual delivery order, including out-of-order waves.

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

### Shuffled Burst Performance

Reported measurements from the development machine connected to Neon:

| Scenario | p50 | p95 | p99 |
|---|---:|---:|---:|
| One night, 30 shuffled events | 6.8 s | 6.8 s | 7.4 s |
| Six nights × five events | 1.6 s | 1.6 s | 1.7 s |
| Thirty independent nights | 0.9 s | 1.6 s | 1.6 s |

The shuffled burst measurement is close to the 8-second request timeout. These are development-machine measurements, not a guarantee of identical performance from the deployed service.

---

# Deployment

Night Watch is designed to run as a public HTTPS web service.

### Hosting Configuration

The deployment environment must provide:

| Setting | Value |
|---|---|
| Runtime | Node.js 22.12+ |
| Build command | `npm ci --include=dev && npm run build` |
| Start command | `npm start` |
| Health check path | `/health` |
| Database | Neon PostgreSQL |
| Environment variables | `DATABASE_URL`, `NODE_ENV=production` |
| Instances | One application instance |

The application binds to `0.0.0.0` and uses the hosting platform's assigned `PORT`.

### Deployment Verification

Health check:

```bash
curl -i https://YOUR-SERVICE-URL/health
```

Expected response:

```json
{
  "status": "ok"
}
```

The main decision endpoint:

```text
POST https://YOUR-SERVICE-URL/decide
```

A valid `SESSION_START` event should be submitted before sending subsequent events for a new session.

---

## Engineering Principles

Night Watch is built around several core engineering principles:

- **Determinism:** The same event history and ruleset should produce the same decisions.
- **Financial consistency:** Transaction state and ledger effects must remain consistent.
- **Isolation:** Each simulated banking night maintains independent state.
- **Idempotency:** Repeated deliveries must not apply financial effects twice.
- **Ordered processing:** Events must be processed according to their sequence numbers, not network arrival order.
- **Explainability:** Decisions include matched rules, reason codes, relevant facts, and explanations.
- **Persistence:** PostgreSQL provides durable application state.
- **Efficiency:** Batched processing reduces repeated database operations without sacrificing ordering or correctness.

---

## Team

**commit_crew**

Built for the RUET CSE Fest 2K27 AI Hackathon — Byte City, Mission 01.

---

**Night Watch — Deterministic decisions. Consistent banking. Explainable outcomes.**
