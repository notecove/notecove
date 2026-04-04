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

  // Check folders and get sdId from folder list (avoids IPC serialization issues)
  const folders = await window.evaluate(async () => {
    const api = (window as any).electronAPI;
    const allFolders = await api.folder.listAll();
    return allFolders;
  });

  // Extract sdId from first SD in folder list
  const sdId: string = (folders[0]?.sdId as string) ?? '';
  console.log(`\nSD ID: ${sdId}`);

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

  // Check notes and tasks — get sdId inside evaluate to avoid Playwright serialization issues
  const { notes, tasks } = await window.evaluate(async () => {
    const api = (window as any).electronAPI;
    const sds = await api.sd.list();
    const querySdId: string = sds[0]?.id ?? sds[0]?.sdId ?? '';
    // note.list takes positional sdId string; project.list takes no args; task.list takes filter
    const noteList = await api.note.list(querySdId);
    const allProjects = await api.project.list();
    const taskResults: { projectSlug: string; taskCount: number }[] = [];
    for (const project of allProjects) {
      const projectTasks = await api.task.listByProject(project.id);
      taskResults.push({
        projectSlug: project.slug as string,
        taskCount: (projectTasks as unknown[]).length,
      });
    }
    return { notes: noteList as unknown[], tasks: taskResults };
  });

  console.log('\n=== NOTE RESULTS ===');
  console.log(`Total notes discovered: ${notes.length}`);

  // Check if there's a gap
  console.log(`Expected: ~314 (from disk scan)`);
  console.log(`Deficit: ${314 - notes.length} notes not discovered`);

  console.log('\n=== TASK RESULTS ===');
  let totalTasks = 0;
  for (const p of tasks) {
    console.log(`  ${p.projectSlug}: ${p.taskCount} tasks`);
    totalTasks += p.taskCount;
  }
  console.log(`Total tasks: ${totalTasks}`);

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
