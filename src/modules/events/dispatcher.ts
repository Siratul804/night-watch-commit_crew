import type { Pool } from 'pg';
import type { StoredResponse } from '../sessions/session.repository.js';
import { type Engine, recordEvent, startSession } from '../sessions/session.service.js';
import { parseEvent } from './validate.js';

function parseObject(body: string): Record<string, unknown> | undefined {
  try {
    const value: unknown = JSON.parse(body);
    return typeof value === 'object' && value !== null && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : undefined;
  } catch {
    return undefined;
  }
}

export async function dispatch(pool: Pool, engine: Engine, body: string): Promise<StoredResponse> {
  const payload = parseObject(body);
  if (!payload) return { status: 400, body: { error: 'MALFORMED_JSON' } };

  const parsed = parseEvent(payload);
  if (!parsed.ok) return { status: 400, body: { error: parsed.error } };

  const { event } = parsed;
  return event.type === 'SESSION_START'
    ? startSession(pool, engine, event, payload)
    : recordEvent(pool, engine, event, payload);
}
