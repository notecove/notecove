#!/usr/bin/env node
/**
 * Rebuild every better-sqlite3 copy in the pnpm store for the current Node.js.
 *
 * Cross-platform replacement for the old bash `for` loop in package.json's
 * `rebuild:sqlite` script, which failed under cmd.exe on Windows.
 */

const { execSync } = require('child_process');
const { existsSync, readdirSync } = require('fs');
const { join, resolve } = require('path');

const pnpmDir = resolve(__dirname, '..', 'node_modules', '.pnpm');

if (!existsSync(pnpmDir)) {
  console.error(`rebuild-sqlite: ${pnpmDir} not found (run pnpm install first)`);
  process.exit(1);
}

const dirs = readdirSync(pnpmDir)
  .filter((name) => name.startsWith('better-sqlite3@'))
  .map((name) => join(pnpmDir, name, 'node_modules', 'better-sqlite3'))
  .filter((dir) => existsSync(dir));

for (const cwd of dirs) {
  console.log(`rebuild-sqlite: building ${cwd}`);
  execSync('npm run build-release', { cwd, stdio: 'inherit' });
}
