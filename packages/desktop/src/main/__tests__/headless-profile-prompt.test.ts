/**
 * @jest-environment node
 */
import { Readable, Writable } from 'stream';
import type { Profile } from '@notecove/shared';
import { promptForProfileOnTTY } from '../headless-profile-prompt';

function makeProfile(id: string, name: string): Profile {
  return { id, name, isDev: false, created: 0, lastUsed: 0 };
}

/** A readable stream that emits each line (with a trailing newline) one at a time. */
function scriptedInput(lines: string[]): Readable {
  return Readable.from(lines.map((line) => `${line}\n`));
}

function capturingOutput(): { stream: Writable; text: () => string } {
  let buffer = '';
  const stream = new Writable({
    write(chunk, _encoding, callback) {
      buffer += chunk.toString();
      callback();
    },
  });
  return { stream, text: () => buffer };
}

describe('promptForProfileOnTTY', () => {
  it('returns a select result when the user picks an existing profile by number', async () => {
    const profiles = [makeProfile('p1', 'Work'), makeProfile('p2', 'Personal')];
    const output = capturingOutput();

    const result = await promptForProfileOnTTY(profiles, {
      input: scriptedInput(['2']),
      output: output.stream,
    });

    expect(result).toEqual({ kind: 'select', profileId: 'p2' });
    expect(output.text()).toContain('Work');
    expect(output.text()).toContain('Personal');
  });

  it('returns a create result when the user chooses to create a new profile', async () => {
    const profiles = [makeProfile('p1', 'Work')];
    const output = capturingOutput();

    const result = await promptForProfileOnTTY(profiles, {
      input: scriptedInput(['n', 'My New Profile']),
      output: output.stream,
    });

    expect(result).toEqual({ kind: 'create', name: 'My New Profile' });
  });

  it('goes straight to the create-name prompt when there are no existing profiles', async () => {
    const output = capturingOutput();

    const result = await promptForProfileOnTTY([], {
      input: scriptedInput(['Brand New']),
      output: output.stream,
    });

    expect(result).toEqual({ kind: 'create', name: 'Brand New' });
  });

  it('rejects an out-of-range selection number', async () => {
    const profiles = [makeProfile('p1', 'Work')];

    await expect(
      promptForProfileOnTTY(profiles, {
        input: scriptedInput(['9']),
        output: capturingOutput().stream,
      })
    ).rejects.toThrow(/invalid selection/i);
  });

  it('rejects an empty new-profile name', async () => {
    await expect(
      promptForProfileOnTTY([], {
        input: scriptedInput(['   ']),
        output: capturingOutput().stream,
      })
    ).rejects.toThrow(/name cannot be empty/i);
  });
});
