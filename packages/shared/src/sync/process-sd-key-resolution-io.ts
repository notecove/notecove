/**
 * Real stdin/env/TTY-backed {@link SdKeyResolutionIo} for `notecove sync-agent`.
 *
 * IMPORTANT ordering constraint: `sync-agent`'s stdin doubles as the binary frame-protocol
 * transport once the link handshake begins. Secret resolution (this module's
 * `readStdinLine`, used only when `--passphrase-stdin`/`--recovery-key-stdin` is passed)
 * must run to completion — consuming exactly one newline-terminated line — *before* the
 * caller starts decoding frames from the same stream. The launcher (an interactive
 * operator, or `notecove link --ssh`) is responsible for writing that one line first when
 * using the stdin-based flags; the env var path (`NOTECOVE_SD_PASSPHRASE`) avoids this
 * entirely and is the expected default for unattended remote deployment.
 */

import readline from 'node:readline';
import type { SdKeyResolutionIo } from './sd-key-resolution';

export function createProcessSdKeyResolutionIo(): SdKeyResolutionIo {
  return {
    env: process.env,
    isTTY: Boolean(process.stdin.isTTY),

    readStdinLine(): Promise<string> {
      return new Promise((resolve, reject) => {
        const rl = readline.createInterface({ input: process.stdin, terminal: false });
        rl.once('line', (line) => {
          rl.close();
          resolve(line);
        });
        rl.once('close', () => resolve(''));
        rl.once('error', reject);
      });
    },

    promptHidden(message: string): Promise<string> {
      return new Promise((resolve) => {
        const rl = readline.createInterface({
          input: process.stdin,
          output: process.stderr,
          terminal: true,
        });
        const out = rl as unknown as { _writeToOutput: (s: string) => void };
        process.stderr.write(message);
        out._writeToOutput = () => undefined;
        rl.question('', (answer) => {
          rl.close();
          process.stderr.write('\n');
          resolve(answer);
        });
      });
    },

    confirm(message: string): Promise<boolean> {
      return new Promise((resolve) => {
        const rl = readline.createInterface({ input: process.stdin, output: process.stderr });
        rl.question(`${message} [y/N] `, (answer) => {
          rl.close();
          resolve(/^y(es)?$/i.test(answer.trim()));
        });
      });
    },
  };
}
