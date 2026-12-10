import { describe, expect, it } from 'vitest';
import { parseEvent } from '../../src/modules/events/validate.js';
import {
  envelope,
  moneyIn,
  nonMoneyEvents,
  otherMoneyEvents,
  sessionStart,
  transfer,
} from '../support/events.js';

const login = nonMoneyEvents('S-1')[0] as Record<string, unknown>;
const start = sessionStart('S-1');

function errorOf(payload: Record<string, unknown>) {
  const result = parseEvent(payload);
  return result.ok ? undefined : result.error;
}

describe('parseEvent', () => {
  it.each([start, ...nonMoneyEvents('S-1')])('accepts a valid $type', (event) => {
    expect(parseEvent(event).ok).toBe(true);
  });

  it('ignores unlisted fields', () => {
    expect(parseEvent({ ...login, extra: 1 }).ok).toBe(true);
  });

  it.each([
    ['MISSING_FIELD', 'no type', { ...login, type: undefined }],
    ['MISSING_FIELD', 'null session_id', { ...login, session_id: null }],
    ['MISSING_FIELD', 'absent success', { ...login, success: undefined }],
    ['MISSING_FIELD', 'absent nested field', { ...login, customer: {} }],
    ['INVALID_FIELD', 'non-string type', { ...login, type: 5 }],
    ['INVALID_FIELD', 'string seq', { ...login, seq: '2' }],
    ['INVALID_FIELD', 'zero seq', { ...login, seq: 0 }],
    ['INVALID_FIELD', 'wrong offset', { ...login, ts: '2026-12-10T22:30:00Z' }],
    ['INVALID_FIELD', 'impossible date', { ...login, ts: '2026-02-30T22:30:00+06:00' }],
    ['INVALID_FIELD', 'SESSION_START at seq 2', { ...start, seq: 2 }],
    [
      'INVALID_FIELD',
      'repeated account_id',
      {
        ...start,
        config: {
          ...start.config,
          accounts: [...start.config.accounts, ...start.config.accounts],
        },
      },
    ],
    ['UNKNOWN_TYPE', 'unknown type', envelope('S-1', 2, 'NOPE')],
    ['UNKNOWN_TYPE', 'prototype name as type', envelope('S-1', 2, 'toString')],
  ])('returns %s for %s', (code, _label, payload) => {
    expect(errorOf(payload)).toBe(code);
  });

  it.each([transfer('S-1', 2, 1), moneyIn('S-1', 2, 1), ...otherMoneyEvents('S-1')])(
    'accepts a valid $type',
    (event) => {
      expect(parseEvent(event).ok).toBe(true);
    },
  );

  const pay = transfer('S-1', 2, 100);

  it.each([
    ['INVALID_FIELD', 'zero amount', { ...pay, amount: 0 }],
    ['INVALID_FIELD', 'fractional amount', { ...pay, amount: 1.5 }],
    ['INVALID_FIELD', 'unknown rail', { ...pay, rail: 'SWIFT' }],
    [
      'INVALID_FIELD',
      'internal transfer to itself',
      transfer('S-1', 2, 1, { rail: 'INTERNAL', to: 'A-113' }),
    ],
    [
      'MISSING_FIELD',
      'absent first_seen key',
      { ...pay, counterparty: { account_id: 'X-1', bank: 'B', name: 'N' } },
    ],
    ['MISSING_FIELD', 'null amount', { ...pay, amount: null }],
    ['INVALID_FIELD', 'numeric memo', { ...pay, memo: 5 }],
  ])('returns %s for %s', (code, _label, payload) => {
    expect(errorOf(payload)).toBe(code);
  });
});
