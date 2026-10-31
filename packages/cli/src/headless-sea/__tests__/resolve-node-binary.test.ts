import { assertCrossArchBuildSupported } from '../resolve-node-binary';

describe('assertCrossArchBuildSupported', () => {
  it('does not throw when the target arch matches the host arch, on any platform', () => {
    expect(() => assertCrossArchBuildSupported('linux', 'x64', 'x64')).not.toThrow();
    expect(() => assertCrossArchBuildSupported('darwin', 'arm64', 'arm64')).not.toThrow();
  });

  it('does not throw for a cross-arch build on darwin, in either direction', () => {
    expect(() => assertCrossArchBuildSupported('darwin', 'arm64', 'x64')).not.toThrow();
    expect(() => assertCrossArchBuildSupported('darwin', 'x64', 'arm64')).not.toThrow();
  });

  it('throws for a cross-arch build on a non-darwin platform', () => {
    expect(() => assertCrossArchBuildSupported('linux', 'arm64', 'x64')).toThrow(/macOS/);
    expect(() => assertCrossArchBuildSupported('win32', 'x64', 'arm64')).toThrow(/macOS/);
  });
});
