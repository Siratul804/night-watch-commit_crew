import { type BankEvent, eventSchemas } from './schemas.js';

export type ValidationError = 'MISSING_FIELD' | 'INVALID_FIELD' | 'UNKNOWN_TYPE';

export type ParsedEvent = { ok: true; event: BankEvent } | { ok: false; error: ValidationError };

function valueAt(payload: unknown, path: PropertyKey[]): unknown {
  return path.reduce<unknown>(
    (value, key) => (value as Record<PropertyKey, unknown> | undefined)?.[key],
    payload,
  );
}

const isKnownType = (type: string): type is keyof typeof eventSchemas =>
  Object.hasOwn(eventSchemas, type);

export function parseEvent(payload: Record<string, unknown>): ParsedEvent {
  const type = payload['type'];

  if (type === undefined || type === null) return { ok: false, error: 'MISSING_FIELD' };
  if (typeof type !== 'string') return { ok: false, error: 'INVALID_FIELD' };
  if (!isKnownType(type)) return { ok: false, error: 'UNKNOWN_TYPE' };

  const result = eventSchemas[type].safeParse(payload);
  if (result.success) return { ok: true, event: result.data };

  const missing = result.error.issues.some((issue) => valueAt(payload, issue.path) == null);
  return { ok: false, error: missing ? 'MISSING_FIELD' : 'INVALID_FIELD' };
}
