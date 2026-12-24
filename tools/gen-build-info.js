#!/usr/bin/env node
/**
 * Generate build-info.json for the desktop app.
 *
 * Checks whether HEAD has an exact release tag (vX.X.X):
 *   - Tagged release → { isNightly: false }
 *   - Untagged       → { isNightly: true, commit: "<short-sha>", date: "YYYY-MM-DD" }
 *
 * Output path defaults to packages/desktop/src/main/build-info.json (relative to
 * this script's location). Override via BUILD_INFO_OUTPUT environment variable.
 *
 * Usage:
 *   node tools/gen-build-info.js
 */

import { execSync } from 'child_process';
import { writeFileSync } from 'fs';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));

const outputPath =
  process.env.BUILD_INFO_OUTPUT ??
  resolve(__dirname, '../packages/desktop/src/main/build-info.json');

// NOTECOVE_RELEASE=true lets release.sh force isNightly=false without needing a tag.
// Tags are created in Mode 3 (finalize), but the build happens in Mode 1 — so HEAD
// is never tagged at build time.
let buildInfo;
if (process.env.NOTECOVE_RELEASE === 'true') {
  buildInfo = { isNightly: false };
} else {
  let isTaggedRelease = false;
  try {
    execSync('git describe --tags --exact-match HEAD', { stdio: 'pipe' });
    isTaggedRelease = true;
  } catch {
    isTaggedRelease = false;
  }

  if (isTaggedRelease) {
    buildInfo = { isNightly: false };
  } else {
    const commit = execSync('git rev-parse --short HEAD', { encoding: 'utf8' }).trim();
    const date = new Date().toISOString().slice(0, 10);
    buildInfo = { isNightly: true, commit, date };
  }
}

writeFileSync(outputPath, JSON.stringify(buildInfo, null, 2) + '\n');
console.log(`[gen-build-info] Written to ${outputPath}: ${JSON.stringify(buildInfo)}`);
