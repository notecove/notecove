import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { handleConfirmedMismatch } from '../diagnostic-bundle-trigger';
import type { ManifestDiff, SdManifest } from '../sd-manifest';
import type { DiagnosticResponseHeader } from '../sync-protocol';

const execFileAsync = promisify(execFile);

function manifest(files: { path: string; size: number }[]): SdManifest {
  return { files, dirs: [] };
}

describe('handleConfirmedMismatch (gh#111 Phase 5)', () => {
  let outputDir: string;

  beforeEach(async () => {
    outputDir = await fs.mkdtemp(path.join(os.tmpdir(), 'nc-diagnostic-bundle-trigger-'));
  });

  afterEach(async () => {
    await fs.rm(outputDir, { recursive: true, force: true });
  });

  it('fetches local+remote diagnostics in parallel, correlates response bytes by path, and writes a verify bundle', async () => {
    const diff: ManifestDiff = { added: [], removed: [], changed: ['notes/a.json'] };
    const local = manifest([{ path: 'notes/a.json', size: 5 }]);
    const remote = manifest([{ path: 'notes/a.json', size: 7 }]);

    const localDiagnostics = jest.fn().mockResolvedValue({
      watermarks: { sdId: 'sd-a', key: { state: 'unencrypted' }, destinations: [] },
      crdtHealth: '{"local":true}',
    });

    const remoteBytes = new TextEncoder().encode('remote!');
    const diagnosticResponse: DiagnosticResponseHeader = {
      type: 'diagnostic-response',
      sdId: 'sd-a',
      watermarks: { sdId: 'sd-a', key: { state: 'unencrypted' }, destinations: [] },
      crdtHealth: '{"remote":true}',
      files: [{ path: 'notes/a.json', len: remoteBytes.length }],
    };
    const sendDiagnosticRequest = jest
      .fn()
      .mockResolvedValue({ header: diagnosticResponse, payload: remoteBytes });

    const readLocalFile = jest.fn().mockResolvedValue(new TextEncoder().encode('local'));
    const onError = jest.fn();

    const handler = handleConfirmedMismatch({
      sdId: 'sd-a',
      verifyBundleDir: outputDir,
      localDiagnostics,
      sendDiagnosticRequest,
      readLocalFile,
      onError,
    });

    handler(diff, local, remote);

    // The handler fires its async work without awaiting it itself (fire-and-forget from
    // the caller's perspective, matching VerifyMonitor's synchronous onConfirmed hook) --
    // wait for the bundle file to actually show up rather than a fixed sleep.
    let bundlePath: string | undefined;
    for (let i = 0; i < 50 && !bundlePath; i++) {
      const entries = await fs.readdir(outputDir);
      bundlePath = entries.find((f) => f.endsWith('.tar.gz'));
      if (!bundlePath) await new Promise((resolve) => setTimeout(resolve, 20));
    }
    expect(bundlePath).toBeDefined();
    expect(onError).not.toHaveBeenCalled();

    expect(sendDiagnosticRequest).toHaveBeenCalledWith(['notes/a.json']);
    expect(readLocalFile).toHaveBeenCalledWith('notes/a.json');

    const { stdout } = await execFileAsync('tar', [
      '-xzOf',
      path.join(outputDir, bundlePath!),
      'diff-report.json',
    ]);
    expect(JSON.parse(stdout)).toMatchObject({ sdId: 'sd-a', changed: ['notes/a.json'] });
  });

  it('reports a diagnostic-request failure via onError instead of throwing into the caller', async () => {
    const diff: ManifestDiff = { added: [], removed: [], changed: ['notes/a.json'] };
    const local = manifest([{ path: 'notes/a.json', size: 5 }]);
    const remote = manifest([{ path: 'notes/a.json', size: 7 }]);
    const onError = jest.fn();

    const handler = handleConfirmedMismatch({
      sdId: 'sd-a',
      verifyBundleDir: outputDir,
      localDiagnostics: jest.fn().mockResolvedValue({ watermarks: {}, crdtHealth: '{}' }),
      sendDiagnosticRequest: jest.fn().mockRejectedValue(new Error('peer unreachable')),
      readLocalFile: jest.fn(),
      onError,
    });

    handler(diff, local, remote);

    for (let i = 0; i < 50 && onError.mock.calls.length === 0; i++) {
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    expect(onError).toHaveBeenCalledTimes(1);
    expect((onError.mock.calls[0][0] as Error).message).toMatch(/peer unreachable/);
  });
});
