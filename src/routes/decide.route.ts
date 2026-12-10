import type { FastifyPluginCallback } from 'fastify';

export const decideRoute: FastifyPluginCallback = (app, _options, done) => {
  app.post('/decide', (_request, reply) => {
    // TEMPORARY TASK 3 IMPLEMENTATION:
    // This is deliberately not a final event-processing response contract.
    // Replace this handler with the session/event processor after Task 3 validation.
    return reply.code(501).send({
      error: 'TEMPORARY_DECIDE_NOT_IMPLEMENTED',
    });
  });
  done();
};
