import Fastify, { FastifyInstance } from 'fastify';
import { getCLIAuthorization } from '../cli-auth/cli-auth-store.js';
import { handleCLIAuthRequest } from '../cli-auth/cli-auth-handler.js';

export interface CLIServerOptions {
  socketPath: string;
}

/**
 * Create and start the CLI server on a Unix socket or named pipe.
 */
export async function createCLIServer(options: CLIServerOptions): Promise<FastifyInstance> {
  const { socketPath } = options;
  const fastify = Fastify({
    logger: false,
  });

  // Auth middleware - validates shared secret for all routes except /cli/auth
  fastify.addHook('preHandler', async (request, reply) => {
    // Skip auth for /cli/auth endpoint
    if (request.url === '/cli/auth') {
      return;
    }

    const authHeader = request.headers.authorization;
    if (!authHeader?.startsWith('Bearer ')) {
      reply.code(401).send({ error: 'Missing authorization' });
      return;
    }

    const secret = authHeader.substring(7);
    const auth = getCLIAuthorization(secret);

    if (!auth) {
      reply.code(401).send({ error: 'Invalid authorization' });
      return;
    }

    // Attach auth to request for use in handlers
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (request as any).cliAuth = auth;
  });

  // CLI auth request (no auth required)
  fastify.post<{
    Body: {
      projectSlugPrefix: string;
      cwd: string;
    };
  }>('/cli/auth', async (request) => {
    const { projectSlugPrefix, cwd } = request.body;
    return handleCLIAuthRequest(projectSlugPrefix, cwd);
  });

  // Health check endpoint
  fastify.get('/cli/health', async () => {
    return { status: 'ok' };
  });

  // Task operations (Phase 6)
  // TODO: Implement task CRUD endpoints

  // Start server on Unix socket or named pipe
  await fastify.listen({ path: socketPath });
  console.log(`[CLI Server] Listening on ${socketPath}`);

  return fastify;
}
