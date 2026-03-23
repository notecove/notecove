/**
 * Tests for gen-build-info.js
 *
 * Creates temp git repos to exercise both code paths:
 * - Untagged HEAD → isNightly:true with commit + date
 * - Tagged HEAD   → isNightly:false
 */

const { execSync } = require('child_process');
const { mkdtempSync, readFileSync, rmSync } = require('fs');
const { join } = require('path');
const { tmpdir } = require('os');

const GEN_SCRIPT = join(__dirname, '..', 'gen-build-info.js');

function makeGitRepo(dir) {
  execSync('git init', { cwd: dir, stdio: 'pipe' });
  execSync('git config user.email "test@test.com"', { cwd: dir, stdio: 'pipe' });
  execSync('git config user.name "Test"', { cwd: dir, stdio: 'pipe' });
  execSync('git commit --allow-empty -m "initial"', { cwd: dir, stdio: 'pipe' });
}

function runScript(repoDir, outputPath) {
  execSync(`node ${GEN_SCRIPT}`, {
    cwd: repoDir,
    encoding: 'utf8',
    env: { ...process.env, BUILD_INFO_OUTPUT: outputPath },
    stdio: 'pipe',
  });
}

describe('gen-build-info', () => {
  let tmpDir;
  let outputFile;

  beforeEach(() => {
    tmpDir = mkdtempSync(join(tmpdir(), 'gen-build-info-'));
    outputFile = join(tmpDir, 'build-info.json');
    makeGitRepo(tmpDir);
  });

  afterEach(() => {
    rmSync(tmpDir, { recursive: true, force: true });
  });

  it('writes isNightly:true with commit and date for untagged HEAD', () => {
    runScript(tmpDir, outputFile);
    const result = JSON.parse(readFileSync(outputFile, 'utf8'));
    expect(result.isNightly).toBe(true);
    expect(result.commit).toMatch(/^[0-9a-f]{7,}$/);
    expect(result.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('writes isNightly:false for tagged HEAD', () => {
    execSync('git tag v1.0.0', { cwd: tmpDir, stdio: 'pipe' });
    runScript(tmpDir, outputFile);
    const result = JSON.parse(readFileSync(outputFile, 'utf8'));
    expect(result.isNightly).toBe(false);
    expect(result.commit).toBeUndefined();
    expect(result.date).toBeUndefined();
  });
});
