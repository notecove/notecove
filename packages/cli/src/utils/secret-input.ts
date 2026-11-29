import fs from 'fs/promises';
import readline from 'readline';
import chalk from 'chalk';
import { readContentFromPath } from './content-source.js';

export interface ResolveSecretOptions {
  /** Used in messages, e.g. "passphrase" */
  label: string;
  /** Value of a `--...-file` option; "-" means stdin */
  file?: string | undefined;
  /** Name of an environment variable that may hold the secret */
  envVar?: string | undefined;
  env?: Record<string, string | undefined>;
  stdin?: NodeJS.ReadableStream;
  /** True when a person can be prompted (stdin and stderr are TTYs) */
  interactive?: boolean;
  prompt?: (message: string) => Promise<string>;
  /** The option that names the file, shown in the "nothing provided" message */
  fileOption?: string;
  /** Ask twice (for choosing a new secret) */
  confirm?: boolean;
}

/**
 * Secrets never come from argv (visible in `ps` and shell history). In order: a file (or stdin
 * with "-"), an environment variable, then a hidden interactive prompt.
 */
export async function resolveSecret(opts: ResolveSecretOptions): Promise<string> {
  const env = opts.env ?? process.env;
  let value: string | undefined;

  if (opts.file) {
    if (opts.file === '-') {
      value = await readContentFromPath('-', (opts.stdin ?? process.stdin) as never);
    } else {
      await warnIfSecretFilePermissionsTooOpen(opts.file, opts.label);
      value = await fs.readFile(opts.file, 'utf-8');
    }
    value = value.trim();
  } else if (opts.envVar && env[opts.envVar]) {
    value = env[opts.envVar];
  } else if (opts.interactive) {
    const ask = opts.prompt ?? promptHidden;
    value = await ask(`Enter ${opts.label}: `);
    if (opts.confirm) {
      const again = await ask(`Confirm ${opts.label}: `);
      if (again !== value) throw new Error(`The ${opts.label}s do not match`);
    }
  }

  if (!value) {
    const sources = [`${opts.fileOption ?? '--passphrase-file'} <path|->`];
    if (opts.envVar) sources.push(`the ${opts.envVar} environment variable`);
    throw new Error(`No ${opts.label} provided. Use ${sources.join(' or ')}.`);
  }
  return value;
}

/**
 * Warns on stderr if a secret file grants read/write/execute to the group or others. The
 * daemon writes its own token file at mode 0600; a looser mode here means something along the
 * way (a `cp`, an `scp`, an umask) widened it, which this can't fix but should at least flag.
 */
async function warnIfSecretFilePermissionsTooOpen(filePath: string, label: string): Promise<void> {
  // Windows has no POSIX mode bits (every file reports 666), so the check would always warn
  if (process.platform === 'win32') return;
  try {
    const stat = await fs.stat(filePath);
    const mode = stat.mode & 0o777;
    if (mode & 0o077) {
      process.stderr.write(
        chalk.yellow(
          `Warning: ${filePath} (${label} file) has permissions ${mode.toString(8)}, ` +
            `readable/writable beyond its owner. Consider: chmod 600 ${filePath}\n`
        )
      );
    }
  } catch {
    // Not our concern here — the fs.readFile() that follows will raise the real error.
  }
}

/** Prompt on the terminal without echoing what is typed. */
function promptHidden(message: string): Promise<string> {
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
}
