import type { Decision } from '../bank/rule-evaluator.js';
import type { CompileRuleset } from '../sessions/ruleset.js';
import type { CompiledRule, Condition, Operator } from './compiled.js';
import { agoEvents, statements, subjects, windowed } from './phrases.js';

/**
 * A deterministic parser for the desk's English. It must consume the whole text: anything it does
 * not recognise fails compilation rather than being guessed.
 */

const outcomes = {
  reason: [
    ['as an account takeover', 'ACCOUNT_TAKEOVER'],
    ['as mule activity', 'MULE_ACTIVITY'],
    ['as a social engineering scam', 'SOCIAL_ENGINEERING_SCAM'],
    ['as card testing', 'CARD_TESTING'],
    ['as a dormant reactivation', 'DORMANT_REACTIVATION'],
    ['with no fraud reason', 'NONE'],
  ],
} as const;

const OUTGOING = /outgoing payments? \(([^)]*)\)/g;
const KINDS = ['transfer', 'cash-out', 'card payment', 'bill payment'];

function normalize(text: string) {
  const strings: string[] = [];
  const normalized = text
    .replace(/[“”]/g, '"')
    .replace(/"([^"]*)"/g, (_match, value: string) => `§${String(strings.push(value) - 1)}§`)
    .replace(/’/g, "'")
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(OUTGOING, (match, list: string) =>
      KINDS.every((kind) => list.includes(kind)) ? match.slice(0, match.indexOf(' (')) : match,
    )
    .trim();
  return { text: normalized, strings };
}

const COMPARATORS: Record<string, Operator> = {
  'at least': 'gte',
  'or more': 'gte',
  'no more than': 'lte',
  'or less': 'lte',
  'more than': 'gt',
  'less than': 'lt',
};
const UNIT = '(?: taka| minutes?| days?| times?)?(?: ago)?';
const CMP =
  `(?:(?<pre>at least|no more than|more than|less than) (?<n1>-?\\d+)${UNIT}` +
  `|(?<n2>-?\\d+)${UNIT} (?<post>or more|or less)(?: times)?(?: ago)?)`;
const WINDOW = 'in the (?<window>\\d+) minutes before this (?:one|event|payment)';
const INCLUDING = '(?<inc>,? (?:including|counting) this one)?';

class Parser {
  private at = 0;

  constructor(
    private readonly text: string,
    private readonly strings: string[],
  ) {}

  get done(): boolean {
    return this.at >= this.text.length;
  }

  private take(pattern: string): RegExpExecArray | null {
    const regex = new RegExp(`\\s*(?:${pattern})(?![a-z0-9_])`, 'y');
    regex.lastIndex = this.at;
    const match = regex.exec(this.text);
    if (match) this.at = regex.lastIndex;
    return match;
  }

  private punctuation(pattern: string): boolean {
    const regex = new RegExp(`\\s*(?:${pattern})`, 'y');
    regex.lastIndex = this.at;
    const match = regex.exec(this.text);
    if (match) this.at = regex.lastIndex;
    return match !== null;
  }

  private comparison(match: RegExpExecArray): { op: Operator; value: number } {
    const { pre, post, n1, n2 } = match.groups ?? {};
    return { op: COMPARATORS[pre ?? post ?? ''] as Operator, value: Number(n1 ?? n2) };
  }

  /** `a and b, and c` or `a or b`. Mixing the two at one level is ambiguous and refused. */
  list(): Condition | null {
    const first = this.expression();
    if (!first) return null;
    const items = [first];
    const joins = new Set<string>();

    while (!this.done) {
      const start = this.at;
      const comma = this.punctuation('[,;]');
      const join = this.take(
        '(?<join>and|or)(?: also)?(?:,? on top of (?:that|(?:both of )?those|both of those),?)?',
      )?.groups?.['join'];
      const next = comma || join ? this.expression() : null;
      if (!next) {
        this.at = start;
        break;
      }
      if (join) joins.add(join);
      items.push(next);
    }

    if (items.length === 1) return first;
    if (joins.size !== 1) return null;
    return joins.has('or') ? { any: items } : { all: items };
  }

  /** The items of an announced group: "all of these: a, b, and c". */
  private group(join: 'and' | 'or'): Condition[] | null {
    const items: Condition[] = [];
    // Only the group's own conjunction is accepted; the other one would make the nesting unclear.
    for (;;) {
      const item = this.expression();
      if (!item) return null;
      items.push(item);
      const comma = this.punctuation('[,;]');
      if (!this.take(join) && !comma) return items;
    }
  }

  private pair(join: 'and' | 'or'): Condition[] | null {
    const left = this.expression();
    this.punctuation(',');
    if (!left || !this.take(join)) return null;
    const right = this.expression();
    return right && [left, right];
  }

  private expression(): Condition | null {
    if (this.take('all of an empty list of conditions(?: are met)?(?:, which is always true)?')) {
      return { all: [] };
    }
    if (
      this.take('any (?:one )?of an empty list of conditions(?: is met)?(?:, which is never true)?')
    ) {
      return { any: [] };
    }
    if (this.take('it is not the case that')) {
      const child = this.expression();
      return child && { not: child };
    }
    if (this.take('both')) {
      const all = this.pair('and');
      return all && { all };
    }
    if (this.take('either')) {
      const any = this.pair('or');
      return any && { any };
    }
    if (
      this.take(
        'all of (?:these|the following)(?: are true)?:|(?:two|three|four|five) things(?: come together| are true| all hold)?:',
      )
    ) {
      const all = this.group('and');
      return all && { all };
    }
    if (this.take('any (?:one )?of (?:these|the following)(?: is true)?:')) {
      const any = this.group('or');
      return any && { any };
    }
    return this.leaf();
  }

  private leaf(): Condition | null {
    return this.verbPhrase() ?? this.windowedPhrase() ?? this.subjectPhrase();
  }

  private verbPhrase(): Condition | null {
    for (const [words, fact] of agoEvents) {
      const match = this.take(`(?:the customer's |their )?(?:latest )?${words} ${CMP}`);
      if (match) return { fact, ...this.comparison(match) };
    }

    const logins = this.take(`(?:the customer )?has failed to log in ${CMP} ${WINDOW}`);
    const sent = logins
      ? null
      : this.take(
          `(?:the |this )?account (?:has )?(?:already )?(?:sent|made) ${CMP} outgoing payments? ${WINDOW}`,
        );
    const counted = logins ?? sent;
    if (counted) {
      const window = Number(counted.groups?.['window']);
      const stem = logins ? 'f.failed_logins' : 'f.out_count';
      const names = windowed.find((entry) => entry.stem === stem)?.names;
      return { fact: names?.[window] ?? `${stem}_${String(window)}m`, ...this.comparison(counted) };
    }

    if (
      this.take(
        "(?:it's|it is) a transfer to a payee (?:they have|this customer has|the customer has) never paid before",
      )
    ) {
      return { fact: 'counterparty.is_new', op: 'eq', value: true };
    }
    const rail = this.take('(?:(?:it|the transfer) is )?sent by (?<rail>npsb|beftn|rtgs)');
    if (rail) return { fact: 'event.rail', op: 'eq', value: rail.groups?.['rail']?.toUpperCase() };

    const card = this.take(
      `(?:the |this )?card (?:has )?(?:already )?made ${CMP} (?:card )?payments(?<small> of 100 taka or less)? ${WINDOW}`,
    );
    if (card) {
      const window = Number(card.groups?.['window']);
      const stem = card.groups?.['small'] ? 'f.small_card' : 'f.card_count';
      const names = windowed.find((entry) => entry.stem === stem)?.names;
      return { fact: names?.[window] ?? `${stem}_${String(window)}m`, ...this.comparison(card) };
    }

    for (const [words, fact, value] of statements) {
      if (this.take(words)) return { fact, op: 'eq', value };
    }
    return null;
  }

  private windowedPhrase(): Condition | null {
    for (const { words, names, stem, inclusive } of windowed) {
      const start = this.at;
      const match = this.take(`(?:the )?${words} ${WINDOW}${INCLUDING}`);
      if (!match) continue;
      const window = Number(match.groups?.['window']);
      // "counting this one" must name a feature that does; otherwise refuse, never drop it.
      const name = match.groups?.['inc']
        ? inclusive?.[window]
        : (names[window] ?? `${stem}_${String(window)}m`);
      const condition = name === undefined ? null : this.predicate(name);
      if (condition) return condition;
      this.at = start;
    }
    return null;
  }

  private subjectPhrase(): Condition | null {
    for (const [words, fact] of subjects) {
      const start = this.at;
      if (!this.take(words)) continue;
      const condition = this.predicate(fact);
      if (condition) return condition;
      this.at = start;
    }
    return null;
  }

  private value(): { value: unknown } | null {
    const match = this.take(
      '(?:the string )?§(?<text>\\d+)§|(?:the number )?(?<number>-?\\d+)(?: taka| minutes| days)?|(?<word>true|false|null)',
    );
    if (!match) return null;
    const { text, number, word } = match.groups ?? {};
    if (text !== undefined) return { value: this.strings[Number(text)] };
    if (number !== undefined) return { value: Number(number) };
    return { value: JSON.parse(word ?? 'null') as unknown };
  }

  private values(): unknown[] | null {
    const values: unknown[] = [];
    for (;;) {
      const start = this.at;
      if (values.length) {
        const comma = this.punctuation(',');
        if (!this.take('and|or') && !comma) break;
      }
      const next = this.value();
      if (!next) {
        this.at = start;
        break;
      }
      values.push(next.value);
    }
    return values.length ? values : null;
  }

  private predicate(fact: string): Condition | null {
    this.take('is|are|was');
    if (this.take('missing or null')) return { fact, op: 'is_missing', value: null };

    const empty = this.take(
      '(?<kind>one of|none of|contains any of) an empty list(?: of (?:values|words))?(?:, which is (?:never|always) true)?',
    );
    if (empty) {
      const kinds: Record<string, Operator> = {
        'one of': 'in',
        'none of': 'not_in',
        'contains any of': 'contains_any',
      };
      return { fact, op: kinds[empty.groups?.['kind'] ?? ''] as Operator, value: [] };
    }

    const list = this.take(
      '(?<kind>one of|none of|contains any of)(?: these)?(?:,? ignoring case)?:?',
    );
    if (list) {
      const kind = list.groups?.['kind'];
      const value = this.values();
      const op = kind === 'one of' ? 'in' : kind === 'none of' ? 'not_in' : 'contains_any';
      return value && { fact, op, value };
    }

    const compared = this.take(CMP);
    if (compared) return { fact, ...this.comparison(compared) };

    const neq = this.take('not equal to|something other than') !== null;
    if (!neq) this.take('equal to|equals');
    const next = this.value();
    return next && { fact, op: neq ? 'neq' : 'eq', value: next.value };
  }
}

const DECISION =
  /\b(approve|hold|decline) (?:it|this one|(?:this|the) (?:payment|transaction))(?: for the analysts)?\b/g;
const STOP = /(?:\band )?\b(?:don't|do not) check any further rules\b/g;
const CONTINUE = /(?:\band )?\bkeep checking the rest\b/g;
const FREEZE = /(?:\band )?\bfreeze the account\b/g;

export function compileText(text: string): Omit<CompiledRule, 'id'> | undefined {
  const source = normalize(text);
  let rest = source.text;
  const cut = (pattern: RegExp): string[] => {
    const found = [...rest.matchAll(pattern)].map((match) => match[1] ?? match[0]);
    rest = rest.replace(pattern, ' ¤ ');
    return found;
  };

  const decisions = cut(DECISION);
  const stops = cut(STOP);
  const continues = cut(CONTINUE);
  const freezes = cut(FREEZE);
  const reasons = outcomes.reason.flatMap(([words, code]) =>
    cut(new RegExp(`\\b${words}\\b`, 'g')).map(() => code),
  );
  const [decision] = decisions;
  const [reason] = reasons;
  if (decisions.length !== 1 || reasons.length !== 1 || stops.length + continues.length !== 1) {
    return undefined;
  }

  // Drop the outcome and the words that only connect it to the condition.
  const condition = rest
    .replace(/once that matches,?/g, ' ¤ ')
    .replace(
      /(?:[\s,.;]*\b(?:then|and)\b)?[\s,.;]*¤(?:[\s,.;]*(?:¤|\band\b(?=[\s,.;]*¤)))*/g,
      ' ¤ ',
    )
    .replace(/^[\s¤,.;]+|[\s¤,.;]+$/g, '')
    .replace(/^(?:if|when|whenever)\b|^(?:when|if)\s+/, '')
    .replace(/\s*\b(?:when|if|whenever)$/, '')
    .replace(/^[\s¤,.;]*(?:if|when|whenever)\b/, '')
    .trim();
  if (!condition || condition.includes('¤') || !decision || !reason) return undefined;

  const parser = new Parser(condition, source.strings);
  const when = parser.list();
  if (!when || !parser.done) return undefined;

  const then = decision.toUpperCase() as Decision;
  return {
    when,
    then: { decision: then, reason, freeze: then === 'DECLINE' && freezes.length > 0 },
    stop: stops.length === 1,
  };
}

/** Rule Language §1.8: one enabled rule that cannot be compiled fails the whole ruleset. */
export const compileRuleset: CompileRuleset = (ruleset) => {
  const compiled: CompiledRule[] = [];
  for (const rule of ruleset.rules.filter((candidate) => candidate.enabled)) {
    const result = compileText(rule.text);
    if (!result) return { ok: false };
    compiled.push({ id: rule.id, ...result });
  }
  return { ok: true, compiled };
};
