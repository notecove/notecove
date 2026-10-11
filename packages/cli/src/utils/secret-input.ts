import fs from 'fs/promises';
import readline from 'readline';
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
    value =
      opts.file === '-'
        ? await readContentFromPath('-', (opts.stdin ?? process.stdin) as never)
        : await fs.readFile(opts.file, 'utf-8');
    value = value.replace(/\r?\n$/, '');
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

/** Prompt on the terminal without echoing what is typed. */
export function promptHidden(message: string): Promise<string> {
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
