import { parseRemotePlatformArch } from '../parse-remote-platform-arch';

describe('parseRemotePlatformArch', () => {
  it('normalizes linux/x86_64 to linux/x64', () => {
    expect(parseRemotePlatformArch('linux', 'x86_64')).toEqual({
      platform: 'linux',
      arch: 'x64',
    });
  });

  it('normalizes darwin/arm64 (aarch64) to darwin/arm64', () => {
    expect(parseRemotePlatformArch('darwin', 'aarch64')).toEqual({
      platform: 'darwin',
      arch: 'arm64',
    });
  });

  it('passes an already-normalized arch through unchanged', () => {
    expect(parseRemotePlatformArch('darwin', 'arm64')).toEqual({
      platform: 'darwin',
      arch: 'arm64',
    });
  });

  it('throws on an unsupported platform', () => {
    expect(() => parseRemotePlatformArch('sunos', 'x86_64')).toThrow(
      /Unsupported remote platform: sunos/
    );
  });
});
