import http from 'http';
import type { NotecoveConfig } from '../config/types.js';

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
            resolve(JSON.parse(data));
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
  // TODO: Implement task CRUD methods
}
