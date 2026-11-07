/**
 * E2E: `notecove link` over a real SSH remote (docker container).
 */

import { test, expect } from './fixtures';
import { join, resolve } from 'path';
import { mkdtempSync, realpathSync, rmSync, writeFileSync, readFileSync } from 'fs';
import { tmpdir } from 'os';
import { execSync, spawn } from 'child_process';
import { waitForEditorReady } from './utils/e2e-wait-helpers';
import {
  getFirstSdId,
  createNote,
  createTask,
  createFolder,
  createProject,
  deleteNote,
  getTask,
} from './cross-machine-sync-helpers';

const cliPath = resolve(__dirname, '..', '..', 'cli', 'dist', 'index.js');

function containerCli(): string | null {
  for (const c of ['docker', 'podman']) {
    try {
      execSync(`${c} info`, { stdio: 'ignore' });
      return c;
    } catch {
      // try next
    }
  }
  return null;
}

const CONTAINER_CLI = containerCli();

test.describe('cli link over real SSH remote', () => {
  test('replicates notes, tasks, folders, projects and deletes over ssh', async ({
    launchInstance,
  }) => {
    test.skip(!CONTAINER_CLI, 'neither docker nor podman available');
    test.setTimeout(590000);

    // Defense in depth: if a previous run of this test crashed or was killed before its
    // `finally` cleanup ran, it can leak a long-running container that sits on the podman
    // VM consuming CPU/memory indefinitely and starving subsequent runs. Sweep those up
    // before starting a new one.
    try {
      const stale = execSync(`${CONTAINER_CLI!} ps -aq --filter "ancestor=notecove-ssh-e2e"`, {
        encoding: 'utf-8',
      })
        .trim()
        .split('\n')
        .filter(Boolean);
      if (stale.length > 0) {
        execSync(`${CONTAINER_CLI!} rm -f ${stale.join(' ')}`, { stdio: 'ignore' });
      }
    } catch {
      // Best-effort; a failure here shouldn't block the test.
    }

    // Ephemeral SSH key pair. Resolved to its real (symlink-free) path: podman's VM only
    // virtiofs-mounts /Users, /private and /var/folders from the host, not /tmp itself. When
    // TMPDIR is unset, os.tmpdir() falls back to the literal /tmp, which is just a symlink to
    // /private/tmp on macOS — podman maps `-v` paths by literal prefix, not through symlinks,
    // so an unresolved /tmp/... path is invisible to the VM no matter how long you wait for it
    // (this was previously misdiagnosed as a transient virtiofs sync race).
    const keyDir = realpathSync(mkdtempSync(join(tmpdir(), 'nc-ssh-key-')));
    const privateKeyPath = join(keyDir, 'id_ed25519');
    execSync(`ssh-keygen -t ed25519 -f "${privateKeyPath}" -N "" -q`);
    const pubKey = readFileSync(`${privateKeyPath}.pub`, 'utf-8');
    writeFileSync(join(keyDir, 'authorized_keys'), pubKey);

    const repoRoot = resolve(__dirname, '..', '..', '..');
    execSync(
      `${CONTAINER_CLI!} build -t notecove-ssh-e2e -f "${repoRoot}/docker/notecove-ssh/Dockerfile" "${repoRoot}"`,
      { stdio: 'inherit' }
    );

    // keyDir is now resolved to a real, virtiofs-mounted path (see comment above), so this
    // should succeed on the first try. Kept as a short retry with backoff purely as
    // defense-in-depth against a genuinely transient podman hiccup, not as the fix for the
    // "statfs ...: no such file or directory" error — that was the symlink/path issue above.
    let containerId = '';
    for (let attempt = 1; ; attempt++) {
      try {
        containerId = execSync(
          `${CONTAINER_CLI!} run -d -p 22 -v "${keyDir}:/keys" notecove-ssh-e2e`,
          { encoding: 'utf-8' }
        ).trim();
        break;
      } catch (err) {
        if (attempt >= 3) throw err;
        await new Promise((r) => setTimeout(r, 2000 * attempt));
      }
    }
    let sshPort = 0;
    const portLine = execSync(`${CONTAINER_CLI!} port ${containerId} 22`, {
      encoding: 'utf-8',
    }).trim();
    sshPort = parseInt(portLine.split(':')[1] ?? '0', 10);

    const sshBase = `ssh -p ${sshPort} -i ${privateKeyPath} -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null testuser@127.0.0.1`;
    const waitForSsh = async () => {
      const start = Date.now();
      while (Date.now() - start < 60000) {
        try {
          execSync(`${sshBase} true`, { stdio: 'ignore' });
          return;
        } catch {
          await new Promise((r) => setTimeout(r, 1000));
        }
      }
      throw new Error('ssh not ready');
    };
    await waitForSsh();

    const remoteRoot = '/data/remote-sd';
    execSync(`${sshBase} "mkdir -p ${remoteRoot}"`, { stdio: 'ignore' });

    const storageDir1 = mkdtempSync(join(tmpdir(), 'nc-ssh-inst1-'));
    const storageDir2 = mkdtempSync(join(tmpdir(), 'nc-ssh-inst2-'));

    // Each instance must be forced onto the SAME sdId: by default `launchInstance` has
    // every instance create its own fresh, independently-random SD, which `notecove
    // link --sd-id` would then replicate as two disjoint subtrees under one remote root
    // (each link process only ever touches its own sdId's files) — the two instances
    // would never actually converge no matter how long the test waited.
    const sharedSdId = 'test-sd-ssh-e2e-shared';

    const inst1 = await launchInstance({
      name: 'ssh-e2e-01',
      storageDir: storageDir1,
      timeout: 120000,
      env: { TEST_SD_ID: sharedSdId },
    });
    const inst2 = await launchInstance({
      name: 'ssh-e2e-02',
      storageDir: storageDir2,
      timeout: 120000,
      env: { TEST_SD_ID: sharedSdId },
    });

    await waitForEditorReady(inst1.window, { timeout: 30000 });
    await waitForEditorReady(inst2.window, { timeout: 30000 });

    const sdId1 = await getFirstSdId(inst1.window);
    const sdId2 = await getFirstSdId(inst2.window);
    expect(sdId1).toBe(sharedSdId);
    expect(sdId2).toBe(sharedSdId);

    const sshOpts = `-p ${sshPort} -i ${privateKeyPath} -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null`;
    const linkProc1 = spawn(
      'node',
      [
        cliPath,
        'link',
        '--root',
        storageDir1,
        '--sd-id',
        sdId1,
        '--ssh',
        'testuser@127.0.0.1',
        '--remote-root',
        remoteRoot,
        '--ssh-opts',
        sshOpts,
      ],
      { stdio: 'inherit', env: { ...process.env, NODE_ENV: 'test' } }
    );
    const linkProc2 = spawn(
      'node',
      [
        cliPath,
        'link',
        '--root',
        storageDir2,
        '--sd-id',
        sdId2,
        '--ssh',
        'testuser@127.0.0.1',
        '--remote-root',
        remoteRoot,
        '--ssh-opts',
        sshOpts,
      ],
      { stdio: 'inherit', env: { ...process.env, NODE_ENV: 'test' } }
    );

    await new Promise((r) => setTimeout(r, 10000));

    try {
      // Note creation sync.
      const note = await createNote(inst1.window, sdId1);
      await expect(async () => {
        const notes = await inst2.window.evaluate(
          async (sdId: string) => window.electronAPI.note.list(sdId),
          sdId2
        );
        expect((notes as any[]).some((n: any) => n.id === note.id)).toBe(true);
      }).toPass({ timeout: 60000 });

      // Note deletion sync.
      await deleteNote(inst1.window, note.id);
      await expect(async () => {
        const notes = await inst2.window.evaluate(
          async (sdId: string) => window.electronAPI.note.list(sdId),
          sdId2
        );
        expect((notes as any[]).some((n: any) => n.id === note.id)).toBe(false);
      }).toPass({ timeout: 60000 });

      // Task creation sync.
      const project = await createProject(inst1.window, sdId1, 'SSH E2E Project', 'ssh');
      // Wait for the project to sync to instance 2 before creating a task in it.
      await expect(async () => {
        const projects = await inst2.window.evaluate(async () => window.electronAPI.project.list());
        expect((projects as any[]).some((p: any) => p.id === project.id)).toBe(true);
      }).toPass({ timeout: 60000 });

      const task = await createTask(inst1.window, project.id, 'SSH E2E Task');
      await expect(async () => {
        const synced = await getTask(inst2.window, task.id);
        expect(synced).toBeTruthy();
      }).toPass({ timeout: 60000 });

      // Folder creation sync.
      const folder = await createFolder(inst1.window, sdId1, 'SSH E2E Folder');
      await expect(async () => {
        const folders = await inst2.window.evaluate(
          async (sdId: string) => window.electronAPI.folder.list(sdId),
          sdId2
        );
        expect((folders as any[]).some((f: any) => f.id === folder.id)).toBe(true);
      }).toPass({ timeout: 60000 });
    } finally {
      // Each step runs independently: a failure here (e.g. an app already crashed) must
      // not skip the container `rm -f`, or the container leaks indefinitely on the shared
      // podman VM, starving every subsequent run of this test.
      try {
        linkProc1.kill('SIGTERM');
      } catch {
        // ignore
      }
      try {
        linkProc2.kill('SIGTERM');
      } catch {
        // ignore
      }
      try {
        await inst1.app.close();
      } catch {
        // ignore
      }
      try {
        await inst2.app.close();
      } catch {
        // ignore
      }
      try {
        execSync(`${CONTAINER_CLI!} rm -f ${containerId}`, { stdio: 'ignore' });
      } catch {
        // ignore
      }
      try {
        rmSync(storageDir1, { recursive: true, force: true });
      } catch {
        // ignore
      }
      try {
        rmSync(storageDir2, { recursive: true, force: true });
      } catch {
        // ignore
      }
      try {
        rmSync(keyDir, { recursive: true, force: true });
      } catch {
        // ignore
      }
    }
  }, 590000);
});
