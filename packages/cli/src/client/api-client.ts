import http from 'http';
import type { NotecoveConfig } from '../config/types.js';
import type { TaskResponse, CommentThreadResponse } from '../types.js';

export class APIClient {
  constructor(
    private socketPath: string,
    private config?: NotecoveConfig
  ) {}

  private async request<T>(method: string, path: string, body?: unknown): Promise<T> {
    return new Promise((resolve, reject) => {
      const bodyString = body ? JSON.stringify(body) : undefined;

      const options: http.RequestOptions = {
        socketPath: this.socketPath,
        path,
        method,
        headers: {
          'Content-Type': 'application/json',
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
          if (res.statusCode !== 200) {
            reject(new Error(`Request failed: ${res.statusCode} ${data}`));
            return;
          }
          try {
            resolve(JSON.parse(data) as T);
          } catch {
            reject(new Error(`Invalid JSON response: ${data}`));
          }
        });
      });

      req.on('error', (err) => {
        reject(new Error(`Connection failed: ${err.message}`));
      });

      if (bodyString) {
        req.write(bodyString);
      }
      req.end();
    });
  }

  async requestCLIAccess(params: {
    projectSlugPrefix: string;
    cwd: string;
  }): Promise<{ approved: boolean; sharedSecret?: string }> {
    return this.request<{ approved: boolean; sharedSecret?: string }>(
      'POST',
      '/cli/auth',
      params
    );
  }

  async healthCheck(): Promise<{ status: string }> {
    return this.request<{ status: string }>('GET', '/cli/health');
  }

  // Task operations (Phase 6)
  async createTask(input: {
    title: string;
    projectSlugPrefix: string;
    typeId?: string;
    priority?: number;
    parentTaskId?: string;
    folderId?: string;
    description?: string;
  }): Promise<TaskResponse> {
    return this.request<TaskResponse>('POST', '/cli/tasks', input);
  }

  async getTask(taskId: string): Promise<TaskResponse> {
    return this.request<TaskResponse>('GET', `/cli/tasks/${taskId}`);
  }

  async updateTask(
    taskId: string,
    updates: {
      title?: string;
      stateId?: string;
      priority?: number;
      typeId?: string | null;
      color?: string | null;
    }
  ): Promise<TaskResponse> {
    return this.request<TaskResponse>('PATCH', `/cli/tasks/${taskId}`, updates);
  }

  async listTasks(filter?: {
    projectSlugPrefix?: string;
    state?: string;
    priority?: number;
    limit?: number;
  }): Promise<TaskResponse[]> {
    const params = new URLSearchParams();
    if (filter?.projectSlugPrefix) params.set('projectSlugPrefix', filter.projectSlugPrefix);
    if (filter?.state) params.set('state', filter.state);
    if (filter?.priority !== undefined) params.set('priority', String(filter.priority));
    if (filter?.limit !== undefined) params.set('limit', String(filter.limit));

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

  async getTaskComments(taskId: string): Promise<CommentThreadResponse[]> {
    return this.request<CommentThreadResponse[]>('GET', `/cli/tasks/${taskId}/comments`);
  }
}
