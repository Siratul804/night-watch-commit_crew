import Fastify, { type FastifyInstance } from 'fastify';
import type { PoolConfig } from 'pg';
import type { EvaluateRules } from './modules/bank/rule-evaluator.js';
import { compileRuleset as defaultCompileRuleset } from './modules/rules/compiler.js';
import { evaluateRules as defaultEvaluateRules } from './modules/rules/evaluator.js';
import type { CompileRuleset } from './modules/sessions/ruleset.js';
import { databasePlugin } from './plugins/database.js';
import { decideRoute } from './routes/decide.route.js';
import { healthRoute } from './routes/health.route.js';

export interface AppOptions {
  database: PoolConfig;
  logger?: boolean;
  compileRuleset?: CompileRuleset;
  evaluateRules?: EvaluateRules;
}

export async function buildApp(options: AppOptions): Promise<FastifyInstance> {
  const app = Fastify({
    logger: options.logger ?? true,
  });

  await app.register(databasePlugin, options.database);
  await app.register(healthRoute);
  await app.register(decideRoute, {
    compileRuleset: options.compileRuleset ?? defaultCompileRuleset,
    evaluateRules: options.evaluateRules ?? defaultEvaluateRules,
  });

  return app;
}
