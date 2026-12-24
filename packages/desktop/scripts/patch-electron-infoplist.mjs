#!/usr/bin/env node
/**
 * Patches the development Electron binary's Info.plist to declare the
 * notecove-sync Bonjour service. Without this, macOS 12+ silently blocks
 * MultipeerConnectivity (Nearby Sync) even for non-sandboxed apps.
 *
 * This is only needed for development (pnpm dev). Production builds get the
 * correct Info.plist entries via extendInfo in electron-builder.json5.
 *
 * Run automatically by the postinstall script; safe to re-run.
 */

import { execFileSync } from 'child_process';
import { existsSync } from 'fs';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const plist = resolve(
  __dirname,
  '../node_modules/electron/dist/Electron.app/Contents/Info.plist'
);

if (!existsSync(plist)) {
  console.log('[patch-electron-infoplist] Electron not found, skipping.');
  process.exit(0);
}

const bonjour = '_notecove-sync._tcp';
const desc =
  'NoteCove uses the local network to sync notes and tasks directly with nearby devices over Wi-Fi or Bluetooth.';

// Read current value
function readArray(key) {
  try {
    const out = execFileSync('defaults', ['read', plist, key], { encoding: 'utf8' }).trim();
    // PlistBuddy / defaults output looks like: ( "_notecove-sync._tcp" )
    return out
      .replace(/^\(|\)$/g, '')
      .split(',')
      .map((s) => s.trim().replace(/^"|"$/g, ''))
      .filter(Boolean);
  } catch {
    return [];
  }
}

function readString(key) {
  try {
    return execFileSync('defaults', ['read', plist, key], { encoding: 'utf8' }).trim();
  } catch {
    return null;
  }
}

// Patch NSBonjourServices
const existing = readArray('NSBonjourServices');
if (!existing.includes(bonjour)) {
  if (existing.length === 0) {
    execFileSync('defaults', ['write', plist, 'NSBonjourServices', '-array', bonjour]);
  } else {
    execFileSync('defaults', ['write', plist, 'NSBonjourServices', '-array-add', bonjour]);
  }
  console.log(`[patch-electron-infoplist] Added NSBonjourServices: ${bonjour}`);
} else {
  console.log('[patch-electron-infoplist] NSBonjourServices already set.');
}

// Patch NSLocalNetworkUsageDescription
if (!readString('NSLocalNetworkUsageDescription')) {
  execFileSync('defaults', ['write', plist, 'NSLocalNetworkUsageDescription', desc]);
  console.log('[patch-electron-infoplist] Added NSLocalNetworkUsageDescription.');
} else {
  console.log('[patch-electron-infoplist] NSLocalNetworkUsageDescription already set.');
}

// Patch CFBundleURLTypes so notecove:// deep links (from the share extension)
// reach the dev Electron binary. Uses PlistBuddy because the value is a nested
// array-of-dicts that `defaults write` can't express cleanly. Idempotent.
const plistBuddy = '/usr/libexec/PlistBuddy';
function plistBuddyOk(cmd) {
  try {
    execFileSync(plistBuddy, ['-c', cmd, plist], { stdio: 'pipe' });
    return true;
  } catch {
    return false;
  }
}
// PlistBuddy "Print" fails if the key doesn't exist — use that to detect presence.
const hasUrlTypes = plistBuddyOk('Print :CFBundleURLTypes');
if (!hasUrlTypes) {
  const ok =
    plistBuddyOk('Add :CFBundleURLTypes array') &&
    plistBuddyOk('Add :CFBundleURLTypes:0 dict') &&
    plistBuddyOk('Add :CFBundleURLTypes:0:CFBundleURLName string com.notecove.desktop') &&
    plistBuddyOk('Add :CFBundleURLTypes:0:CFBundleURLSchemes array') &&
    plistBuddyOk('Add :CFBundleURLTypes:0:CFBundleURLSchemes:0 string notecove');
  console.log(
    ok
      ? '[patch-electron-infoplist] Added CFBundleURLTypes (notecove://).'
      : '[patch-electron-infoplist] WARNING: failed to add CFBundleURLTypes.'
  );
} else {
  console.log('[patch-electron-infoplist] CFBundleURLTypes already set.');
}
