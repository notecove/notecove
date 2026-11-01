import { assertCrossArchBuildSupported } from '../resolve-node-binary';

describe('assertCrossArchBuildSupported', () => {
  it('does not throw when the target arch matches the host arch, except darwin x64', () => {
    expect(() => assertCrossArchBuildSupported('linux', 'x64', 'x64')).not.toThrow();
    expect(() => assertCrossArchBuildSupported('darwin', 'arm64', 'arm64')).not.toThrow();
  });

  it('does not throw for a cross-arch build targeting darwin arm64', () => {
    expect(() => assertCrossArchBuildSupported('darwin', 'x64', 'arm64')).not.toThrow();
  });

  it('throws for any darwin build targeting x64, cross-arch or native (upstream Node SEA bug)', () => {
    expect(() => assertCrossArchBuildSupported('darwin', 'arm64', 'x64')).toThrow(/macOS x64/);
    expect(() => assertCrossArchBuildSupported('darwin', 'x64', 'x64')).toThrow(/macOS x64/);
  });

  it('throws for a cross-arch build on a non-darwin platform', () => {
    expect(() => assertCrossArchBuildSupported('linux', 'arm64', 'x64')).toThrow(/macOS/);
    expect(() => assertCrossArchBuildSupported('win32', 'x64', 'arm64')).toThrow(/macOS/);
  });
});
