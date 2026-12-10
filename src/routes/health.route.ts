import type { FastifyPluginCallback } from 'fastify';

export const healthRoute: FastifyPluginCallback = (app, _options, done) => {
  app.get('/health', (_request, reply) => {
    return reply.code(200).send({ status: 'ok' });
  });
  done();
};
