/** Rule Language §1.1: the shape a compiled rule takes. Produced by the compiler (not built yet). */
export type Condition =
  | { fact: string; op: string; value?: unknown }
  | { all: Condition[] }
  | { any: Condition[] }
  | { not: Condition };

export interface CompiledRule {
  id: string;
  when: Condition;
}
