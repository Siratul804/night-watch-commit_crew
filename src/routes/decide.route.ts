import type { FastifyPluginCallback } from 'fastify';
import { dispatch } from '../modules/events/dispatcher.js';
import type { Engine } from '../modules/sessions/session.service.js';

export const decideRoute: FastifyPluginCallback<Engine> = (app, options, done) => {
  // Take the body as text so bad JSON gets the official error. Scoped to this plugin.
  app.removeAllContentTypeParsers();
  app.addContentTypeParser('*', { parseAs: 'string' }, (_request, body, parsed) => {
    parsed(null, body);
  });

  app.post('/decide', async (request, reply) => {
    const body = typeof request.body === 'string' ? request.body : '';
    const response = await dispatch(app.database, options, body);
    return reply.code(response.status).send(response.body);
  });
  done();
};
