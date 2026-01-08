# Phase 5: CLI Infrastructure - Detailed Plan

**Status:** 🟥 To Do
**Parent:** [PLAN.md](./PLAN.md)
**Depends on:** [Phase 4](./PLAN-PHASE-4.md)

---

## Overview

This phase builds the infrastructure for the CLI:

- Instance registry (running Notecove instances)
- CLI package setup
- .notecove configuration system
- CLI init command and auth flow
- App auth approval UI
- CLI-app IPC communication

---

## 5.1: Instance Registry

### 5.1.1: Define Registry Location

File: `packages/shared/src/constants/paths.ts`

```typescript
import os from 'os';
import path from 'path';

export function getInstanceRegistryDir(): string {
  switch (process.platform) {
    case 'darwin':
      return path.join(os.homedir(), 'Library', 'Application Support', 'Notecove', 'instances');
    case 'win32':
      return path.join(process.env.APPDATA || os.homedir(), 'Notecove', 'instances');
    case 'linux':
      return path.join(os.homedir(), '.config', 'notecove', 'instances');
    default:
      return path.join(os.homedir(), '.notecove', 'instances');
  }
}

export function getInstanceFilePath(instanceId: string): string {
  return path.join(getInstanceRegistryDir(), `${instanceId}.json`);
}

// Socket paths - kept with instance registry for organization
export function getSocketDir(): string {
  switch (process.platform) {
    case 'darwin':
      return path.join(os.homedir(), 'Library', 'Application Support', 'Notecove', 'sockets');
    case 'win32':
      // Windows uses named pipes, not file paths
      return '';
    case 'linux':
      // XDG_RUNTIME_DIR is the proper location for runtime sockets on Linux
      // Falls back to config dir if unavailable
      return process.env.XDG_RUNTIME_DIR
        ? path.join(process.env.XDG_RUNTIME_DIR, 'notecove')
        : path.join(os.homedir(), '.config', 'notecove', 'sockets');
    default:
      return path.join(os.homedir(), '.notecove', 'sockets');
  }
}

export function getSocketPath(instanceId: string): string {
  if (process.platform === 'win32') {
    // Windows named pipe
    return `\\\\.\\pipe\\notecove-${instanceId}`;
  }
  return path.join(getSocketDir(), `${instanceId}.sock`);
}
```

- [ ] 🟥 Create path constants for each platform
- [ ] 🟥 macOS: `~/Library/Application Support/Notecove/instances/`
- [ ] 🟥 Windows: `%APPDATA%/Notecove/instances/`
- [ ] 🟥 Linux: `~/.config/notecove/instances/`
- [ ] 🟥 Create socket path functions
- [ ] 🟥 macOS: `~/Library/Application Support/Notecove/sockets/{instanceId}.sock`
- [ ] 🟥 Linux: `$XDG_RUNTIME_DIR/notecove/{instanceId}.sock` (fallback to config dir)
- [ ] 🟥 Windows: Named pipe `\\.\pipe\notecove-{instanceId}`
- [ ] 🟥 Update plan docs

### 5.1.2: Define Instance File Format

File: `packages/shared/src/types/instance-types.ts`

```typescript
export interface InstanceInfo {
  instanceId: string; // Unique ID for this running instance
  profileId: string; // Profile ID
  profileName: string; // Human-readable profile name
  pid: number; // Process ID for stale detection
  socketPath: string; // Unix socket or TCP address
  startedAt: number; // Timestamp when instance started
  version: string; // App version
}

export interface InstanceRegistration {
  filePath: string;
  info: InstanceInfo;
}
```

- [ ] 🟥 Define `InstanceInfo` interface
- [ ] 🟥 Include PID for stale detection
- [ ] 🟥 Include socket path for communication
- [ ] 🟥 Update plan docs

### 5.1.3: Create InstanceRegistry Class

File: `packages/desktop/src/main/instance-registry.ts`

```typescript
import fs from 'fs';
import path from 'path';
import { InstanceInfo, getInstanceRegistryDir, getInstanceFilePath } from '@notecove/shared';

export class InstanceRegistry {
  private instanceId: string;
  private filePath: string;

  constructor(
    private profileId: string,
    private profileName: string
  ) {
    this.instanceId = generateInstanceId();
    this.filePath = getInstanceFilePath(this.instanceId);
  }

  // Register this instance on startup
  async register(socketPath: string): Promise<void> {
    const dir = getInstanceRegistryDir();
    await fs.promises.mkdir(dir, { recursive: true });

    const info: InstanceInfo = {
      instanceId: this.instanceId,
      profileId: this.profileId,
      profileName: this.profileName,
      pid: process.pid,
      socketPath,
      startedAt: Date.now(),
      version: app.getVersion(),
    };

    await fs.promises.writeFile(this.filePath, JSON.stringify(info, null, 2), 'utf-8');
  }

  // Unregister on shutdown
  async unregister(): Promise<void> {
    try {
      await fs.promises.unlink(this.filePath);
    } catch (err) {
      // Ignore if already deleted
    }
  }

  // List all registered instances
  static async listInstances(): Promise<InstanceInfo[]> {
    const dir = getInstanceRegistryDir();

    try {
      const files = await fs.promises.readdir(dir);
      const instances: InstanceInfo[] = [];

      for (const file of files) {
        if (!file.endsWith('.json')) continue;

        try {
          const content = await fs.promises.readFile(path.join(dir, file), 'utf-8');
          const info = JSON.parse(content) as InstanceInfo;
          instances.push(info);
        } catch {
          // Skip invalid files
        }
      }

      return instances;
    } catch {
      return [];
    }
  }

  // Check if instance is still alive
  static isInstanceAlive(info: InstanceInfo): boolean {
    try {
      process.kill(info.pid, 0); // Check if process exists
      return true;
    } catch {
      return false;
    }
  }

  // Clean up stale instances
  static async cleanupStale(): Promise<void> {
    const instances = await this.listInstances();

    for (const info of instances) {
      if (!this.isInstanceAlive(info)) {
        try {
          await fs.promises.unlink(getInstanceFilePath(info.instanceId));
        } catch {
          // Ignore
        }
      }
    }
  }
}
```

- [ ] 🟥 Create `InstanceRegistry` class
- [ ] 🟥 Implement `register()` method
- [ ] 🟥 Implement `unregister()` method
- [ ] 🟥 Implement `listInstances()` static method
- [ ] 🟥 Implement `isInstanceAlive()` check
- [ ] 🟥 Implement `cleanupStale()` method
- [ ] 🟥 Update plan docs

### 5.1.4: Integrate with App Lifecycle

File: Update `packages/desktop/src/main/index.ts`

```typescript
// On app ready
app.whenReady().then(async () => {
  // ... existing setup

  const registry = new InstanceRegistry(profile.id, profile.name);

  // Clean up stale instances from previous crashes
  await InstanceRegistry.cleanupStale();

  // Start IPC server and get socket path
  const socketPath = await startIPCServer();

  // Register this instance
  await registry.register(socketPath);

  // On quit
  app.on('before-quit', async () => {
    await registry.unregister();
  });
});
```

- [ ] 🟥 Register instance on app start
- [ ] 🟥 Unregister on app quit
- [ ] 🟥 Clean up stale instances on start
- [ ] 🟥 Handle crash scenario (stale detection)
- [ ] 🟥 Update plan docs

### 5.1.5: Write Tests

- [ ] 🟥 Test instance registration creates file
- [ ] 🟥 Test instance unregistration removes file
- [ ] 🟥 Test listing instances
- [ ] 🟥 Test stale instance detection
- [ ] 🟥 Test stale cleanup
- [ ] 🟥 Update plan docs

---

## 5.2: CLI Package Setup

### 5.2.1: Create Package Structure

```bash
packages/cli/
├── package.json
├── tsconfig.json
├── src/
│   ├── index.ts           # Entry point
│   ├── commands/          # Command implementations
│   │   ├── init.ts
│   │   ├── profiles.ts
│   │   ├── task/
│   │   │   ├── create.ts
│   │   │   ├── show.ts
│   │   │   └── ...
│   │   └── project/
│   │       ├── list.ts
│   │       └── show.ts
│   ├── config/
│   │   ├── notecove-file.ts
│   │   └── types.ts
│   ├── client/
│   │   └── api-client.ts
│   └── utils/
│       └── output.ts
└── bin/
    └── notecove
```

- [ ] 🟥 Create `packages/cli/` directory
- [ ] 🟥 Create `package.json`
- [ ] 🟥 Create `tsconfig.json` extending root config
- [ ] 🟥 Set up directory structure
- [ ] 🟥 Update plan docs

### 5.2.2: Configure Package.json

File: `packages/cli/package.json`

```json
{
  "name": "@notecove/cli",
  "version": "0.2.2",
  "description": "Notecove CLI for task management",
  "bin": {
    "notecove": "./bin/notecove"
  },
  "main": "./dist/index.js",
  "types": "./dist/index.d.ts",
  "scripts": {
    "build": "tsc",
    "dev": "tsc --watch",
    "test": "jest"
  },
  "dependencies": {
    "@notecove/shared": "workspace:*",
    "commander": "^12.0.0",
    "chalk": "^5.3.0"
  },
  "devDependencies": {
    "@types/node": "^20.0.0",
    "typescript": "^5.0.0"
  }
}
```

- [ ] 🟥 Add dependencies: commander, chalk
- [ ] 🟥 Configure bin entry
- [ ] 🟥 Link to @notecove/shared
- [ ] 🟥 Update plan docs

### 5.2.3: Create CLI Entry Point

File: `packages/cli/bin/notecove`

```bash
#!/usr/bin/env node
require('../dist/index.js');
```

File: `packages/cli/src/index.ts`

```typescript
import { Command } from 'commander';
import { version } from '../package.json';
import { initCommand } from './commands/init';
import { profilesCommand } from './commands/profiles';
import { taskCommand } from './commands/task';
import { projectCommand } from './commands/project';

const program = new Command();

program.name('notecove').description('Notecove CLI for task and note management').version(version);

program.addCommand(initCommand);
program.addCommand(profilesCommand);
program.addCommand(taskCommand);
program.addCommand(projectCommand);

program.parse();
```

- [ ] 🟥 Create bin entry script
- [ ] 🟥 Create main CLI program with commander
- [ ] 🟥 Add version and description
- [ ] 🟥 Wire up subcommands
- [ ] 🟥 Update plan docs

### 5.2.4: Add to Monorepo

Update root `pnpm-workspace.yaml`:

```yaml
packages:
  - 'packages/*'
```

Update root `package.json` scripts:

```json
{
  "scripts": {
    "cli:build": "pnpm --filter @notecove/cli build",
    "cli:dev": "pnpm --filter @notecove/cli dev"
  }
}
```

- [ ] 🟥 Add cli to workspace
- [ ] 🟥 Add build scripts to root
- [ ] 🟥 Test building the CLI
- [ ] 🟥 Update plan docs

---

## 5.3: .notecove Configuration

### 5.3.1: Define Configuration Format

File: `packages/cli/src/config/types.ts`

```typescript
export interface NotecoveConfig {
  profileId: string;
  projectSlugPrefix: string;
  sharedSecret: string;
  // Optional overrides
  instanceId?: string;
}
```

File: `packages/cli/src/config/notecove-file.ts`

```typescript
import fs from 'fs';
import path from 'path';
import os from 'os';
import { NotecoveConfig } from './types';

const CONFIG_FILENAME = '.notecove';

export function findNotecoveConfig(): { path: string; config: NotecoveConfig } | null {
  let dir = process.cwd();
  const homeDir = os.homedir();
  const root = path.parse(dir).root;

  while (dir !== root && dir !== homeDir) {
    const configPath = path.join(dir, CONFIG_FILENAME);

    if (fs.existsSync(configPath)) {
      try {
        const content = fs.readFileSync(configPath, 'utf-8');
        const config = JSON.parse(content) as NotecoveConfig;
        return { path: configPath, config };
      } catch (err) {
        throw new Error(`Invalid ${CONFIG_FILENAME} at ${configPath}: ${err.message}`);
      }
    }

    dir = path.dirname(dir);
  }

  // Also check home directory
  const homeConfigPath = path.join(homeDir, CONFIG_FILENAME);
  if (fs.existsSync(homeConfigPath)) {
    try {
      const content = fs.readFileSync(homeConfigPath, 'utf-8');
      return { path: homeConfigPath, config: JSON.parse(content) };
    } catch (err) {
      throw new Error(`Invalid ${CONFIG_FILENAME} at ${homeConfigPath}: ${err.message}`);
    }
  }

  return null;
}

export function writeNotecoveConfig(dir: string, config: NotecoveConfig): string {
  const configPath = path.join(dir, CONFIG_FILENAME);
  fs.writeFileSync(configPath, JSON.stringify(config, null, 2), 'utf-8');
  return configPath;
}

export function getConfigOrFail(): { path: string; config: NotecoveConfig } {
  const result = findNotecoveConfig();

  if (!result) {
    console.error(`
No .notecove file found in current directory or parent directories.

To set up the CLI:
  1. Make sure Notecove is running
  2. Run: notecove init --profile <profile-id> --project <project-slug>

To see available profiles:
  notecove profiles
`);
    process.exit(1);
  }

  return result;
}
```

- [ ] 🟥 Create config types
- [ ] 🟥 Implement `findNotecoveConfig()` with parent search
- [ ] 🟥 Implement `writeNotecoveConfig()`
- [ ] 🟥 Implement `getConfigOrFail()` with helpful error
- [ ] 🟥 Update plan docs

### 5.3.2: Write Tests

- [ ] 🟥 Test finding config in current dir
- [ ] 🟥 Test finding config in parent dir
- [ ] 🟥 Test searching up to home dir
- [ ] 🟥 Test error message when not found
- [ ] 🟥 Update plan docs

---

## 5.4: CLI Init Command

### 5.4.1: Create Profiles Command

File: `packages/cli/src/commands/profiles.ts`

```typescript
import { Command } from 'commander';
import { InstanceRegistry } from '@notecove/shared';
import chalk from 'chalk';

export const profilesCommand = new Command('profiles')
  .description('List available Notecove profiles')
  .action(async () => {
    const instances = await InstanceRegistry.listInstances();

    // Filter to alive instances
    const alive = instances.filter((i) => InstanceRegistry.isInstanceAlive(i));

    if (alive.length === 0) {
      console.log(chalk.yellow('No Notecove instances are currently running.'));
      console.log('Start Notecove to use the CLI.');
      return;
    }

    console.log(chalk.bold('Available profiles:\n'));

    for (const instance of alive) {
      console.log(`  ${chalk.green(instance.profileId)}`);
      console.log(`    Name: ${instance.profileName}`);
      console.log(`    Version: ${instance.version}`);
      console.log('');
    }
  });
```

- [ ] 🟥 Create `profiles.ts` command
- [ ] 🟥 List running instances with profile info
- [ ] 🟥 Filter out stale instances
- [ ] 🟥 Helpful message when none running
- [ ] 🟥 Update plan docs

### 5.4.2: Create Init Command

File: `packages/cli/src/commands/init.ts`

```typescript
import { Command } from 'commander';
import { findNotecoveConfig, writeNotecoveConfig } from '../config/notecove-file';
import { InstanceRegistry, InstanceInfo } from '@notecove/shared';
import { APIClient } from '../client/api-client';
import chalk from 'chalk';

export const initCommand = new Command('init')
  .description('Initialize CLI access for this directory')
  .requiredOption('--profile <id>', 'Profile ID to connect to')
  .requiredOption('--project <slug>', 'Project slug prefix')
  .action(async (options) => {
    const { profile: profileId, project: projectSlug } = options;

    // Check if already configured
    const existing = findNotecoveConfig();
    if (existing) {
      console.log(chalk.yellow(`Already configured at ${existing.path}`));
      console.log('Delete the file to reconfigure.');
      return;
    }

    // Find running instance for this profile
    const instances = await InstanceRegistry.listInstances();
    const instance = instances.find(
      (i) => i.profileId === profileId && InstanceRegistry.isInstanceAlive(i)
    );

    if (!instance) {
      console.error(chalk.red(`No running Notecove instance found for profile "${profileId}"`));
      console.log('\nTo see available profiles: notecove profiles');
      process.exit(1);
    }

    console.log(`Requesting access to project "${projectSlug}"...`);
    console.log(chalk.dim('Please approve in the Notecove app.'));

    // Send auth request to app
    const client = new APIClient(instance.socketPath);
    const result = await client.requestCLIAccess({
      projectSlugPrefix: projectSlug,
      cwd: process.cwd(),
    });

    if (!result.approved) {
      console.error(chalk.red('Access denied.'));
      process.exit(1);
    }

    // Write config
    const configPath = writeNotecoveConfig(process.cwd(), {
      profileId,
      projectSlugPrefix: projectSlug,
      sharedSecret: result.sharedSecret,
    });

    console.log(chalk.green(`\n✓ CLI access configured!`));
    console.log(`  Config written to: ${configPath}`);
    console.log(`\nYou can now use commands like:`);
    console.log(`  notecove task list`);
    console.log(`  notecove task create "My task"`);
  });
```

- [ ] 🟥 Create `init.ts` command
- [ ] 🟥 Require profile and project options
- [ ] 🟥 Find running instance for profile
- [ ] 🟥 Send auth request to app
- [ ] 🟥 Wait for approval
- [ ] 🟥 Write config on success
- [ ] 🟥 Update plan docs

### 5.4.3: Write Tests

- [ ] 🟥 Test init finds running instance
- [ ] 🟥 Test init fails when no instance
- [ ] 🟥 Test init writes config on approval
- [ ] 🟥 Test init fails on denial
- [ ] 🟥 Update plan docs

---

## 5.5: App Auth Approval UI

### 5.5.1: Create CLI Auth Request Handler

File: `packages/desktop/src/main/cli-auth/cli-auth-handler.ts`

```typescript
import { BrowserWindow, dialog } from 'electron';
import crypto from 'crypto';

interface CLIAuthRequest {
  projectSlugPrefix: string;
  cwd: string;
  resolve: (result: { approved: boolean; sharedSecret?: string }) => void;
}

const pendingRequests = new Map<string, CLIAuthRequest>();

export async function handleCLIAuthRequest(
  projectSlugPrefix: string,
  cwd: string
): Promise<{ approved: boolean; sharedSecret?: string }> {
  return new Promise((resolve) => {
    const requestId = crypto.randomUUID();
    pendingRequests.set(requestId, { projectSlugPrefix, cwd, resolve });

    // Show dialog in renderer
    const mainWindow = BrowserWindow.getAllWindows()[0];
    mainWindow.webContents.send('cli-auth-request', {
      requestId,
      projectSlugPrefix,
      cwd,
    });
  });
}

export function approveCLIAuthRequest(requestId: string): void {
  const request = pendingRequests.get(requestId);
  if (!request) return;

  // Generate shared secret
  const sharedSecret = crypto.randomBytes(32).toString('hex');

  // Store authorization
  storeCLIAuthorization({
    projectSlugPrefix: request.projectSlugPrefix,
    cwd: request.cwd,
    sharedSecret,
    createdAt: Date.now(),
  });

  request.resolve({ approved: true, sharedSecret });
  pendingRequests.delete(requestId);
}

export function denyCLIAuthRequest(requestId: string): void {
  const request = pendingRequests.get(requestId);
  if (!request) return;

  request.resolve({ approved: false });
  pendingRequests.delete(requestId);
}
```

- [ ] 🟥 Create `cli-auth-handler.ts`
- [ ] 🟥 Implement pending request tracking
- [ ] 🟥 Implement approval with secret generation
- [ ] 🟥 Implement denial
- [ ] 🟥 Store authorizations persistently
- [ ] 🟥 Update plan docs

### 5.5.2: Create Auth Dialog Component

File: `packages/desktop/src/renderer/src/components/CLIAuthDialog/CLIAuthDialog.tsx`

```typescript
import { Dialog, DialogTitle, DialogContent, DialogActions, Button, Typography, Box } from '@mui/material';

interface CLIAuthDialogProps {
  request: {
    requestId: string;
    projectSlugPrefix: string;
    cwd: string;
  };
  onApprove: () => void;
  onDeny: () => void;
}

export function CLIAuthDialog({ request, onApprove, onDeny }: CLIAuthDialogProps) {
  const fullCommand = `notecove init --profile ${profileId} --project ${request.projectSlugPrefix}`;

  return (
    <Dialog open onClose={onDeny}>
      <DialogTitle>CLI Access Request</DialogTitle>
      <DialogContent>
        <Typography>
          A CLI at the following location wants access to project{' '}
          <strong>{request.projectSlugPrefix}</strong>:
        </Typography>

        <Box sx={{ my: 2, p: 2, bgcolor: 'grey.100', borderRadius: 1 }}>
          <code>{request.cwd}</code>
        </Box>

        <Typography variant="body2" color="text.secondary">
          Full command for reference:
        </Typography>
        <Box sx={{ p: 1, bgcolor: 'grey.50', borderRadius: 1, fontFamily: 'monospace' }}>
          {fullCommand}
        </Box>
      </DialogContent>
      <DialogActions>
        <Button onClick={onDeny}>Deny</Button>
        <Button onClick={onApprove} variant="contained" color="primary">
          Allow
        </Button>
      </DialogActions>
    </Dialog>
  );
}
```

- [ ] 🟥 Create `CLIAuthDialog.tsx` component
- [ ] 🟥 Show project and working directory
- [ ] 🟥 Show full command for reference
- [ ] 🟥 Allow/Deny buttons
- [ ] 🟥 Update plan docs

### 5.5.3: Wire Up IPC

```typescript
// In renderer
useEffect(() => {
  const handler = (event, request) => {
    setAuthRequest(request);
  };

  window.electron.ipcRenderer.on('cli-auth-request', handler);
  return () => window.electron.ipcRenderer.off('cli-auth-request', handler);
}, []);

const handleApprove = () => {
  window.electron.ipcRenderer.send('cli-auth-approve', authRequest.requestId);
  setAuthRequest(null);
};

const handleDeny = () => {
  window.electron.ipcRenderer.send('cli-auth-deny', authRequest.requestId);
  setAuthRequest(null);
};
```

- [ ] 🟥 Add IPC handlers in main process
- [ ] 🟥 Listen for requests in renderer
- [ ] 🟥 Send approve/deny back to main
- [ ] 🟥 Update plan docs

### 5.5.4: Store CLI Authorizations

File: `packages/desktop/src/main/cli-auth/cli-auth-store.ts`

```typescript
interface CLIAuthorization {
  projectSlugPrefix: string;
  cwd: string;
  sharedSecret: string;
  createdAt: number;
  allowedFolders?: string[]; // For Phase 9
}

export function storeCLIAuthorization(auth: CLIAuthorization): void {
  // Store in app settings/database
}

export function getCLIAuthorization(sharedSecret: string): CLIAuthorization | null {
  // Look up by secret
}

export function revokeCLIAuthorization(cwd: string): void {
  // Remove authorization
}

export function listCLIAuthorizations(): CLIAuthorization[] {
  // List all authorizations
}
```

- [ ] 🟥 Create auth store with persistence
- [ ] 🟥 Implement CRUD for authorizations
- [ ] 🟥 Store allowed folders (for Phase 9)
- [ ] 🟥 Update plan docs

### 5.5.5: Write Tests

- [ ] 🟥 Test auth request shows dialog
- [ ] 🟥 Test approval generates secret
- [ ] 🟥 Test denial returns rejected
- [ ] 🟥 Test authorization storage
- [ ] 🟥 Update plan docs

---

## 5.6: CLI-App Communication

### 5.6.1: Create API Endpoint for CLI

Update web server or create new IPC endpoint:

File: `packages/desktop/src/main/cli-server/cli-server.ts`

```typescript
import Fastify from 'fastify';
import { getCLIAuthorization } from '../cli-auth/cli-auth-store';

export async function createCLIServer(socketPath: string) {
  const fastify = Fastify();

  // Auth middleware
  fastify.addHook('preHandler', async (request, reply) => {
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

    request.cliAuth = auth;
  });

  // CLI auth request (no auth required)
  fastify.post('/cli/auth', async (request) => {
    const { projectSlugPrefix, cwd } = request.body;
    return handleCLIAuthRequest(projectSlugPrefix, cwd);
  });

  // Task operations
  fastify.get('/cli/tasks', async (request) => {
    // List tasks for authorized project
  });

  fastify.post('/cli/tasks', async (request) => {
    // Create task
  });

  // ... more endpoints

  await fastify.listen({ path: socketPath });
  return fastify;
}
```

- [ ] 🟥 Create CLI-specific server or extend existing
- [ ] 🟥 Implement auth middleware with shared secret
- [ ] 🟥 Define JSON API endpoints for task operations
- [ ] 🟥 Validate project access on each request
- [ ] 🟥 Update plan docs

### 5.6.2: Create API Client for CLI

File: `packages/cli/src/client/api-client.ts`

```typescript
import http from 'http';
import { NotecoveConfig } from '../config/types';

export class APIClient {
  constructor(
    private socketPath: string,
    private config?: NotecoveConfig
  ) {}

  private async request<T>(method: string, path: string, body?: unknown): Promise<T> {
    return new Promise((resolve, reject) => {
      const options = {
        socketPath: this.socketPath,
        path,
        method,
        headers: {
          'Content-Type': 'application/json',
          ...(this.config && {
            Authorization: `Bearer ${this.config.sharedSecret}`,
          }),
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
          resolve(JSON.parse(data));
        });
      });

      req.on('error', reject);

      if (body) {
        req.write(JSON.stringify(body));
      }
      req.end();
    });
  }

  async requestCLIAccess(params: { projectSlugPrefix: string; cwd: string }) {
    return this.request<{ approved: boolean; sharedSecret?: string }>('POST', '/cli/auth', params);
  }

  async listTasks(filter?: TaskFilter) {
    return this.request<Task[]>('GET', '/cli/tasks?' + new URLSearchParams(filter));
  }

  async createTask(input: CreateTaskInput) {
    return this.request<Task>('POST', '/cli/tasks', input);
  }

  // ... more methods
}
```

- [ ] 🟥 Create `APIClient` class
- [ ] 🟥 Implement request method with Unix socket
- [ ] 🟥 Add auth header with shared secret
- [ ] 🟥 Implement methods for each endpoint
- [ ] 🟥 Update plan docs

### 5.6.3: Write Integration Tests

- [ ] 🟥 Test CLI can connect to running app
- [ ] 🟥 Test auth middleware rejects invalid secret
- [ ] 🟥 Test task list returns data
- [ ] 🟥 Test task create works
- [ ] 🟥 Update plan docs

---

## File Summary

New files:

- `packages/shared/src/constants/paths.ts`
- `packages/shared/src/types/instance-types.ts`
- `packages/desktop/src/main/instance-registry.ts`
- `packages/cli/` entire package
- `packages/desktop/src/main/cli-auth/cli-auth-handler.ts`
- `packages/desktop/src/main/cli-auth/cli-auth-store.ts`
- `packages/desktop/src/main/cli-server/cli-server.ts`
- `packages/desktop/src/renderer/src/components/CLIAuthDialog/`

Files to modify:

- `packages/desktop/src/main/index.ts` - integrate registry
- `pnpm-workspace.yaml` - add cli package
- `package.json` - add scripts

---

## Completion Checklist

- [ ] Instance registry works on all platforms
- [ ] CLI package builds and runs
- [ ] Init flow completes successfully
- [ ] Auth approval works
- [ ] API communication works
- [ ] All tests pass
- [ ] PLAN.md updated with progress
