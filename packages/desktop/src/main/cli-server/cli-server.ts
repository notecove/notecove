import Fastify, { FastifyInstance } from 'fastify';
import * as Y from 'yjs';
import fs from 'fs';
import path from 'path';
import { getCLIAuthorization, CLIAuthorization } from '../cli-auth/cli-auth-store.js';
import { handleCLIAuthRequest } from '../cli-auth/cli-auth-handler.js';
import type { HandlerContext } from '../ipc/handlers/types';
import type { SqliteDatabase } from '../database';
import type { TaskFilter, TaskCache } from '../database/task-repository';
import type { ProjectCache } from '../database/project-repository';
import type { UpdateTaskInput, TaskPriority } from '@notecove/shared';
import type { CommentThreadCache, CommentReplyCache } from '@notecove/shared';
import { formatTaskSlug } from '@notecove/shared';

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
 * Transform TaskCache to include slug property for CLI responses
 */
function formatTaskForCLI(task: TaskCache) {
  const slug = formatTaskSlug(task.projectSlugPrefix, task.id, 3);
  return {
    ...task,
    slug,
  };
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

      // Create task input - only include priority if it's a valid TaskPriority
      const input: {
        title: string;
        projectId: string;
        typeId?: string;
        priority?: TaskPriority;
        parentTaskId?: string;
        folderId?: string;
        description?: string;
      } = {
        title,
        projectId: project.id,
      };

      if (typeId !== undefined) input.typeId = typeId;
      if (priority !== undefined && priority >= 1 && priority <= 5) {
        input.priority = priority as TaskPriority;
      }
      if (parentTaskId !== undefined) input.parentTaskId = parentTaskId;
      if (folderId !== undefined) input.folderId = folderId;
      if (description !== undefined) input.description = description;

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

      return formatTaskForCLI(task);
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      reply.code(500).send({ error: message });
      return;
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

      return formatTaskForCLI(task);
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      reply.code(500).send({ error: message });
      return;
    }
  });

  // Update task
  fastify.patch<{
    Params: { taskId: string };
    Body: UpdateTaskInput;
  }>('/cli/tasks/:taskId', async (request, reply) => {
    if (!handlerContext) {
      reply.code(503).send({ error: 'Server not ready' });
      return;
    }

    const { taskId } = request.params;
    const updates = request.body;

    try {
      const { database, broadcastToAll } = handlerContext;
      const taskRepo = (database as SqliteDatabase).getTaskRepository();

      // Update task in database
      const task = await taskRepo.updateTask(taskId, updates);

      // Broadcast event
      broadcastToAll('task:updated', {
        task,
        projectId: task.projectId,
        updates,
      });

      return formatTaskForCLI(task);
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      reply.code(500).send({ error: message });
      return;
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

      // Build filter object conditionally to satisfy exactOptionalPropertyTypes
      const filter: TaskFilter = {};

      if (projectId !== undefined) {
        filter.projectId = projectId;
      }

      if (state !== undefined) {
        filter.stateId = state;
      }

      if (priority) {
        const num = parseInt(priority);
        if (num >= 1 && num <= 5) {
          filter.priority = num as TaskPriority;
        }
      }

      const tasks = await taskRepo.listTasks(filter);
      const limitNum = limit ? parseInt(limit) : undefined;
      const limitedTasks = limitNum ? tasks.slice(0, limitNum) : tasks;

      return limitedTasks.map(formatTaskForCLI);
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      reply.code(500).send({ error: message });
      return;
    }
  });

  // Search tasks
  fastify.get<{
    Querystring: {
      q: string;
      projectSlugPrefix?: string;
      state?: string;
      priority?: string;
      limit?: string;
    };
  }>('/cli/tasks/search', async (request, reply) => {
    if (!handlerContext) {
      reply.code(503).send({ error: 'Server not ready' });
      return;
    }

    const { q: query, projectSlugPrefix, state, priority, limit } = request.query;

    if (!query) {
      reply.code(400).send({ error: 'Query parameter "q" is required' });
      return;
    }

    try {
      const { database } = handlerContext;
      const taskRepo = (database as SqliteDatabase).getTaskRepository();
      const projectRepo = (database as SqliteDatabase).getProjectRepository();

      // Build filter
      const filter: TaskFilter = {};

      if (projectSlugPrefix) {
        const projects = await projectRepo.listProjects();
        const project = projects.find((p) => p.slugPrefix === projectSlugPrefix);
        if (project) {
          filter.projectId = project.id;
        }
      }

      if (state !== undefined) {
        filter.stateId = state;
      }

      if (priority) {
        const num = parseInt(priority);
        if (num >= 1 && num <= 5) {
          filter.priority = num as TaskPriority;
        }
      }

      const tasks = await taskRepo.searchTasks(query, filter);
      const limitNum = limit ? parseInt(limit) : undefined;
      const limitedTasks = limitNum ? tasks.slice(0, limitNum) : tasks;

      return limitedTasks.map(formatTaskForCLI);
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      reply.code(500).send({ error: message });
      return;
    }
  });

  // Get ready tasks (tasks ready to work on)
  fastify.get<{
    Querystring: {
      projectSlugPrefix?: string;
      priority?: string;
      limit?: string;
    };
  }>('/cli/tasks/ready', async (request, reply) => {
    if (!handlerContext) {
      reply.code(503).send({ error: 'Server not ready' });
      return;
    }

    const { projectSlugPrefix, priority, limit } = request.query;

    try {
      const { database } = handlerContext;
      const taskRepo = (database as SqliteDatabase).getTaskRepository();
      const projectRepo = (database as SqliteDatabase).getProjectRepository();

      // Build filter
      const filter: TaskFilter = {};

      if (projectSlugPrefix) {
        const projects = await projectRepo.listProjects();
        const project = projects.find((p) => p.slugPrefix === projectSlugPrefix);
        if (project) {
          filter.projectId = project.id;
        }
      }

      if (priority) {
        const num = parseInt(priority);
        if (num >= 1 && num <= 5) {
          filter.priority = num as TaskPriority;
        }
      }

      const tasks = await taskRepo.getReadyTasks(filter);
      const limitNum = limit ? parseInt(limit) : undefined;
      const limitedTasks = limitNum ? tasks.slice(0, limitNum) : tasks;

      return limitedTasks.map(formatTaskForCLI);
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      reply.code(500).send({ error: message });
      return;
    }
  });

  // Get comments for a task
  fastify.get<{
    Params: { taskId: string };
  }>('/cli/tasks/:taskId/comments', async (request, reply) => {
    if (!handlerContext) {
      reply.code(503).send({ error: 'Server not ready' });
      return;
    }

    const { taskId } = request.params;

    try {
      const { database } = handlerContext;
      const db = database as SqliteDatabase;
      const taskRepo = db.getTaskRepository();

      // Verify task exists
      const task = await taskRepo.getTask(taskId);
      if (!task) {
        reply.code(404).send({ error: 'Task not found' });
        return;
      }

      // Get comment threads for the task (tasks use their note ID)
      const threads = await db.getCommentThreadsForNote(taskId);

      // Get replies for each thread
      const threadsWithReplies = await Promise.all(
        threads.map(async (thread: CommentThreadCache) => {
          const replies: CommentReplyCache[] = await db.getRepliesForThread(thread.id);
          return {
            ...thread,
            replies,
          };
        })
      );

      return threadsWithReplies;
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      reply.code(500).send({ error: message });
      return;
    }
  });

  // Start server on Unix socket or named pipe
  // Ensure socket directory exists on Unix systems
  if (process.platform !== 'win32') {
    const socketDir = path.dirname(socketPath);
    fs.mkdirSync(socketDir, { recursive: true });

    // Remove existing socket file if it exists (from previous crashed instance)
    try {
      fs.unlinkSync(socketPath);
    } catch {
      // Ignore error if file doesn't exist
    }
  }

  await fastify.listen({ path: socketPath });
  console.log(`[CLI Server] Listening on ${socketPath}`);

  return fastify;
}
