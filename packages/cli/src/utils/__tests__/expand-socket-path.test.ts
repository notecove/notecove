import os from 'os';
import { expandSocketPath } from '../index';

describe('expandSocketPath', () => {
  it('expands ~/... to the home directory', () => {
    const result = expandSocketPath('~/.config/notecove/sockets/abc.sock');
    expect(result).toBe(`${os.homedir()}/.config/notecove/sockets/abc.sock`);
  });

  it('leaves absolute paths unchanged', () => {
    const abs = '/home/testuser/.config/notecove/sockets/abc.sock';
    expect(expandSocketPath(abs)).toBe(abs);
  });

  it('leaves paths that only start with ~ but not ~/ unchanged', () => {
    // e.g. a literal filename starting with tilde (unusual but should not be mangled)
    const tilde = '~notecove/sockets/abc.sock';
    expect(expandSocketPath(tilde)).toBe(tilde);
  });
});
