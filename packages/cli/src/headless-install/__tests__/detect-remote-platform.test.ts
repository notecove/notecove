import { spawn } from 'child_process';

jest.mock('child_process', () => ({
  spawn: jest.fn(),
  // detect-remote-platform.ts -> remote-cli-provision.ts -> resolve-release-tarball.ts ->
  // package-release.ts promisifies execFile at module load time, so it must exist even
  // though this suite never calls it.
  execFile: jest.fn(),
}));

import { detectRemotePlatform } from '../detect-remote-platform';

const mockSpawn = spawn as jest.Mock;

function createMockProc(stdout: string, exitCode: number) {
  return {
    stdout: {
      on: jest.fn().mockImplementation((event: string, cb: (data: Buffer) => void) => {
        if (event === 'data') cb(Buffer.from(stdout));
      }),
    },
    stderr: { on: jest.fn() },
    on: jest.fn().mockImplementation((event: string, cb: (code: number | null) => void) => {
      if (event === 'close') cb(exitCode);
    }),
  };
}

/** Queue mock ssh responses in call order: [unameS, unameM]. */
function queueResponses(responses: Array<{ stdout: string; exitCode?: number }>): void {
  let call = 0;
  mockSpawn.mockImplementation(() => {
    const r = responses[call] ?? { stdout: '', exitCode: 1 };
    call++;
    return createMockProc(r.stdout, r.exitCode ?? 0);
  });
}

beforeEach(() => {
  jest.resetAllMocks();
});

describe('detectRemotePlatform', () => {
  it('detects darwin/arm64', async () => {
    queueResponses([{ stdout: 'Darwin\n' }, { stdout: 'arm64\n' }]);
    const result = await detectRemotePlatform('user@host', []);
    expect(result).toEqual({ platform: 'darwin', arch: 'arm64' });
  });

  it('detects linux/x64 (normalizing uname -m x86_64 -> x64)', async () => {
    queueResponses([{ stdout: 'Linux\n' }, { stdout: 'x86_64\n' }]);
    const result = await detectRemotePlatform('user@host', []);
    expect(result).toEqual({ platform: 'linux', arch: 'x64' });
  });

  it('detects linux/arm64 (normalizing uname -m aarch64 -> arm64)', async () => {
    queueResponses([{ stdout: 'Linux\n' }, { stdout: 'aarch64\n' }]);
    const result = await detectRemotePlatform('user@host', []);
    expect(result).toEqual({ platform: 'linux', arch: 'arm64' });
  });

  it('throws a clear error for an unrecognized platform', async () => {
    queueResponses([{ stdout: 'SunOS\n' }, { stdout: 'x86_64\n' }]);
    await expect(detectRemotePlatform('user@host', [])).rejects.toThrow(/Unsupported/i);
  });
});
