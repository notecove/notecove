import Fastify, { FastifyInstance } from 'fastify';
import * as Y from 'yjs';
import { getCLIAuthorization, CLIAuthorization } from '../cli-auth/cli-auth-store.js';
import { handleCLIAuthRequest } from '../cli-auth/cli-auth-handler.js';
import type { HandlerContext } from '../ipc/handlers/types';
import type { SqliteDatabase } from '../database';
import type { TaskFilter } from '../database/task-repository';
import type { ProjectCache } from '../database/project-repository';

// Extend FastifyRequest to include cliAuth property
declare module 'fastify' {
  interface FastifyRequest {
    cliAuth?: CLIAuthorization;
  }
}

export interface CLIServerOptions {
  socketPath: string;
}

// Context is set after server creation when IPCHandlers is initialized
let handlerContext: HandlerContext | null = null;

export function setCLIServerContext(ctx: HandlerContext): void {
  handlerContext = ctx;
  console.log('[CLI Server] Handler context set');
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
    request.cliAuth = auth;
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
  fastify.get('/cli/health', () => {
    return { status: 'ok' };
  });

  // Task operations (Phase 6)
  fastify.post<{
    Body: {
      title: string;
      projectSlugPrefix: string;
      typeId?: string;
      priority?: number;
      parentTaskId?: string;
      folderId?: string;
      description?: string;
    };
  }>('/cli/tasks', async (request, reply) => {
    if (!handlerContext) {
      reply.code(503).send({ error: 'Server not ready' });
      return;
    }

    const {
      title,
      projectSlugPrefix,
      typeId,
      priority,
      parentTaskId,
      folderId,
      description,
    } = request.body;

    try {
      const { database, crdtManager, broadcastToAll } = handlerContext;
      const taskRepo = (database as SqliteDatabase).getTaskRepository();
      const projectRepo = (database as SqliteDatabase).getProjectRepository();

      // Find project by slug prefix
      const projects = await projectRepo.listProjects();
      const project = projects.find((p: ProjectCache) => p.slugPrefix === projectSlugPrefix);

      if (!project) {
        reply.code(404).send({ error: `Project not found: ${projectSlugPrefix}` });
        return;
      }

      // Create task input
      const input = {
        title,
        projectId: project.id,
        typeId,
        priority,
        parentTaskId,
        folderId,
        description,
      };

      // Use the same logic as the IPC handler - create in database
      const task = await taskRepo.createTask(input);

      // Load the note through CRDT manager to initialize
      await crdtManager.loadNote(task.id, task.sdId, true);

      const noteDoc = crdtManager.getNoteDoc(task.id);
      const doc = crdtManager.getDocument(task.id);
      if (noteDoc && doc) {
        noteDoc.initializeNote({
          id: task.id,
          created: task.created,
          modified: task.modified,
          sdId: task.sdId,
          folderId: task.folderId,
          deleted: false,
          pinned: false,
          isTask: true,
          projectId: task.projectId,
          stateId: task.stateId,
          priority: task.priority,
          typeId: task.typeId,
          color: task.color,
          parentTaskId: task.parentTaskId,
          boardPositions: null,
        });

        // Add task title to CRDT content
        doc.transact(() => {
          const content = doc.getXmlFragment('content');
          if (content.length > 0 && task.title) {
            const firstElement = content.get(0);
            if (firstElement instanceof Y.XmlElement) {
              const textNode = new Y.XmlText();
              textNode.insert(0, task.title);
              firstElement.insert(0, [textNode]);
            }
          }
        });
      }

      // Unload the note
      await crdtManager.unloadNote(task.id);

      // Broadcast event
      broadcastToAll('task:created', {
        task,
        projectId: task.projectId,
        folderId: task.folderId,
      });

      return task;
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      reply.code(500).send({ error: message });
    }
  });

  // Get task by ID
  fastify.get<{
    Params: { taskId: string };
  }>('/cli/tasks/:taskId', async (request, reply) => {
    if (!handlerContext) {
      reply.code(503).send({ error: 'Server not ready' });
      return;
    }

    const { taskId } = request.params;

    try {
      const { database } = handlerContext;
      const taskRepo = (database as SqliteDatabase).getTaskRepository();
      const task = await taskRepo.getTask(taskId);

      if (!task) {
        reply.code(404).send({ error: 'Task not found' });
        return;
      }

      return task;
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      reply.code(500).send({ error: message });
    }
  });

  // List tasks
  fastify.get<{
    Querystring: {
      projectId?: string;
      projectSlugPrefix?: string;
      state?: string;
      priority?: string;
      limit?: string;
    };
  }>('/cli/tasks', async (request, reply) => {
    if (!handlerContext) {
      reply.code(503).send({ error: 'Server not ready' });
      return;
    }

    const { projectSlugPrefix, state, priority, limit } = request.query;

    try {
      const { database } = handlerContext;
      const taskRepo = (database as SqliteDatabase).getTaskRepository();
      const projectRepo = (database as SqliteDatabase).getProjectRepository();

      let projectId: string | undefined;
      if (projectSlugPrefix) {
        const projects = await projectRepo.listProjects();
        const project = projects.find((p) => p.slugPrefix === projectSlugPrefix);
        if (project) {
          projectId = project.id;
        }
      }

      const filter: TaskFilter = {
        projectId,
        stateName: state,
        priority: priority ? parseInt(priority) : undefined,
      };

      const tasks = await taskRepo.listTasks(filter);
      const limitNum = limit ? parseInt(limit) : undefined;

      return limitNum ? tasks.slice(0, limitNum) : tasks;
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      reply.code(500).send({ error: message });
    }
  });

  // Start server on Unix socket or named pipe
  await fastify.listen({ path: socketPath });
  console.log(`[CLI Server] Listening on ${socketPath}`);

  return fastify;
}
