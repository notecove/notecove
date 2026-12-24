import { mkdtemp, writeFile, chmod, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runCrdtHealth } from '../crdt-health-invoke';

/** Writes an executable fake "notecove-admin" script and returns its path. */
async function writeFakeBinary(dir: string, script: string): Promise<string> {
  const path = join(dir, 'fake-notecove-admin.js');
  await writeFile(path, script);
  await chmod(path, 0o755);
  return path;
}

describe('runCrdtHealth', () => {
  let dir: string;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'nc-crdt-health-'));
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it('returns stdout verbatim on a clean (exit 0) run', async () => {
    const bin = await writeFakeBinary(
      dir,
      `#!/usr/bin/env node\nprocess.stdout.write(JSON.stringify({ ok: true, root: process.argv[3] }));\nprocess.exit(0);\n`
    );

    const result = await runCrdtHealth('/some/sd/root', { binary: bin });

    expect(JSON.parse(result)).toEqual({ ok: true, root: '/some/sd/root' });
  });

  it('still returns stdout when the command exits non-zero (ERROR-severity findings)', async () => {
    const bin = await writeFakeBinary(
      dir,
      `#!/usr/bin/env node\nprocess.stdout.write(JSON.stringify({ ok: false, findings: ['ERROR'] }));\nprocess.exit(1);\n`
    );

    const result = await runCrdtHealth('/some/sd/root', { binary: bin });

    expect(JSON.parse(result)).toEqual({ ok: false, findings: ['ERROR'] });
  });

  it('falls back to a descriptive JSON error string when the binary cannot be found', async () => {
    const result = await runCrdtHealth('/some/sd/root', {
      binary: join(dir, 'does-not-exist'),
    });

    const parsed = JSON.parse(result) as { error: string };
    expect(parsed.error).toMatch(/notecove-admin crdt-health failed/);
  });

  it('passes --passphrase-stdin and NOTECOVE_SD_PASSPHRASE when a passphrase is given', async () => {
    const bin = await writeFakeBinary(
      dir,
      `#!/usr/bin/env node\nprocess.stdout.write(JSON.stringify({ args: process.argv.slice(2), passphrase: process.env.NOTECOVE_SD_PASSPHRASE }));\nprocess.exit(0);\n`
    );

    const result = await runCrdtHealth('/some/sd/root', { binary: bin, passphrase: 'secret-pw' });

    expect(JSON.parse(result)).toEqual({
      args: ['crdt-health', '/some/sd/root', '--json', '--passphrase-stdin'],
      passphrase: 'secret-pw',
    });
  });

  it('omits --passphrase-stdin when no passphrase is given', async () => {
    const bin = await writeFakeBinary(
      dir,
      `#!/usr/bin/env node\nprocess.stdout.write(JSON.stringify({ args: process.argv.slice(2) }));\nprocess.exit(0);\n`
    );

    const result = await runCrdtHealth('/some/sd/root', { binary: bin });

    expect(JSON.parse(result)).toEqual({ args: ['crdt-health', '/some/sd/root', '--json'] });
  });
});
