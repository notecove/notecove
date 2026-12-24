'use strict';

const { execSync } = require('child_process');
const { mkdtempSync, writeFileSync, mkdirSync, rmSync } = require('fs');
const { join } = require('path');
const { tmpdir } = require('os');

const SCRIPT = join(__dirname, '..', 'check-no-skip-critical.js');

/**
 * Creates a temp project root with the given files and runs the skip-detection
 * script.
 *
 * @param {Record<string, string>} files - relative path → content
 */
function runCheck(files = {}) {
  const root = mkdtempSync(join(tmpdir(), 'no-skip-critical-'));
  try {
    for (const [relPath, content] of Object.entries(files)) {
      const absPath = join(root, relPath);
      mkdirSync(join(absPath, '..'), { recursive: true });
      writeFileSync(absPath, content);
    }

    try {
      const stdout = execSync(`node ${SCRIPT} --root ${root}`, {
        encoding: 'utf8',
        stdio: ['pipe', 'pipe', 'pipe'],
      });
      return { code: 0, stdout, stderr: '' };
    } catch (err) {
      return { code: err.status ?? 1, stdout: err.stdout ?? '', stderr: err.stderr ?? '' };
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

// ── Clean files ───────────────────────────────────────────────────────────────

describe('clean files pass', () => {
  it('passes when protected directory is empty', () => {
    const result = runCheck({
      'packages/shared/src/storage/__tests__/property-based/.gitkeep': '',
    });
    expect(result.code).toBe(0);
  });

  it('passes when protected file has only active tests', () => {
    const result = runCheck({
      'packages/shared/src/storage/__tests__/property-based/crdt-merge.property.test.ts':
        "it('commutativity holds', () => {});\nit('idempotency holds', () => {});",
    });
    expect(result.code).toBe(0);
  });

  it('passes when protected iOS file has only active func tests', () => {
    const result = runCheck({
      'packages/ios/NoteCoveTests/SequenceVerificationTests.swift':
        'func testParseVectorClock_ValidJSON() {\n  XCTAssertTrue(true)\n}',
    });
    expect(result.code).toBe(0);
  });
});

// ── Jest skip patterns ────────────────────────────────────────────────────────

describe('Jest skip detection', () => {
  const propBasedFile =
    'packages/shared/src/storage/__tests__/property-based/crdt-merge.property.test.ts';

  it('fails on it.skip()', () => {
    const result = runCheck({
      [propBasedFile]: "it.skip('commutativity', () => {});",
    });
    expect(result.code).toBe(1);
    expect(result.stdout + result.stderr).toContain('it.skip');
  });

  it('fails on test.skip()', () => {
    const result = runCheck({
      [propBasedFile]: "test.skip('merge property', () => {});",
    });
    expect(result.code).toBe(1);
    expect(result.stdout + result.stderr).toContain('test.skip');
  });

  it('fails on describe.skip()', () => {
    const result = runCheck({
      [propBasedFile]: "describe.skip('CRDT properties', () => {});",
    });
    expect(result.code).toBe(1);
    expect(result.stdout + result.stderr).toContain('describe.skip');
  });

  it('fails on xit()', () => {
    const result = runCheck({
      [propBasedFile]: "xit('idempotency', () => {});",
    });
    expect(result.code).toBe(1);
    expect(result.stdout + result.stderr).toContain('xit(');
  });

  it('fails on xtest()', () => {
    const result = runCheck({
      [propBasedFile]: "xtest('round-trip', () => {});",
    });
    expect(result.code).toBe(1);
    expect(result.stdout + result.stderr).toContain('xtest(');
  });

  it('fails on xdescribe()', () => {
    const result = runCheck({
      [propBasedFile]: "xdescribe('binary format', () => {});",
    });
    expect(result.code).toBe(1);
    expect(result.stdout + result.stderr).toContain('xdescribe(');
  });
});

// ── XCTest skip patterns ──────────────────────────────────────────────────────

describe('XCTest skip detection', () => {
  const xcTestFile = 'packages/ios/NoteCoveTests/SequenceVerificationTests.swift';

  it('fails on throw XCTSkip()', () => {
    const result = runCheck({
      [xcTestFile]: `
        func testParseVectorClock() {
          throw XCTSkip("not implemented")
        }
      `,
    });
    expect(result.code).toBe(1);
    expect(result.stdout + result.stderr).toContain('XCTSkip');
  });

  it('fails on try XCTSkipIf()', () => {
    const result = runCheck({
      [xcTestFile]: `
        func testSequenceVerification() async throws {
          try XCTSkipIf(true, "skipping for now")
        }
      `,
    });
    expect(result.code).toBe(1);
    expect(result.stdout + result.stderr).toContain('XCTSkipIf');
  });

  it('fails on try XCTSkipUnless()', () => {
    const result = runCheck({
      [xcTestFile]: `
        func testClockKeyMapping() throws {
          try XCTSkipUnless(false)
        }
      `,
    });
    expect(result.code).toBe(1);
    expect(result.stdout + result.stderr).toContain('XCTSkipUnless');
  });
});

// ── Reports file and line number ──────────────────────────────────────────────

describe('error reporting', () => {
  it('reports the file path and pattern in the violation message', () => {
    const result = runCheck({
      'packages/shared/src/storage/__tests__/property-based/foo.property.test.ts':
        "it.skip('important property', () => {});",
    });
    expect(result.code).toBe(1);
    const output = result.stdout + result.stderr;
    expect(output).toContain('foo.property.test.ts');
    expect(output).toMatch(/line\s+\d+|:\d+/i);
  });

  it('reports all violations across multiple files', () => {
    const result = runCheck({
      'packages/shared/src/storage/__tests__/property-based/a.property.test.ts':
        "xit('property A', () => {});",
      'packages/shared/src/storage/__tests__/property-based/b.property.test.ts':
        "xtest('property B', () => {});",
    });
    expect(result.code).toBe(1);
    const output = result.stdout + result.stderr;
    expect(output).toContain('a.property.test.ts');
    expect(output).toContain('b.property.test.ts');
  });
});

// ── Out-of-scope files are ignored ───────────────────────────────────────────

describe('scope enforcement', () => {
  it('ignores skip patterns in non-protected directories', () => {
    const result = runCheck({
      'packages/desktop/src/renderer/components/__tests__/SomeComponent.test.ts':
        "it.skip('some ui test', () => {});",
    });
    expect(result.code).toBe(0);
  });
});
