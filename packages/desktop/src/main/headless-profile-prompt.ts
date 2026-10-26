import readline from 'readline';
import type { Profile } from '@notecove/shared';
import type { HeadlessProfilePromptResult } from './headless-profile-selection';

export interface HeadlessProfilePromptIO {
  input: NodeJS.ReadableStream;
  output: NodeJS.WritableStream;
}

/**
 * Text-based (stdin/stdout) replacement for the desktop app's BrowserWindow
 * profile picker, used when the headless daemon has a TTY attached but no
 * `--profile` flag or stored default. `io` defaults to the real process
 * streams; tests inject fakes instead.
 */
export async function promptForProfileOnTTY(
  profiles: Profile[],
  io: HeadlessProfilePromptIO = { input: process.stdin, output: process.stdout }
): Promise<HeadlessProfilePromptResult> {
  const rl = readline.createInterface({ input: io.input, output: io.output });
  // Iterate lines directly rather than rl.question(): once the input stream ends
  // (as a scripted/piped stream does), readline closes itself and refuses further
  // question() calls even if lines are still buffered — the async iterator has no
  // such restriction.
  const lines = rl[Symbol.asyncIterator]();
  try {
    io.output.write('No profile selected.\n');

    if (profiles.length === 0) {
      io.output.write('No profiles exist yet.\n');
      return { kind: 'create', name: await askNewProfileName(io, lines) };
    }

    io.output.write('Existing profiles:\n');
    profiles.forEach((p, i) => io.output.write(`  ${i + 1}) ${p.name}\n`));
    io.output.write('  n) Create a new profile\n');
    io.output.write('Select a profile number, or "n" for new: ');

    const answer = (await nextLine(lines)).trim();
    if (answer.toLowerCase() === 'n') {
      return { kind: 'create', name: await askNewProfileName(io, lines) };
    }

    const index = Number.parseInt(answer, 10) - 1;
    const selected = profiles[index];
    if (!selected) {
      throw new Error(`Invalid selection: "${answer}"`);
    }
    return { kind: 'select', profileId: selected.id };
  } finally {
    rl.close();
  }
}

async function askNewProfileName(
  io: HeadlessProfilePromptIO,
  lines: AsyncIterator<string>
): Promise<string> {
  io.output.write('New profile name: ');
  const name = (await nextLine(lines)).trim();
  if (!name) {
    throw new Error('Profile name cannot be empty');
  }
  return name;
}

async function nextLine(lines: AsyncIterator<string>): Promise<string> {
  const { value, done } = await lines.next();
  if (done) {
    throw new Error('Input ended before a response was given');
  }
  return value;
}
