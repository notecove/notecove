import { assertSafeSdRelativePath, UnsafePathError } from '../path-safety';

describe('assertSafeSdRelativePath (gh#111 code review: path traversal)', () => {
  it('accepts ordinary SD-relative paths', () => {
    expect(() => assertSafeSdRelativePath('notes/abc/attachments/file.bin')).not.toThrow();
    expect(() => assertSafeSdRelativePath('SD_ID')).not.toThrow();
    expect(() => assertSafeSdRelativePath('a')).not.toThrow();
  });

  it('rejects a path containing a ".." segment, anywhere in the path', () => {
    expect(() => assertSafeSdRelativePath('../etc/passwd')).toThrow(UnsafePathError);
    expect(() => assertSafeSdRelativePath('notes/../../etc/passwd')).toThrow(UnsafePathError);
    expect(() => assertSafeSdRelativePath('notes/abc/..')).toThrow(UnsafePathError);
  });

  it('rejects a ".." segment using backslash separators too', () => {
    expect(() => assertSafeSdRelativePath('notes\\..\\..\\secrets')).toThrow(UnsafePathError);
  });

  it('rejects an absolute (unix-style) path', () => {
    expect(() => assertSafeSdRelativePath('/etc/passwd')).toThrow(UnsafePathError);
  });

  it('rejects an absolute (windows-style, backslash-rooted) path', () => {
    expect(() => assertSafeSdRelativePath('\\Windows\\System32')).toThrow(UnsafePathError);
  });

  it('rejects a drive-rooted windows path', () => {
    expect(() => assertSafeSdRelativePath('C:\\Windows\\System32')).toThrow(UnsafePathError);
    expect(() => assertSafeSdRelativePath('C:/Windows/System32')).toThrow(UnsafePathError);
  });

  it('does not flag a filename that merely contains ".." as a substring, not a full segment', () => {
    expect(() => assertSafeSdRelativePath('notes/my..file.json')).not.toThrow();
  });
});
