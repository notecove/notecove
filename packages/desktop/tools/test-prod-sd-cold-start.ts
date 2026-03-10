#!/usr/bin/env npx tsx
/**
 * test-prod-sd-cold-start - Launch Electron with fresh profile against production SD
 *
 * Simulates "connect a new profile to existing SD" and checks what gets discovered.
 * READ-ONLY: does not modify the production SD.
 */

import { _electron as electron } from '@playwright/test';
import { resolve, join } from 'path';
import { mkdtemp } from 'fs/promises';
import { tmpdir } from 'os';

async function main() {
  const sdPath =
    process.argv[2] ??
    '/Users/drew/Library/Mobile Documents/com~apple~CloudDocs/notecove-prod-0.3.x';
  const mainPath = resolve(__dirname, '..', 'dist-electron', 'main', 'index.js');
  const userDataDir = await mkdtemp(join(tmpdir(), 'notecove-prod-cold-test-'));

  console.log(`SD Path: ${sdPath}`);
  console.log(`User Data: ${userDataDir}`);
  console.log(`Main: ${mainPath}`);

  const app = await electron.launch({
    args: [mainPath, `--user-data-dir=${userDataDir}`],
    env: {
      ...process.env,
      NODE_ENV: 'test',
      TEST_STORAGE_DIR: sdPath,
      INSTANCE_ID: 'prod-cold-test-01',
    },
    timeout: 120000,
  });

  app.on('console', (msg) => {
    const text = msg.text();
    // Log interesting lines
    if (
      text.includes('[Init]') ||
      text.includes('[Storage]') ||
      text.includes('discoverNewItems') ||
      text.includes('folder') ||
      text.includes('Folder') ||
      text.includes('ERROR') ||
      text.includes('Failed') ||
      text.includes('error')
    ) {
      console.log('[App]:', text);
    }
  });

  const window = await app.firstWindow({ timeout: 120000 });

  // Wait for app to fully initialize
  await window.waitForSelector('.ProseMirror', { timeout: 60000 });
  console.log('\n--- App initialized, waiting for discovery to complete ---');
  await window.waitForTimeout(60000); // Give extra time for 300+ notes + 400+ tasks

  // Check folders
  const sdId = await window.evaluate(async () => {
    const api = (window as any).electronAPI;
    const sds = await api.sd.list();
    return sds[0]?.id;
  });
  console.log(`\nSD ID: ${sdId}`);

  const folders = await window.evaluate(async () => {
    const api = (window as any).electronAPI;
    const allFolders = await api.folder.listAll();
    return allFolders;
  });

  console.log('\n=== FOLDER RESULTS ===');
  for (const sdFolders of folders) {
    console.log(`SD ${sdFolders.sdId}: ${sdFolders.folders.length} folders`);
    if (sdFolders.folders.length <= 10) {
      for (const f of sdFolders.folders) {
        console.log(`  - ${f.name} (parent: ${f.parentId ?? 'root'})`);
      }
    } else {
      console.log(
        `  First 5: ${sdFolders.folders
          .slice(0, 5)
          .map((f: any) => f.name)
          .join(', ')}`
      );
      console.log(
        `  Last 5: ${sdFolders.folders
          .slice(-5)
          .map((f: any) => f.name)
          .join(', ')}`
      );
    }
  }

  // Check notes
  const notes = await window.evaluate(async (querySdId: string) => {
    const api = (window as any).electronAPI;
    const noteList = await api.note.list({ sdId: querySdId });
    return noteList;
  }, sdId as string);

  console.log('\n=== NOTE RESULTS ===');
  console.log(`Total notes discovered: ${notes.length}`);

  // Check if there's a gap
  console.log(`Expected: ~314 (from disk scan)`);
  console.log(`Deficit: ${314 - notes.length} notes not discovered`);

  // Close
  try {
    await Promise.race([
      app.close(),
      new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 10000)),
    ]);
  } catch {
    /* ignore */
  }
}

main().catch(console.error);
