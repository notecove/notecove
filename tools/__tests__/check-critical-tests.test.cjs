'use strict';

const { execSync } = require('child_process');
const { mkdtempSync, writeFileSync, mkdirSync, rmSync } = require('fs');
const { join } = require('path');
const { tmpdir } = require('os');

const SCRIPT = join(__dirname, '..', 'check-critical-tests.js');

/**
 * Creates a temp project root, writes fixture catalog + test files, runs the
 * script, and returns exit code + output.
 *
 * @param {object} catalog - the catalog object to write as JSON
 * @param {Record<string, string>} files - relative path → file content
 */
function runCheck(catalog, files = {}) {
  const root = mkdtempSync(join(tmpdir(), 'critical-tests-'));
  try {
    const toolsDir = join(root, 'tools');
    mkdirSync(toolsDir, { recursive: true });
    writeFileSync(join(toolsDir, 'critical-test-catalog.json'), JSON.stringify(catalog, null, 2));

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

// ── Catalog structure ─────────────────────────────────────────────────────────

describe('catalog validation', () => {
  it('fails when catalog is missing', () => {
    const root = mkdtempSync(join(tmpdir(), 'critical-tests-no-catalog-'));
    try {
      const result = (() => {
        try {
          const stdout = execSync(`node ${SCRIPT} --root ${root}`, {
            encoding: 'utf8',
            stdio: ['pipe', 'pipe', 'pipe'],
          });
          return { code: 0, stdout, stderr: '' };
        } catch (err) {
          return { code: err.status ?? 1, stdout: err.stdout ?? '', stderr: err.stderr ?? '' };
        }
      })();
      expect(result.code).toBe(1);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('fails when catalog has zero entries (empty entries array)', () => {
    const result = runCheck({ version: 1, minimumEntries: 1, entries: [] });
    expect(result.code).toBe(1);
    expect(result.stdout + result.stderr).toMatch(/empty|no entries|minimum/i);
  });

  it('fails when total tests count is below minimumEntries', () => {
    const result = runCheck(
      {
        version: 1,
        minimumEntries: 10,
        entries: [
          {
            file: 'pkg/foo.test.ts',
            type: 'jest',
            tests: ['single test'],
          },
        ],
      },
      { 'pkg/foo.test.ts': "it('single test', () => {});" }
    );
    expect(result.code).toBe(1);
    expect(result.stdout + result.stderr).toMatch(/minimum/i);
  });
});

// ── Jest tests ────────────────────────────────────────────────────────────────

describe('Jest test detection', () => {
  it('passes when all listed it() tests are present and active', () => {
    const result = runCheck(
      {
        version: 1,
        minimumEntries: 1,
        entries: [
          {
            file: 'pkg/foo.test.ts',
            type: 'jest',
            tests: ['does the thing', 'does another thing'],
          },
        ],
      },
      {
        'pkg/foo.test.ts': `
          it('does the thing', () => {});
          it('does another thing', () => {});
        `,
      }
    );
    expect(result.code).toBe(0);
  });

  it('passes when tests use test() instead of it()', () => {
    const result = runCheck(
      {
        version: 1,
        minimumEntries: 1,
        entries: [{ file: 'pkg/foo.spec.ts', type: 'jest', tests: ['syncs the note'] }],
      },
      { 'pkg/foo.spec.ts': "test('syncs the note', async () => {});" }
    );
    expect(result.code).toBe(0);
  });

  it('fails when a listed test description is missing from the file', () => {
    const result = runCheck(
      {
        version: 1,
        minimumEntries: 1,
        entries: [{ file: 'pkg/foo.test.ts', type: 'jest', tests: ['missing test'] }],
      },
      { 'pkg/foo.test.ts': "it('other test', () => {});" }
    );
    expect(result.code).toBe(1);
    expect(result.stdout + result.stderr).toContain('missing test');
  });

  it('fails when a listed file is missing entirely', () => {
    const result = runCheck({
      version: 1,
      minimumEntries: 1,
      entries: [{ file: 'pkg/nonexistent.test.ts', type: 'jest', tests: ['some test'] }],
    });
    expect(result.code).toBe(1);
    expect(result.stdout + result.stderr).toContain('nonexistent.test.ts');
  });
});

// ── Jest skip detection ───────────────────────────────────────────────────────

describe('Jest skip detection', () => {
  const makeEntry = (file) => ({
    version: 1,
    minimumEntries: 1,
    entries: [{ file, type: 'jest', tests: ['important test'] }],
  });

  it('fails when test uses it.skip()', () => {
    const result = runCheck(makeEntry('pkg/foo.test.ts'), {
      'pkg/foo.test.ts': "it.skip('important test', () => {});",
    });
    expect(result.code).toBe(1);
    expect(result.stdout + result.stderr).toContain('important test');
  });

  it('fails when test uses test.skip()', () => {
    const result = runCheck(makeEntry('pkg/foo.test.ts'), {
      'pkg/foo.test.ts': "test.skip('important test', () => {});",
    });
    expect(result.code).toBe(1);
    expect(result.stdout + result.stderr).toContain('important test');
  });

  it('fails when test uses xit()', () => {
    const result = runCheck(makeEntry('pkg/foo.test.ts'), {
      'pkg/foo.test.ts': "xit('important test', () => {});",
    });
    expect(result.code).toBe(1);
    expect(result.stdout + result.stderr).toContain('important test');
  });

  it('fails when test uses xtest()', () => {
    const result = runCheck(makeEntry('pkg/foo.test.ts'), {
      'pkg/foo.test.ts': "xtest('important test', () => {});",
    });
    expect(result.code).toBe(1);
    expect(result.stdout + result.stderr).toContain('important test');
  });

  it('passes when test uses double quotes', () => {
    const result = runCheck(makeEntry('pkg/foo.test.ts'), {
      'pkg/foo.test.ts': 'it("important test", () => {});',
    });
    expect(result.code).toBe(0);
  });
});

// ── XCTest tests ──────────────────────────────────────────────────────────────

describe('XCTest function detection', () => {
  it('passes when listed func test names are present', () => {
    const result = runCheck(
      {
        version: 1,
        minimumEntries: 1,
        entries: [
          {
            file: 'ios/NoteCoveTests/FooTests.swift',
            type: 'xctest',
            tests: ['testBasicSync', 'testVectorClock_Monotonic'],
          },
        ],
      },
      {
        'ios/NoteCoveTests/FooTests.swift': `
          func testBasicSync() {
            XCTAssertTrue(true)
          }
          func testVectorClock_Monotonic() async throws {
            XCTAssertEqual(1, 1)
          }
        `,
      }
    );
    expect(result.code).toBe(0);
  });

  it('fails when a listed XCTest function is missing', () => {
    const result = runCheck(
      {
        version: 1,
        minimumEntries: 1,
        entries: [
          {
            file: 'ios/NoteCoveTests/FooTests.swift',
            type: 'xctest',
            tests: ['testMissingFunction'],
          },
        ],
      },
      {
        'ios/NoteCoveTests/FooTests.swift': `
          func testPresentFunction() {}
        `,
      }
    );
    expect(result.code).toBe(1);
    expect(result.stdout + result.stderr).toContain('testMissingFunction');
  });
});

// ── Multiple violations ───────────────────────────────────────────────────────

describe('Multiple violations', () => {
  it('reports all violations before exiting', () => {
    const result = runCheck(
      {
        version: 1,
        minimumEntries: 1,
        entries: [
          {
            file: 'pkg/foo.test.ts',
            type: 'jest',
            tests: ['test alpha', 'test beta', 'test gamma'],
          },
        ],
      },
      {
        'pkg/foo.test.ts': `
          it('test alpha', () => {});
          it.skip('test beta', () => {});
        `,
      }
    );
    expect(result.code).toBe(1);
    expect(result.stdout + result.stderr).toContain('test beta');
    expect(result.stdout + result.stderr).toContain('test gamma');
  });
});
