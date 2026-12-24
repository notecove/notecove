/** Real child-process-backed {@link ExecFn} for `keystore-providers.ts`. */

import * as nodeChildProcess from 'node:child_process';
import type { ExecFn, ExecResult } from './keystore-providers';

export const processExec: ExecFn = (command, args, stdin) =>
  new Promise<ExecResult>((resolve, reject) => {
    const proc = nodeChildProcess.spawn(command, args, { stdio: 'pipe' });
    let stdout = '';
    proc.stdout.on('data', (d: Buffer) => (stdout += d.toString()));
    proc.on('error', reject);
    proc.on('close', (code) => resolve({ stdout, code: code ?? 1 }));
    if (stdin !== undefined) proc.stdin.write(stdin);
    proc.stdin.end();
  });
