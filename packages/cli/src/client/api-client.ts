import http from 'http';
import { promises as fsPromises } from 'fs';
import path from 'path';
import type { NotecoveConfig, CLIAccessScope } from '../config/types.js';
import type {
  TaskResponse,
  CommentThreadResponse,
  CommentInputFormat,
  ProjectResponse,
  ProjectShowResponse,
  ProjectChangeResponse,
  FolderResponse,
  FolderShowResponse,
  FolderMutationResponse,
} from '../types.js';
import { logRequest, logResponse, logError } from '../utils/logger.js';
import { DEFAULT_TIMEOUT_MS } from '../config/timeout.js';
import type { z } from 'zod';
import type { SearchAdvancedResponseSchema, SimilarResult } from '@notecove/shared/schemas';
import type { HistorySession, HistoryTag, HistoryDiffResponse } from '@notecove/shared/schemas';
import type {
  SmartFolderResponse,
  FilterConfigSchema,
  SortConfigSchema,
  SmartFolderQueryResponseSchema,
} from '@notecove/shared/schemas';
import type { Channel, Message, Reply, Reaction } from '@notecove/shared/schemas';

type SearchAdvancedResult = z.infer<typeof SearchAdvancedResponseSchema>[number];
type FilterConfig = z.infer<typeof FilterConfigSchema>;
type SortConfig = z.infer<typeof SortConfigSchema>;
type SmartFolderQueryResult = z.infer<typeof SmartFolderQueryResponseSchema>[number];

/**
 * Thrown when the server returns a non-2xx response with a JSON error body.
 * Carries the extracted error message and optional context (e.g. surrounding
 * note lines for diff failures).
 */
export class ApiError extends Error {
  readonly context?: string;

  constructor(message: string, context?: string) {
    super(message);
    this.name = 'ApiError';
    this.context = context;
  }
}

/** A non-2xx response that carried no `{error}` message: keeps the status code and raw body. */
export class HttpStatusError extends Error {
  constructor(
    readonly statusCode: number,
    readonly body: string
  ) {
    super(`Request failed: ${statusCode} ${body}`);
    this.name = 'HttpStatusError';
  }
}

/**
 * Thrown when the desktop app accepts a connection but never responds within
 * the configured timeout (gh#116) — e.g. the laptop slept mid-request. No
 * request-id/ack mechanism exists yet to know whether the instance actually
 * received a mutating request, so `retrySafe` is a verb-based heuristic:
 * GET is idempotent and safe to retry; POST/PUT/PATCH/DELETE may have
 * already reached the instance, so retrying is only "ambiguous".
 */
export class TimeoutError extends Error {
  constructor(
    readonly retrySafe: 'safe' | 'ambiguous',
    timeoutMs: number
  ) {
    super(`Request timed out after ${timeoutMs}ms`);
    this.name = 'TimeoutError';
  }
}

function retrySafetyFor(method: string): 'safe' | 'ambiguous' {
  return method.toUpperCase() === 'GET' ? 'safe' : 'ambiguous';
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/** The `status` string of a 409/422 error body, if the error is one */
function statusBody(err: unknown): string | undefined {
  if (!(err instanceof HttpStatusError)) return undefined;
  if (err.statusCode !== 409 && err.statusCode !== 422) return undefined;
  const parsed = parseJson(err.body) as { status?: unknown } | undefined;
  return typeof parsed?.status === 'string' ? parsed.status : undefined;
}

/** Internal to api-client — not exported; no external consumers exist (verified by knip). */
interface AttachmentUploadResult {
  attachmentId: string;
  filename: string;
  mimeType: string;
  size: number;
  sdId: string;
}

export class APIClient {
  constructor(
    private socketPath: string,
    private config?: NotecoveConfig,
    private timeoutMs: number = DEFAULT_TIMEOUT_MS
  ) {}

  private async request<T>(method: string, path: string, body?: unknown): Promise<T> {
    const startTime = Date.now();
    logRequest(method, path);

    return new Promise((resolve, reject) => {
      let settled = false;
      const bodyString = body ? JSON.stringify(body) : undefined;

      const options: http.RequestOptions = {
        socketPath: this.socketPath,
        path,
        method,
        headers: {
          ...(bodyString ? { 'Content-Type': 'application/json' } : {}),
          ...(bodyString ? { 'Content-Length': Buffer.byteLength(bodyString) } : {}),
          ...(this.config
            ? {
                Authorization: `Bearer ${this.config.sharedSecret}`,
              }
            : {}),
        },
      };

      const req = http.request(options, (res) => {
        let data = '';
        res.on('data', (chunk) => (data += chunk));
        res.on('end', () => {
          if (settled) return;
          settled = true;

          const duration = Date.now() - startTime;
          logResponse(res.statusCode!, duration);

          if (res.statusCode! < 200 || res.statusCode! >= 300) {
            let error: Error;
            try {
              const parsed = JSON.parse(data) as Record<string, unknown>;
              if (typeof parsed.error === 'string') {
                const context = typeof parsed.context === 'string' ? parsed.context : undefined;
                error = new ApiError(parsed.error, context);
              } else {
                error = new HttpStatusError(res.statusCode!, data);
              }
            } catch {
              error = new HttpStatusError(res.statusCode!, data);
            }
            logError(error);
            reject(error);
            return;
          }
          try {
            resolve(JSON.parse(data) as T);
          } catch (err) {
            const error = new Error(`Invalid JSON response: ${data}`);
            logError(error instanceof Error ? error : new Error(String(err)));
            reject(error);
          }
        });
      });

      req.setTimeout(this.timeoutMs, () => {
        if (settled) return;
        settled = true;
        const error = new TimeoutError(retrySafetyFor(method), this.timeoutMs);
        logError(error);
        reject(error);
        req.destroy();
      });

      req.on('error', (err) => {
        if (settled) return;
        settled = true;
        const error = new Error(`Connection failed: ${err.message}`);
        logError(error);
        reject(error);
      });

      if (bodyString) {
        req.write(bodyString);
      }
      req.end();
    });
  }

  async requestBinary(path: string): Promise<{ data: Buffer; contentType: string }> {
    const startTime = Date.now();
    logRequest('GET', path);

    return new Promise((resolve, reject) => {
      let settled = false;
      const options: http.RequestOptions = {
        socketPath: this.socketPath,
        path,
        method: 'GET',
        headers: {
          ...(this.config ? { Authorization: `Bearer ${this.config.sharedSecret}` } : {}),
        },
      };

      const req = http.request(options, (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => {
          if (settled) return;
          settled = true;

          const duration = Date.now() - startTime;
          logResponse(res.statusCode!, duration);

          if (res.statusCode! < 200 || res.statusCode! >= 300) {
            const body = Buffer.concat(chunks).toString('utf8');
            let error: Error;
            try {
              const parsed = JSON.parse(body) as Record<string, unknown>;
              error =
                typeof parsed.error === 'string'
                  ? new ApiError(parsed.error)
                  : new Error(`Request failed: ${res.statusCode} ${body}`);
            } catch {
              error = new Error(`Request failed: ${res.statusCode} ${body}`);
            }
            logError(error);
            reject(error);
            return;
          }

          resolve({
            data: Buffer.concat(chunks),
            contentType: (res.headers['content-type'] as string) || 'application/octet-stream',
          });
        });
      });

      req.setTimeout(this.timeoutMs, () => {
        if (settled) return;
        settled = true;
        const error = new TimeoutError('safe', this.timeoutMs);
        logError(error);
        reject(error);
        req.destroy();
      });

      req.on('error', (err) => {
        if (settled) return;
        settled = true;
        const error = new Error(`Connection failed: ${err.message}`);
        logError(error);
        reject(error);
      });

      req.end();
    });
  }

  async requestCLIAccess(params: {
    projectSlugPrefix: string;
    cwd: string;
    scope?: CLIAccessScope;
    /** Pre-shared token for the headless daemon's token-based auth (bypasses dialog approval). */
    token?: string;
  }): Promise<{ approved: boolean; sharedSecret?: string; resolvedScope?: CLIAccessScope }> {
    return this.request<{
      approved: boolean;
      sharedSecret?: string;
      resolvedScope?: CLIAccessScope;
    }>('POST', '/cli/auth', params);
  }

  async healthCheck(): Promise<{ status: string }> {
    return this.request<{ status: string }>('GET', '/cli/health');
  }

  // Task operations (Phase 6)
  async createTask(input: {
    title: string;
    projectSlugPrefix: string;
    stateId?: string;
    typeIds?: string[];
    priority?: number;
    parentTaskId?: string;
    folderId?: string;
    content?: string;
    contentFormat?: 'text' | 'markdown' | 'json';
    assigneeId?: string;
  }): Promise<TaskResponse> {
    return this.request<TaskResponse>('POST', '/cli/tasks', input);
  }

  async getTask(
    taskId: string,
    contentFormat: 'text' | 'markdown' | 'json' | 'markdown-with-comments' = 'markdown',
    timestamp?: number | string,
    includeContent = false
  ): Promise<TaskResponse> {
    const params = new URLSearchParams({ format: contentFormat });
    if (timestamp !== undefined) params.set('timestamp', String(timestamp));
    if (includeContent) params.set('includeContent', 'true');
    return this.request<TaskResponse>('GET', `/cli/tasks/${taskId}?${params.toString()}`);
  }

  async updateTask(
    taskId: string,
    updates: {
      title?: string;
      stateId?: string;
      priority?: number;
      typeId?: string | null;
      assigneeId?: string | null;
    }
  ): Promise<TaskResponse> {
    return this.request<TaskResponse>('PATCH', `/cli/tasks/${taskId}`, updates);
  }

  async updateTaskContent(
    taskId: string,
    content: string,
    format: 'text' | 'markdown' | 'json' = 'text',
    replace?: boolean
  ): Promise<{ success: boolean }> {
    return this.request<{ success: boolean }>('PUT', `/cli/tasks/${taskId}/content`, {
      content,
      format,
      replace,
    });
  }

  async deleteTask(taskId: string): Promise<{ success: boolean }> {
    return this.request<{ success: boolean }>('DELETE', `/cli/tasks/${taskId}`);
  }

  async moveTaskToProject(
    taskId: string,
    targetProjectSlugPrefix: string,
    opts?: {
      moveToDefaultFolder?: boolean;
      stateId?: string;
      typeId?: string | null;
      confirmPlaintext?: boolean;
    }
  ): Promise<TaskResponse> {
    return this.request<TaskResponse>('POST', `/cli/tasks/${taskId}/move-to-project`, {
      targetProjectSlugPrefix,
      moveToDefaultFolder: opts?.moveToDefaultFolder,
      stateId: opts?.stateId,
      typeId: opts?.typeId,
      confirmPlaintext: opts?.confirmPlaintext,
    });
  }

  async listTasks(filter?: {
    projectSlugPrefix?: string;
    state?: string;
    priority?: number;
    type?: string;
    folder?: string;
    parentTaskId?: string;
    limit?: number;
    offset?: number;
    assigneeIds?: string[];
    unassigned?: boolean;
  }): Promise<TaskResponse[]> {
    const params = new URLSearchParams();
    if (filter?.projectSlugPrefix) params.set('projectSlugPrefix', filter.projectSlugPrefix);
    if (filter?.state) params.set('state', filter.state);
    if (filter?.priority !== undefined) params.set('priority', String(filter.priority));
    if (filter?.type) params.set('type', filter.type);
    if (filter?.folder) params.set('folder', filter.folder);
    if (filter?.parentTaskId) params.set('parentTaskId', filter.parentTaskId);
    if (filter?.limit !== undefined) params.set('limit', String(filter.limit));
    if (filter?.offset !== undefined) params.set('offset', String(filter.offset));
    if (filter?.unassigned) {
      params.set('unassigned', 'true');
    } else if (filter?.assigneeIds && filter.assigneeIds.length > 0) {
      for (const id of filter.assigneeIds) {
        params.append('assignee', id);
      }
    }

    const query = params.toString();
    return this.request<TaskResponse[]>('GET', query ? `/cli/tasks?${query}` : '/cli/tasks');
  }

  async searchTasks(
    query: string,
    filter?: {
      projectSlugPrefix?: string;
      state?: string;
      priority?: number;
      limit?: number;
    }
  ): Promise<TaskResponse[]> {
    const params = new URLSearchParams();
    params.set('q', query);
    if (filter?.projectSlugPrefix) params.set('projectSlugPrefix', filter.projectSlugPrefix);
    if (filter?.state) params.set('state', filter.state);
    if (filter?.priority !== undefined) params.set('priority', String(filter.priority));
    if (filter?.limit !== undefined) params.set('limit', String(filter.limit));

    return this.request<TaskResponse[]>('GET', `/cli/tasks/search?${params.toString()}`);
  }

  async getReadyTasks(filter?: {
    projectSlugPrefix?: string;
    priority?: number;
    limit?: number;
  }): Promise<TaskResponse[]> {
    const params = new URLSearchParams();
    if (filter?.projectSlugPrefix) params.set('projectSlugPrefix', filter.projectSlugPrefix);
    if (filter?.priority !== undefined) params.set('priority', String(filter.priority));
    if (filter?.limit !== undefined) params.set('limit', String(filter.limit));

    const query = params.toString();
    return this.request<TaskResponse[]>(
      'GET',
      query ? `/cli/tasks/ready?${query}` : '/cli/tasks/ready'
    );
  }

  async getTaskComments(taskId: string, fields?: string): Promise<CommentThreadResponse[]> {
    const query = fields ? `?fields=${encodeURIComponent(fields)}` : '';
    return this.request<CommentThreadResponse[]>('GET', `/cli/tasks/${taskId}/comments${query}`);
  }

  async createComment(
    taskId: string,
    content: string,
    authorName?: string,
    format?: CommentInputFormat
  ): Promise<{ success: boolean; threadId: string; thread: CommentThreadResponse }> {
    return this.request<{ success: boolean; threadId: string; thread: CommentThreadResponse }>(
      'POST',
      `/cli/tasks/${taskId}/comments`,
      {
        content,
        ...(authorName !== undefined ? { authorName } : {}),
        ...(format !== undefined ? { format } : {}),
      }
    );
  }

  async replyToComment(
    taskId: string,
    threadId: string,
    content: string,
    authorName?: string,
    format?: CommentInputFormat
  ): Promise<{ success: boolean; replyId: string }> {
    return this.request<{ success: boolean; replyId: string }>(
      'POST',
      `/cli/tasks/${taskId}/comments/${threadId}/replies`,
      {
        content,
        ...(authorName !== undefined ? { authorName } : {}),
        ...(format !== undefined ? { format } : {}),
      }
    );
  }

  // Note comment operations
  async getNoteComments(noteId: string, fields?: string): Promise<CommentThreadResponse[]> {
    const query = fields ? `?fields=${encodeURIComponent(fields)}` : '';
    return this.request<CommentThreadResponse[]>('GET', `/cli/notes/${noteId}/comments${query}`);
  }

  async createNoteComment(
    noteId: string,
    content: string,
    markParams?: {
      markLine: number;
      markColStart: number;
      markColEnd: number;
      markText?: string;
    },
    authorName?: string,
    format?: CommentInputFormat
  ): Promise<{ success: boolean; threadId: string; thread: CommentThreadResponse }> {
    return this.request<{ success: boolean; threadId: string; thread: CommentThreadResponse }>(
      'POST',
      `/cli/notes/${noteId}/comments`,
      {
        content,
        ...markParams,
        ...(authorName !== undefined ? { authorName } : {}),
        ...(format !== undefined ? { format } : {}),
      }
    );
  }

  async replyToNoteComment(
    noteId: string,
    threadId: string,
    content: string,
    authorName?: string,
    format?: CommentInputFormat
  ): Promise<{ success: boolean; replyId: string }> {
    return this.request<{ success: boolean; replyId: string }>(
      'POST',
      `/cli/notes/${noteId}/comments/${threadId}/replies`,
      {
        content,
        ...(authorName !== undefined ? { authorName } : {}),
        ...(format !== undefined ? { format } : {}),
      }
    );
  }

  async resolveNoteComment(noteId: string, threadId: string): Promise<{ success: boolean }> {
    return this.request<{ success: boolean }>(
      'PATCH',
      `/cli/notes/${noteId}/comments/${threadId}`,
      { resolved: true }
    );
  }

  async reopenNoteComment(noteId: string, threadId: string): Promise<{ success: boolean }> {
    return this.request<{ success: boolean }>(
      'PATCH',
      `/cli/notes/${noteId}/comments/${threadId}`,
      { resolved: false }
    );
  }

  // Chat channel operations
  async createChannel(params: {
    sdId: string;
    name: string;
    participants?: string[];
  }): Promise<{ success: boolean; channelId: string; channel: Channel }> {
    return this.request<{ success: boolean; channelId: string; channel: Channel }>(
      'POST',
      '/cli/channels',
      params
    );
  }

  async listChannels(sdId: string): Promise<Channel[]> {
    return this.request<Channel[]>('GET', `/cli/channels?sdId=${encodeURIComponent(sdId)}`);
  }

  async getChannel(channelId: string): Promise<Channel> {
    return this.request<Channel>('GET', `/cli/channels/${channelId}`);
  }

  async postChannelMessage(
    channelId: string,
    content: string,
    authorName?: string,
    format?: CommentInputFormat
  ): Promise<{ success: boolean; messageId: string; message: Message | null }> {
    return this.request<{ success: boolean; messageId: string; message: Message | null }>(
      'POST',
      `/cli/channels/${channelId}/messages`,
      {
        content,
        ...(authorName !== undefined ? { authorName } : {}),
        ...(format !== undefined ? { format } : {}),
      }
    );
  }

  async listChannelMessages(
    channelId: string,
    options?: { since?: string; limit?: number }
  ): Promise<{ messages: Message[]; nextCursor: string | null }> {
    const params = new URLSearchParams();
    if (options?.since !== undefined) params.set('since', options.since);
    if (options?.limit !== undefined) params.set('limit', String(options.limit));
    const query = params.toString() ? `?${params.toString()}` : '';
    return this.request<{ messages: Message[]; nextCursor: string | null }>(
      'GET',
      `/cli/channels/${channelId}/messages${query}`
    );
  }

  async replyToChannelMessage(
    channelId: string,
    messageId: string,
    content: string,
    authorName?: string,
    format?: CommentInputFormat
  ): Promise<{ success: boolean; replyId: string; reply: Reply | null }> {
    return this.request<{ success: boolean; replyId: string; reply: Reply | null }>(
      'POST',
      `/cli/channels/${channelId}/messages/${messageId}/replies`,
      {
        content,
        ...(authorName !== undefined ? { authorName } : {}),
        ...(format !== undefined ? { format } : {}),
      }
    );
  }

  async reactToChannelMessage(
    channelId: string,
    messageId: string,
    emoji: string,
    authorName?: string
  ): Promise<{ success: boolean; reactionId: string; reaction: Reaction | null }> {
    return this.request<{ success: boolean; reactionId: string; reaction: Reaction | null }>(
      'POST',
      `/cli/channels/${channelId}/messages/${messageId}/reactions`,
      {
        emoji,
        ...(authorName !== undefined ? { authorName } : {}),
      }
    );
  }

  async deleteChannel(channelId: string): Promise<{ success: boolean; channel: Channel }> {
    return this.request<{ success: boolean; channel: Channel }>(
      'DELETE',
      `/cli/channels/${channelId}`
    );
  }

  async restoreChannel(channelId: string): Promise<{ success: boolean; channel: Channel }> {
    return this.request<{ success: boolean; channel: Channel }>(
      'POST',
      `/cli/channels/${channelId}/restore`
    );
  }

  async purgeChannel(channelId: string): Promise<{ success: boolean }> {
    return this.request<{ success: boolean }>('POST', `/cli/channels/${channelId}/purge`);
  }

  async editChannelMessage(
    channelId: string,
    messageId: string,
    content: string,
    format?: CommentInputFormat
  ): Promise<{ success: boolean; message: Message | null }> {
    return this.request<{ success: boolean; message: Message | null }>(
      'PATCH',
      `/cli/channels/${channelId}/messages/${messageId}`,
      {
        content,
        ...(format !== undefined ? { format } : {}),
      }
    );
  }

  async deleteChannelMessage(
    channelId: string,
    messageId: string
  ): Promise<{ success: boolean; message: Message | null }> {
    return this.request<{ success: boolean; message: Message | null }>(
      'DELETE',
      `/cli/channels/${channelId}/messages/${messageId}`
    );
  }

  // Channel history operations (list/diff/tag only — no restore/duplicate:
  // see channel/history.ts for why those are dropped for chat channels)
  async getChannelHistorySessions(channelId: string): Promise<HistorySession[]> {
    return this.request('GET', `/cli/channels/${channelId}/history/sessions`);
  }

  async getChannelHistoryDiff(
    channelId: string,
    from: number | string,
    to: number | string
  ): Promise<HistoryDiffResponse> {
    return this.request('GET', `/cli/channels/${channelId}/history/diff?from=${from}&to=${to}`);
  }

  async getChannelHistoryTags(channelId: string): Promise<HistoryTag[]> {
    return this.request('GET', `/cli/channels/${channelId}/history/tags`);
  }

  async addChannelHistoryTag(
    channelId: string,
    name: string,
    at?: number | string
  ): Promise<{ id: string; name: string }> {
    return this.request('POST', `/cli/channels/${channelId}/history/tags`, {
      name,
      ...(at !== undefined && { at }),
    });
  }

  async removeChannelHistoryTag(channelId: string, tagId: string): Promise<{ success: boolean }> {
    return this.request('DELETE', `/cli/channels/${channelId}/history/tags/${tagId}`);
  }

  async getChildTasks(taskId: string): Promise<TaskResponse[]> {
    return this.request<TaskResponse[]>('GET', `/cli/tasks/${taskId}/children`);
  }

  async getBlockingTasks(taskId: string): Promise<TaskResponse[]> {
    return this.request<TaskResponse[]>('GET', `/cli/tasks/${taskId}/blockers`);
  }

  async addBlockingTask(
    taskId: string,
    blockingTaskId: string
  ): Promise<{ success: boolean; warning?: string }> {
    return this.request<{ success: boolean; warning?: string }>(
      'POST',
      `/cli/tasks/${taskId}/blockers`,
      { blockingTaskId }
    );
  }

  async removeBlockingTask(taskId: string, blockingTaskId: string): Promise<{ success: boolean }> {
    return this.request<{ success: boolean }>(
      'DELETE',
      `/cli/tasks/${taskId}/blockers/${blockingTaskId}`
    );
  }

  async getDiscoveredFromTasks(taskId: string): Promise<TaskResponse[]> {
    return this.request<TaskResponse[]>('GET', `/cli/tasks/${taskId}/discovered-from`);
  }

  async addDiscoveredFrom(taskId: string, sourceTaskId: string): Promise<{ success: boolean }> {
    return this.request<{ success: boolean }>('POST', `/cli/tasks/${taskId}/discovered-from`, {
      sourceTaskId,
    });
  }

  // Storage directory operations
  async listStorageDirs(): Promise<{ id: string; name: string; path: string }[]> {
    return this.request<{ id: string; name: string; path: string }[]>('GET', '/cli/storage-dirs');
  }

  async createStorageDir(params: {
    name: string;
    path: string;
    sdId?: string;
  }): Promise<{ id: string; name: string; path: string }> {
    return this.request<{ id: string; name: string; path: string }>(
      'POST',
      '/cli/storage-dirs',
      params
    );
  }

  async createEncryptedStorageDir(params: {
    name: string;
    path: string;
    passphrase: string;
    mode?: 'passwordless' | 'password';
    localPassword?: string;
  }): Promise<{ id: string; name: string; path: string; recoveryKey: string; mode: string }> {
    return this.request('POST', '/cli/storage-dirs/encrypted', params);
  }

  async inspectStorageDirPath(path: string): Promise<{
    isSd: boolean;
    encrypted: boolean;
    sdId: string | null;
    keysPresent: boolean;
  }> {
    return this.request('POST', '/cli/storage-dirs/inspect', { path });
  }

  /**
   * Attach an existing encrypted storage directory. Resolves with a status instead of
   * throwing for secret problems so the caller can re-prompt or retry.
   */
  async attachEncryptedStorageDir(params: {
    name: string;
    path: string;
    passphrase?: string;
    recoveryKey?: string;
    mode?: 'passwordless' | 'password';
    localPassword?: string;
  }): Promise<
    | { status: 'attached'; id: string; name: string; path: string; mode: string }
    | { status: 'wrong-secret' | 'not-synced' | 'local-password-required' }
  > {
    try {
      const res = await this.request<{ id: string; name: string; path: string; mode: string }>(
        'POST',
        '/cli/storage-dirs/attach-encrypted',
        params
      );
      return { status: 'attached', ...res };
    } catch (err) {
      const status = statusBody(err);
      if (
        status === 'wrong-secret' ||
        status === 'not-synced' ||
        status === 'local-password-required'
      ) {
        return { status };
      }
      throw err;
    }
  }

  /**
   * Like `request`, but a 409/422 whose body is `{status, ...}` resolves with that body so callers
   * can re-prompt or explain, instead of throwing.
   */
  private async requestWithStatus<T extends { status: string }>(
    method: string,
    path: string,
    body?: unknown
  ): Promise<T> {
    try {
      return await this.request<T>(method, path, body);
    } catch (err) {
      if (err instanceof HttpStatusError && (err.statusCode === 409 || err.statusCode === 422)) {
        const parsed = parseJson(err.body) as { status?: unknown } | undefined;
        if (typeof parsed?.status === 'string') return parsed as T;
      }
      throw err;
    }
  }

  async getStorageDirLockStates(): Promise<
    { sdId: string; name: string; locked: boolean; mode: 'passwordless' | 'password' | null }[]
  > {
    const { storageDirs } = await this.request<{
      storageDirs: {
        sdId: string;
        name: string;
        locked: boolean;
        mode: 'passwordless' | 'password' | null;
      }[];
    }>('GET', '/cli/storage-dirs/lock-states');
    return storageDirs;
  }

  async getConversionProgress(
    sdId: string
  ): Promise<
    { active: false } | { active: true; operation: 'encrypt' | 'decrypt'; filesCopied: number }
  > {
    return this.request('GET', `/cli/storage-dirs/${encodeURIComponent(sdId)}/conversion-progress`);
  }

  async getMigratedStorageDirs(): Promise<
    { sdId: string; name: string; targetSdId: string; direction: 'encrypt' | 'decrypt' }[]
  > {
    return this.request('GET', '/cli/storage-dirs/migrated');
  }

  async unlockStorageDir(
    sdId: string,
    input: { passphrase: string } | { recoveryKey: string } | { localPassword: string },
    opts: { mode?: 'passwordless' | 'password'; newLocalPassword?: string } = {}
  ): Promise<
    | { status: 'unlocked'; mode: 'passwordless' | 'password' }
    | { status: 'wrong-secret' | 'not-synced' | 'local-password-required' | 'no-cached-key' }
  > {
    return this.requestWithStatus('POST', `/cli/storage-dirs/${sdId}/unlock`, {
      ...input,
      ...opts,
    });
  }

  async lockStorageDir(sdId: string): Promise<{ status: 'locked' | 'not-lockable' }> {
    return this.requestWithStatus('POST', `/cli/storage-dirs/${sdId}/lock`);
  }

  async getStorageDirEncryption(sdId: string): Promise<{
    sdId: string;
    name: string;
    locked: boolean;
    mode: 'passwordless' | 'password' | null;
    passwordlessAvailable: boolean;
    slots: { slotId: string; kind: 'passphrase' | 'recovery'; createdAt: number }[];
  }> {
    return this.request('GET', `/cli/storage-dirs/${sdId}/encryption`);
  }

  async setStorageDirUnlockMode(
    sdId: string,
    mode: 'passwordless' | 'password',
    localPassword?: string
  ): Promise<{
    status: 'changed' | 'locked' | 'local-password-required' | 'passwordless-unavailable';
  }> {
    return this.requestWithStatus('POST', `/cli/storage-dirs/${sdId}/unlock-mode`, {
      mode,
      ...(localPassword ? { localPassword } : {}),
    });
  }

  async changeStorageDirLocalPassword(
    sdId: string,
    oldPassword: string,
    newPassword: string
  ): Promise<{ status: 'changed' | 'wrong-secret' | 'not-password-mode' }> {
    return this.requestWithStatus('POST', `/cli/storage-dirs/${sdId}/local-password`, {
      oldPassword,
      newPassword,
    });
  }

  async changeStorageDirPassphrase(
    sdId: string,
    oldPassphrase: string,
    newPassphrase: string
  ): Promise<{ status: 'changed' | 'wrong-secret' | 'not-synced' }> {
    return this.requestWithStatus('POST', `/cli/storage-dirs/${sdId}/passphrase`, {
      oldPassphrase,
      newPassphrase,
    });
  }

  async removeStorageDirSlot(
    sdId: string,
    slotId: string
  ): Promise<
    | { status: 'removed' }
    | { status: 'refused'; reason: 'last-passphrase-slot' | 'recovery-slot-protected' }
  > {
    return this.requestWithStatus('DELETE', `/cli/storage-dirs/${sdId}/slots/${slotId}`);
  }

  async encryptStorageDir(
    sdId: string,
    params: {
      targetPath: string;
      name: string;
      passphrase: string;
      mode?: 'passwordless' | 'password';
      localPassword?: string;
    }
  ): Promise<{ newSdId: string; recoveryKey: string }> {
    return this.request('POST', `/cli/storage-dirs/${sdId}/encrypt`, params);
  }

  async decryptStorageDir(
    sdId: string,
    params: { targetPath: string; name: string }
  ): Promise<{ newSdId: string }> {
    return this.request('POST', `/cli/storage-dirs/${sdId}/decrypt`, params);
  }

  async unfreezeStorageDir(sdId: string): Promise<{ success: boolean }> {
    return this.request('POST', `/cli/storage-dirs/${sdId}/unfreeze`);
  }

  async getAutoLockMinutes(): Promise<number> {
    return (await this.request<{ minutes: number }>('GET', '/cli/settings/auto-lock')).minutes;
  }

  async setAutoLockMinutes(minutes: number): Promise<void> {
    await this.request('POST', '/cli/settings/auto-lock', { minutes });
  }

  async renameStorageDir(
    sdId: string,
    name: string
  ): Promise<{ id: string; name: string; path: string }> {
    return this.request<{ id: string; name: string; path: string }>(
      'PATCH',
      `/cli/storage-dirs/${sdId}`,
      { name }
    );
  }

  async deleteStorageDir(sdId: string, force: boolean): Promise<{ success: boolean }> {
    return this.request<{ success: boolean }>('DELETE', `/cli/storage-dirs/${sdId}`, { force });
  }

  // Project operations (Phase 6.6)
  async listProjects(): Promise<ProjectResponse[]> {
    return this.request<ProjectResponse[]>('GET', '/cli/projects');
  }

  async getProject(slugPrefix: string): Promise<ProjectShowResponse> {
    return this.request<ProjectShowResponse>('GET', `/cli/projects/${slugPrefix}`);
  }

  async createProject(params: {
    name: string;
    slugPrefix: string;
    sdId?: string;
    description?: string;
  }): Promise<unknown> {
    return this.request<unknown>('POST', '/cli/projects', params);
  }

  async changeProject(
    slugPrefix: string,
    body: Record<string, unknown>
  ): Promise<ProjectChangeResponse> {
    return this.request<ProjectChangeResponse>('PATCH', `/cli/projects/${slugPrefix}`, body);
  }

  async archiveProject(slugPrefix: string): Promise<ProjectResponse> {
    return this.request<ProjectResponse>('DELETE', `/cli/projects/${slugPrefix}`);
  }

  async restoreProject(slugPrefix: string): Promise<ProjectResponse> {
    return this.request<ProjectResponse>('POST', `/cli/projects/${slugPrefix}/restore`);
  }

  // Note operations (Phase 9.1)
  async listNotes(options?: {
    folderId?: string;
    limit?: number;
    offset?: number;
    fields?: string;
  }): Promise<{ notes: unknown[] }> {
    const params = new URLSearchParams();
    if (options?.folderId) params.set('folderId', options.folderId);
    if (options?.limit !== undefined) params.set('limit', String(options.limit));
    if (options?.offset !== undefined) params.set('offset', String(options.offset));
    if (options?.fields !== undefined) params.set('fields', options.fields);

    const query = params.toString();
    return this.request<{ notes: unknown[] }>('GET', query ? `/cli/notes?${query}` : '/cli/notes');
  }

  async getNote(
    noteId: string,
    format: 'text' | 'markdown' | 'json' | 'markdown-with-comments' = 'markdown',
    timestamp?: number | string
  ): Promise<unknown> {
    const params = new URLSearchParams({ format });
    if (timestamp !== undefined) params.set('timestamp', String(timestamp));
    return this.request<unknown>('GET', `/cli/notes/${noteId}?${params.toString()}`);
  }

  async createNote(params: {
    title?: string;
    folderId?: string | null;
    sdId?: string;
    content?: string;
    contentFormat?: 'text' | 'markdown' | 'json';
  }): Promise<unknown> {
    return this.request<unknown>('POST', '/cli/notes', params);
  }

  async updateNote(
    noteId: string,
    updates: {
      title?: string;
      folderId?: string | null;
      pinned?: boolean;
      content?: string;
      appendContent?: string;
      diffContent?: string;
      contentFormat?: 'text' | 'markdown' | 'json';
      replace?: boolean;
      confirmPlaintext?: boolean;
    }
  ): Promise<unknown> {
    return this.request<unknown>('PATCH', `/cli/notes/${noteId}`, updates);
  }

  async deleteNote(noteId: string): Promise<{ success: boolean }> {
    return this.request<{ success: boolean }>('DELETE', `/cli/notes/${noteId}`);
  }

  async getNoteHeadings(noteId: string): Promise<{
    headings: Array<{ id: string; text: string; level: number }>;
  }> {
    return this.request(`GET`, `/cli/notes/${noteId}/headings`);
  }

  async getNoteAttachments(noteId: string): Promise<{
    attachments: Array<{
      type: string;
      attachmentId: string;
      filename?: string;
      alt?: string;
      caption?: string;
      mimeType?: string;
      anchored: boolean;
      markdownRef: string;
    }>;
  }> {
    return this.request(`GET`, `/cli/notes/${noteId}/attachments`);
  }

  async downloadNoteAttachment(
    noteId: string,
    attachmentId: string
  ): Promise<{ data: Buffer; contentType: string }> {
    return this.requestBinary(`/cli/notes/${noteId}/attachments/${attachmentId}`);
  }

  async uploadNoteAttachment(
    noteId: string,
    filePath: string,
    mimeType: string
  ): Promise<AttachmentUploadResult> {
    const filename = path.basename(filePath) || 'file';
    let data: string;
    try {
      data = (await fsPromises.readFile(filePath)).toString('base64');
    } catch (err) {
      throw new Error(
        `Could not read file: ${filePath} — ${(err as NodeJS.ErrnoException).message}`,
        { cause: err }
      );
    }
    return this.request('POST', `/cli/notes/${noteId}/attachments`, { filename, mimeType, data });
  }

  async getTaskAttachments(taskId: string): Promise<{
    attachments: Array<{
      type: string;
      attachmentId: string;
      filename?: string;
      alt?: string;
      caption?: string;
      mimeType?: string;
      anchored: boolean;
      markdownRef: string;
    }>;
  }> {
    return this.request('GET', `/cli/tasks/${taskId}/attachments`);
  }

  async downloadTaskAttachment(
    taskId: string,
    attachmentId: string
  ): Promise<{ data: Buffer; contentType: string }> {
    return this.requestBinary(`/cli/tasks/${taskId}/attachments/${attachmentId}`);
  }

  async uploadTaskAttachment(
    taskId: string,
    filePath: string,
    mimeType: string
  ): Promise<AttachmentUploadResult> {
    const filename = path.basename(filePath) || 'file';
    let data: string;
    try {
      data = (await fsPromises.readFile(filePath)).toString('base64');
    } catch (err) {
      throw new Error(
        `Could not read file: ${filePath} — ${(err as NodeJS.ErrnoException).message}`,
        { cause: err }
      );
    }
    return this.request('POST', `/cli/tasks/${taskId}/attachments`, { filename, mimeType, data });
  }

  // Search operations (Phase 9.2.1)
  async search(
    query: string,
    options?: {
      type?: 'all' | 'notes' | 'tasks';
      folderId?: string;
      limit?: number;
      offset?: number;
    }
  ): Promise<
    Array<{
      id: string;
      type: 'note' | 'task';
      title: string;
      snippet: string;
      folderId: string | null;
      modified: number;
      sdId: string;
      slug?: { full: string; short: string; uniquePrefix: string; rest: string };
    }>
  > {
    const params = new URLSearchParams();
    params.set('q', query);
    if (options?.type) params.set('type', options.type);
    if (options?.folderId) params.set('folder', options.folderId);
    if (options?.limit !== undefined) params.set('limit', String(options.limit));
    if (options?.offset !== undefined && options.offset > 0)
      params.set('offset', String(options.offset));

    const queryString = params.toString();
    const response = await this.request<{
      results: Array<{
        id: string;
        type: 'note' | 'task';
        title: string;
        snippet: string;
        folderId: string | null;
        modified: number;
        sdId: string;
        slug?: { full: string; short: string; uniquePrefix: string; rest: string };
      }>;
    }>('GET', `/cli/search?${queryString}`);

    return response.results;
  }

  /**
   * Advanced search using a FilterConfig + SortConfig. Supports semantic search,
   * date filters, tag filters, task-specific filters, etc.
   */
  async searchAdvanced(
    filter: Record<string, unknown>,
    sort: Record<string, unknown>,
    options?: {
      limit?: number;
      offset?: number;
      projectSlugs?: string[];
      stateNames?: string[];
      taskTypeNames?: string[];
    }
  ): Promise<{ results: SearchAdvancedResult[] }> {
    return this.request<{ results: SearchAdvancedResult[] }>('POST', '/cli/search/advanced', {
      filter,
      sort,
      ...(options?.limit !== undefined && { limit: options.limit }),
      ...(options?.offset !== undefined && options.offset > 0 && { offset: options.offset }),
      ...(options?.projectSlugs && { projectSlugs: options.projectSlugs }),
      ...(options?.stateNames && { stateNames: options.stateNames }),
      ...(options?.taskTypeNames && { taskTypeNames: options.taskTypeNames }),
    });
  }

  /**
   * Find notes and tasks semantically similar to the given note.
   */
  async findSimilarNotes(noteId: string, limit?: number): Promise<{ results: SimilarResult[] }> {
    const query = limit !== undefined ? `?limit=${limit}` : '';
    return this.request('GET', `/cli/notes/${noteId}/similar${query}`);
  }

  /**
   * Find notes and tasks semantically similar to the given task (by noteId/taskId).
   * Slug resolution is done client-side before calling this method.
   */
  async findSimilarTasks(taskId: string, limit?: number): Promise<{ results: SimilarResult[] }> {
    const query = limit !== undefined ? `?limit=${limit}` : '';
    return this.request('GET', `/cli/tasks/${taskId}/similar${query}`);
  }

  // Open operations (Phase 9.2.3)
  async openNote(
    noteId: string,
    headingId?: string,
    noteOnly = false
  ): Promise<{ success: boolean }> {
    return this.request<{ success: boolean }>('POST', '/cli/open', {
      noteId,
      ...(headingId && { headingId }),
      ...(noteOnly && { noteOnly: true }),
    });
  }

  async openTask(taskId: string): Promise<{ success: boolean }> {
    return this.request<{ success: boolean }>('POST', '/cli/open', { taskId });
  }

  async openFolder(folderId: string): Promise<{ success: boolean }> {
    return this.request<{ success: boolean }>('POST', '/cli/open', { folderId });
  }

  // Folder operations
  async listFolders(): Promise<{
    folders: Array<{ sdId: string; sdName: string; folders: FolderResponse[] }>;
  }> {
    return this.request('GET', '/cli/folders');
  }

  async getFolder(id: string): Promise<{ folder: FolderShowResponse }> {
    return this.request('GET', `/cli/folders/${id}`);
  }

  async createFolder(params: {
    name: string;
    parentId?: string | null;
    sdId: string;
  }): Promise<{ folder: FolderResponse }> {
    return this.request('POST', '/cli/folders', params);
  }

  async renameFolder(id: string, name: string): Promise<{ folder: FolderMutationResponse }> {
    return this.request('PATCH', `/cli/folders/${id}`, { name });
  }

  async moveFolder(
    id: string,
    newParentId: string | null
  ): Promise<{ folder: FolderMutationResponse }> {
    return this.request('POST', `/cli/folders/${id}/move`, { newParentId });
  }

  async deleteFolder(id: string, options?: { recursive?: boolean }): Promise<{ success: boolean }> {
    const params = new URLSearchParams();
    if (options?.recursive) params.set('recursive', 'true');
    const query = params.toString();
    return this.request('DELETE', query ? `/cli/folders/${id}?${query}` : `/cli/folders/${id}`);
  }

  async reindexIndexes(): Promise<{ success: boolean; count: number }> {
    return this.request('POST', '/cli/tools/reindex-indexes');
  }

  // Temporal analytics (TIE Phase 1+2)
  async recentNotes(options?: {
    days?: number;
    limit?: number;
    cold?: boolean;
    coldDays?: number;
  }): Promise<{ notes: unknown[] }> {
    const params = new URLSearchParams();
    if (options?.days !== undefined) params.set('days', String(options.days));
    if (options?.limit !== undefined) params.set('limit', String(options.limit));
    if (options?.cold) params.set('cold', 'true');
    if (options?.coldDays !== undefined) params.set('cold_days', String(options.coldDays));
    const query = params.toString();
    return this.request<{ notes: unknown[] }>(
      'GET',
      query ? `/cli/notes/recent?${query}` : '/cli/notes/recent'
    );
  }

  async recentTasks(options?: {
    days?: number;
    limit?: number;
    cold?: boolean;
    coldDays?: number;
  }): Promise<{ tasks: unknown[] }> {
    const params = new URLSearchParams();
    if (options?.days !== undefined) params.set('days', String(options.days));
    if (options?.limit !== undefined) params.set('limit', String(options.limit));
    if (options?.cold) params.set('cold', 'true');
    if (options?.coldDays !== undefined) params.set('cold_days', String(options.coldDays));
    const query = params.toString();
    return this.request<{ tasks: unknown[] }>(
      'GET',
      query ? `/cli/tasks/recent?${query}` : '/cli/tasks/recent'
    );
  }

  async recent(options?: {
    days?: number;
    limit?: number;
    cold?: boolean;
    coldDays?: number;
  }): Promise<{ notes: unknown[]; tasks: unknown[] }> {
    const params = new URLSearchParams();
    if (options?.days !== undefined) params.set('days', String(options.days));
    if (options?.limit !== undefined) params.set('limit', String(options.limit));
    if (options?.cold) params.set('cold', 'true');
    if (options?.coldDays !== undefined) params.set('cold_days', String(options.coldDays));
    const query = params.toString();
    return this.request<{ notes: unknown[]; tasks: unknown[] }>(
      'GET',
      query ? `/cli/recent?${query}` : '/cli/recent'
    );
  }

  /**
   * Get recent events from the ring buffer (non-streaming REST endpoint).
   * Suitable for polling and MCP tool use.
   *
   * @param opts.since - only return events with seq > this value (default: 0 = all buffered)
   * @param opts.limit - max number of events to return (default: 100)
   * @param opts.types - comma-separated event type patterns (same format as SSE endpoint)
   */
  async getRecentEvents(
    opts: {
      since?: number;
      limit?: number;
      types?: string;
    } = {}
  ): Promise<{ events: Array<Record<string, unknown>> }> {
    const params = new URLSearchParams();
    if (opts.since !== undefined) params.set('since', String(opts.since));
    if (opts.limit !== undefined) params.set('limit', String(opts.limit));
    if (opts.types) params.set('types', opts.types);
    const query = params.toString();
    return this.request('GET', query ? `/cli/events/recent?${query}` : '/cli/events/recent');
  }

  /**
   * Subscribe to the SSE events stream.
   *
   * Opens a persistent HTTP connection to GET /cli/events and parses incoming
   * SSE frames. Calls `callback` for each complete event frame.
   *
   * The returned Promise resolves when the connection closes (either by the
   * server or because the AbortSignal was aborted).
   *
   * @param opts.types - comma-separated event type patterns (e.g. "task.*,note.created")
   * @param opts.detail - "minimal" (default) or "full" (includes DB snapshot)
   * @param opts.lastEventId - SSE cursor to resume from (Last-Event-ID header)
   * @param callback - called for each received { id?, data } SSE frame
   * @param signal - optional AbortSignal to tear down the connection
   */
  streamEvents(
    opts: {
      types?: string;
      detail?: string;
      lastEventId?: string;
    },
    callback: (event: { id?: string; data: string }) => void,
    signal?: AbortSignal
  ): Promise<void> {
    return new Promise((resolve, reject) => {
      const params = new URLSearchParams();
      if (opts.types) params.set('types', opts.types);
      if (opts.detail) params.set('detail', opts.detail);
      const query = params.toString();
      const path = query ? `/cli/events?${query}` : '/cli/events';

      const headers: Record<string, string> = {
        Accept: 'text/event-stream',
        ...(this.config ? { Authorization: `Bearer ${this.config.sharedSecret}` } : {}),
        ...(opts.lastEventId !== undefined ? { 'Last-Event-ID': opts.lastEventId } : {}),
      };

      const req = http.request(
        { socketPath: this.socketPath, path, method: 'GET', headers },
        (res) => {
          if (res.statusCode !== 200) {
            const chunks: Buffer[] = [];
            res.on('data', (c: Buffer) => chunks.push(c));
            res.on('end', () => {
              const body = Buffer.concat(chunks).toString();
              let msg = `Request failed: ${res.statusCode}`;
              try {
                const parsed = JSON.parse(body) as Record<string, unknown>;
                if (typeof parsed.error === 'string') msg = parsed.error;
              } catch {
                /* ignore parse errors */
              }
              reject(new Error(msg));
            });
            return;
          }

          let buf = '';
          let currentId: string | undefined;
          let currentData: string | undefined;

          res.on('data', (chunk: Buffer) => {
            buf += chunk.toString();
            const lines = buf.split('\n');
            buf = lines.pop() ?? '';

            for (const line of lines) {
              if (line.startsWith('id: ')) {
                currentId = line.slice(4);
              } else if (line.startsWith('data: ')) {
                currentData = line.slice(6);
              } else if (line === '') {
                // Empty line = end of event block
                if (currentData !== undefined) {
                  callback({ id: currentId, data: currentData });
                }
                currentId = undefined;
                currentData = undefined;
              }
            }
          });

          res.on('end', resolve);
          res.on('error', reject);
        }
      );

      req.on('error', (err) => reject(new Error(`Connection failed: ${err.message}`)));

      if (signal) {
        signal.addEventListener('abort', () => {
          req.destroy();
          resolve();
        });
      }

      req.end();
    });
  }

  // Note history operations
  async getNoteHistorySessions(noteId: string): Promise<HistorySession[]> {
    return this.request('GET', `/cli/notes/${noteId}/history/sessions`);
  }

  async getNoteHistoryDiff(
    noteId: string,
    from: number | string,
    to: number | string
  ): Promise<HistoryDiffResponse> {
    return this.request('GET', `/cli/notes/${noteId}/history/diff?from=${from}&to=${to}`);
  }

  async getNoteHistoryTags(noteId: string): Promise<HistoryTag[]> {
    return this.request('GET', `/cli/notes/${noteId}/history/tags`);
  }

  async addNoteHistoryTag(
    noteId: string,
    name: string,
    at?: number | string
  ): Promise<{ id: string; name: string }> {
    return this.request('POST', `/cli/notes/${noteId}/history/tags`, {
      name,
      ...(at !== undefined && { at }),
    });
  }

  async removeNoteHistoryTag(noteId: string, tagId: string): Promise<{ success: boolean }> {
    return this.request('DELETE', `/cli/notes/${noteId}/history/tags/${tagId}`);
  }

  async restoreNoteAtTimestamp(noteId: string, at: number): Promise<{ success: boolean }> {
    return this.request('POST', `/cli/notes/${noteId}/history/restore`, { at });
  }

  async duplicateNoteAtTimestamp(
    noteId: string,
    at: number,
    suffix: string
  ): Promise<{ id: string }> {
    return this.request('POST', `/cli/notes/${noteId}/history/duplicate`, { at, suffix });
  }

  // Task inbound links
  async getTaskInboundLinks(
    taskId: string,
    type: 'all' | 'notes' | 'tasks' = 'all'
  ): Promise<{
    backlinks: Array<{
      id: string;
      title: string;
      sdId: string;
      folderId: string | null;
      created: number;
      modified: number;
      deleted: boolean;
      pinned: boolean;
      contentPreview: string;
      contentText: string;
      task?: {
        projectSlugPrefix: string;
        stateName: string;
        stateColor: string;
      };
    }>;
  }> {
    const params = type !== 'all' ? `?type=${type}` : '';
    return this.request('GET', `/cli/tasks/${taskId}/inbound-links${params}`);
  }

  // Task history operations
  async getTaskHistorySessions(taskId: string): Promise<HistorySession[]> {
    return this.request('GET', `/cli/tasks/${taskId}/history/sessions`);
  }

  async getTaskHistoryTags(taskId: string): Promise<HistoryTag[]> {
    return this.request('GET', `/cli/tasks/${taskId}/history/tags`);
  }

  async addTaskHistoryTag(
    taskId: string,
    name: string,
    at?: number | string
  ): Promise<{ id: string; name: string }> {
    return this.request('POST', `/cli/tasks/${taskId}/history/tags`, {
      name,
      ...(at !== undefined && { at }),
    });
  }

  async removeTaskHistoryTag(taskId: string, tagId: string): Promise<{ success: boolean }> {
    return this.request('DELETE', `/cli/tasks/${taskId}/history/tags/${tagId}`);
  }

  async searchActivityLog(
    opts: {
      limit?: number;
      type?: string;
      typePattern?: string;
      itemType?: string;
      itemId?: string;
      since?: number;
      until?: number;
      source?: 'local' | 'sync';
    } = {}
  ): Promise<{ events: Array<Record<string, unknown>> }> {
    const params = new URLSearchParams();
    if (opts.limit !== undefined) params.set('limit', String(opts.limit));
    if (opts.type) params.set('type', opts.type);
    if (opts.typePattern) params.set('typePattern', opts.typePattern);
    if (opts.itemType) params.set('itemType', opts.itemType);
    if (opts.itemId) params.set('itemId', opts.itemId);
    if (opts.since !== undefined) params.set('since', String(opts.since));
    if (opts.until !== undefined) params.set('until', String(opts.until));
    if (opts.source) params.set('source', opts.source);
    const query = params.toString();
    return this.request(
      'GET',
      query ? `/cli/activity-log/search?${query}` : '/cli/activity-log/search'
    );
  }

  async getActivityLogStats(): Promise<{
    totalCount: number;
    byType: Record<string, number>;
    oldestTimestampMs: number | null;
    newestTimestampMs: number | null;
  }> {
    return this.request('GET', '/cli/activity-log/stats');
  }

  async purgeActivityLog(before: number): Promise<{ deleted: number }> {
    return this.request('POST', '/cli/activity-log/purge', { before });
  }

  async contextSnapshot(opts?: { hotDays?: number; coldDays?: number; limit?: number }): Promise<{
    generatedAt: string;
    window: { hotDays: number; coldDays: number };
    hot: unknown[];
    cold: unknown[];
    wings: unknown[];
  }> {
    const params = new URLSearchParams();
    if (opts?.hotDays !== undefined) params.set('hot_days', String(opts.hotDays));
    if (opts?.coldDays !== undefined) params.set('cold_days', String(opts.coldDays));
    if (opts?.limit !== undefined) params.set('limit', String(opts.limit));
    const query = params.toString();
    return this.request('GET', query ? `/cli/context/snapshot?${query}` : '/cli/context/snapshot');
  }

  // Smart folder methods

  async listSmartFolders(sdId?: string): Promise<{ smartFolders: SmartFolderResponse[] }> {
    const path = sdId
      ? `/cli/smart-folders?sdId=${encodeURIComponent(sdId)}`
      : '/cli/smart-folders';
    return this.request('GET', path);
  }

  async getSmartFolder(id: string): Promise<{ smartFolder: SmartFolderResponse }> {
    return this.request('GET', `/cli/smart-folders/${encodeURIComponent(id)}`);
  }

  async createSmartFolder(params: {
    sdId: string;
    name: string;
    icon?: string;
    filter?: Partial<FilterConfig>;
    sort?: Partial<SortConfig>;
  }): Promise<{ smartFolder: SmartFolderResponse }> {
    return this.request('POST', '/cli/smart-folders', params);
  }

  async updateSmartFolder(
    id: string,
    updates: {
      name?: string;
      icon?: string;
      filter?: Partial<FilterConfig>;
      sort?: Partial<SortConfig>;
    }
  ): Promise<{ success: boolean }> {
    return this.request('PATCH', `/cli/smart-folders/${encodeURIComponent(id)}`, updates);
  }

  async deleteSmartFolder(id: string): Promise<{ success: boolean }> {
    return this.request('DELETE', `/cli/smart-folders/${encodeURIComponent(id)}`);
  }

  async querySmartFolder(
    id: string,
    limit?: number
  ): Promise<{ results: SmartFolderQueryResult[] }> {
    const params = limit !== undefined ? `?limit=${limit}` : '';
    return this.request('GET', `/cli/smart-folders/${encodeURIComponent(id)}/query${params}`);
  }

  // Nearby sync (MPC) diagnostics
  async getSyncStatus(): Promise<{
    trustedPeers: Array<{
      instanceId: string;
      deviceName: string;
      approvedAt: number;
      sharedSdKeys: string[];
    }>;
    pendingUpdates: {
      total: number;
      byItem: Array<{
        itemId: string;
        itemType: string;
        count: number;
        latestReceivedAt: number;
        senderInstanceIds: string[];
      }>;
    };
  }> {
    return this.request('GET', '/cli/sync/status');
  }
}
