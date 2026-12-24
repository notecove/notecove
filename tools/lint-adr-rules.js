#!/usr/bin/env node

/**
 * ADR Enforcement Linter
 *
 * Scans TypeScript files for violations of documented architecture decision records.
 * Run: node tools/lint-adr-rules.js [root-dir]
 *
 * Rules:
 *   fragment-name          — getXmlFragment must use 'content' (ADR/storage/supplemental.md)
 *   no-client-id           — new Y.Doc must not set clientID (ADR/storage/yjs-sync-architecture.md)
 *   apply-update-origin    — Y.applyUpdate in crdt/ios-editor dirs must include origin (ADR/storage/yjs-sync-architecture.md)
 *   use-tracking-log-apply — prefer applyLogFileWithTracking over applyLogFile (ADR/storage/yjs-sync-architecture.md)
 *   ipc-namespace          — no raw ipcRenderer outside preload/ (ADR/integration/ipc-protocol.md)
 */

import { readFileSync, readdirSync } from 'fs';
import { join, relative, sep } from 'path';

const rootDir = process.argv[2] || process.cwd();

// ── Helpers ────────────────────────────────────────────────────────────

function collectTsFiles(dir) {
  const results = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules' || entry.name === 'dist' || entry.name === '.build')
        continue;
      results.push(...collectTsFiles(full));
    } else if (entry.name.endsWith('.ts') || entry.name.endsWith('.tsx')) {
      results.push(full);
    }
  }
  return results;
}

function isTestFile(relPath) {
  return (
    relPath.includes('__tests__') ||
    relPath.includes('__manual__') ||
    relPath.includes('.test.') ||
    relPath.includes('.spec.') ||
    relPath.includes('/e2e/') ||
    relPath.includes('/scripts/')
  );
}

function isSuppressed(line, ruleName) {
  return line.includes(`adr-lint-ignore: ${ruleName}`) || line.includes('adr-lint-ignore-line');
}

// Path segment helpers (works with both / and OS sep)
function pathContains(relPath, segment) {
  const normalized = relPath.split(sep).join('/');
  return normalized.includes(`/${segment}/`) || normalized.startsWith(`${segment}/`);
}

// ── Rules ──────────────────────────────────────────────────────────────

const violations = [];

function report(file, lineNum, ruleName, message, adrPath) {
  const relPath = relative(rootDir, file);
  violations.push(`${relPath}:${lineNum}: error: ${message} (${ruleName}) — see ${adrPath}`);
}

/**
 * Rule 1: fragment-name
 * getXmlFragment() must use 'content', not 'default' or other names.
 * Exemption: test files (may use arbitrary fragment names).
 */
function checkFragmentName(file, relPath, lines) {
  if (isTestFile(relPath)) return;

  const regex = /getXmlFragment\(\s*['"`]([^'"`]+)['"`]\s*\)/g;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (isSuppressed(line, 'fragment-name')) continue;

    let match;
    regex.lastIndex = 0;
    while ((match = regex.exec(line)) !== null) {
      const name = match[1];
      if (name !== 'content') {
        report(
          file,
          i + 1,
          'fragment-name',
          `getXmlFragment('${name}') must use 'content', not '${name}'`,
          'ADR/storage/supplemental.md'
        );
      }
    }
  }
}

/**
 * Rule 2: no-client-id
 * new Y.Doc() must not include clientID in options.
 */
function checkNoClientId(file, relPath, lines) {
  // This rule applies everywhere — clientID reuse is always dangerous.
  const regex = /new\s+Y\.Doc\(\s*\{[^}]*clientID[^}]*\}/;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (isSuppressed(line, 'no-client-id')) continue;

    if (regex.test(line)) {
      report(
        file,
        i + 1,
        'no-client-id',
        'new Y.Doc() must not set clientID — each instance must generate its own',
        'ADR/storage/yjs-sync-architecture.md'
      );
    }
  }
}

/**
 * Rule 3: apply-update-origin
 * Y.applyUpdate() in crdt/ and ios-editor/ directories must include a 3rd (origin) argument.
 * Exemption: test files, storage managers, scripts, ios-bridge.
 */
function checkApplyUpdateOrigin(file, relPath, lines) {
  if (isTestFile(relPath)) return;

  // Only enforce in specific directories
  const enforced = pathContains(relPath, 'crdt') || pathContains(relPath, 'ios-editor');
  if (!enforced) return;

  // Find Y.applyUpdate( calls and count top-level commas to determine arg count.
  // Simple regex can't handle nested parens like Y.applyUpdate(doc, Y.encodeStateAsUpdate(x), 'load')
  const callStart = /Y\.applyUpdate\(/g;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (isSuppressed(line, 'apply-update-origin')) continue;

    callStart.lastIndex = 0;
    let match;
    while ((match = callStart.exec(line)) !== null) {
      // Walk from after 'Y.applyUpdate(' counting top-level commas until balanced ')'
      let depth = 1;
      let topLevelCommas = 0;
      for (let j = match.index + match[0].length; j < line.length && depth > 0; j++) {
        const ch = line[j];
        if (ch === '(') depth++;
        else if (ch === ')') depth--;
        else if (ch === ',' && depth === 1) topLevelCommas++;
      }
      // 2+ top-level commas = 3+ args (has origin)
      if (topLevelCommas < 2) {
        report(
          file,
          i + 1,
          'apply-update-origin',
          'Y.applyUpdate() must include an origin argument in crdt/ios-editor code',
          'ADR/storage/yjs-sync-architecture.md'
        );
      }
    }
  }
}

/**
 * Rule 4: use-tracking-log-apply
 * Calls to applyLogFile() (without WithTracking) should be flagged in non-test, non-definition code.
 * The function definition itself and test files are exempt.
 */
function checkTrackingLogApply(file, relPath, lines) {
  if (isTestFile(relPath)) return;

  // Match standalone applyLogFile( but not applyLogFileWithTracking(
  const regex = /\bapplyLogFile\b(?!WithTracking)/g;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (isSuppressed(line, 'use-tracking-log-apply')) continue;

    regex.lastIndex = 0;
    if (regex.test(line)) {
      // Skip function definitions and type exports
      if (
        line.includes('export function applyLogFile') ||
        line.includes('export { applyLogFile') ||
        line.includes('applyLogFile:') // re-export like { applyLogFile: x.applyLogFile }
      ) {
        continue;
      }
      // Skip import statements
      if (line.trim().startsWith('import ')) continue;

      report(
        file,
        i + 1,
        'use-tracking-log-apply',
        'Use applyLogFileWithTracking() instead of applyLogFile() for vector clock tracking',
        'ADR/storage/yjs-sync-architecture.md'
      );
    }
  }
}

/**
 * Rule 5: ipc-namespace
 * ipcRenderer.invoke() and ipcRenderer.send() must only be used in preload/ directory.
 * Renderer code must use window.electronAPI.<namespace>.<method>().
 */
function checkIpcNamespace(file, relPath, lines) {
  // Only flag usage outside preload/
  if (pathContains(relPath, 'preload')) return;
  if (isTestFile(relPath)) return;

  const regex = /ipcRenderer\.(invoke|send)\s*\(/g;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (isSuppressed(line, 'ipc-namespace')) continue;

    regex.lastIndex = 0;
    if (regex.test(line)) {
      report(
        file,
        i + 1,
        'ipc-namespace',
        'Use window.electronAPI.<namespace>.<method>() instead of raw ipcRenderer',
        'ADR/integration/ipc-protocol.md'
      );
    }
  }
}

// ── Main ───────────────────────────────────────────────────────────────

const files = collectTsFiles(rootDir);

for (const file of files) {
  const relPath = relative(rootDir, file);
  const content = readFileSync(file, 'utf8');
  const lines = content.split('\n');

  checkFragmentName(file, relPath, lines);
  checkNoClientId(file, relPath, lines);
  checkApplyUpdateOrigin(file, relPath, lines);
  checkTrackingLogApply(file, relPath, lines);
  checkIpcNamespace(file, relPath, lines);
}

if (violations.length > 0) {
  console.log(`\nADR lint: ${violations.length} violation(s) found:\n`);
  for (const v of violations) {
    console.log(`  ${v}`);
  }
  console.log('\nAdd "// adr-lint-ignore: <rule-name>" to suppress specific lines.\n');
  process.exit(1);
} else {
  console.log('ADR lint: all rules passed.');
  process.exit(0);
}
