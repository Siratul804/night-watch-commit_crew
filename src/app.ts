import Fastify, { type FastifyInstance } from 'fastify';
import type { PoolConfig } from 'pg';
import { type EvaluateRules, noMatchEvaluator } from './modules/bank/rule-evaluator.js';
import {
  type CompileRuleset,
  compileRuleset as defaultCompileRuleset,
} from './modules/sessions/ruleset.js';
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
    evaluateRules: options.evaluateRules ?? noMatchEvaluator,
  });

  return app;
}
