/**
 * Generates legal-version.generated.ts from legal-version.json
 *
 * This embeds the legal version as a compile-time constant so it works
 * identically in dev, packaged Electron, and test environments — no
 * runtime file I/O needed.
 *
 * Run before building @notecove/shared (wired into the build script).
 */

import { readFileSync, writeFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const jsonPath = join(__dirname, '../../../legal-version.json');
const outPath = join(__dirname, '../src/constants/legal-version.generated.ts');

const json = JSON.parse(readFileSync(jsonPath, 'utf-8'));

const content = `/**
 * AUTO-GENERATED — do not edit manually.
 * Generated from legal-version.json by scripts/generate-legal-version.mjs
 */

import type { LegalVersionConfig } from './legal.js';

export const LEGAL_VERSION_CONFIG: LegalVersionConfig = {
  version: ${JSON.stringify(json.version)},
  lastUpdated: ${JSON.stringify(json.lastUpdated)},
  description: ${JSON.stringify(json.description)},
};
`;

writeFileSync(outPath, content, 'utf-8');
console.log(`Generated legal-version.generated.ts (version: ${json.version})`);
