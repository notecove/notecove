#!/usr/bin/env npx tsx
/**
 * compare-sync-manifests
 *
 * Compares two SyncDiagnosticManifest files (iOS vs desktop) and reports
 * differences in notes, tasks, folders, projects, and virtual folders.
 *
 * Usage:
 *   npx tsx packages/desktop/tools/compare-sync-manifests.ts <manifest1.json> <manifest2.json>
 *
 * Handles both v1 (tasks: string[]) and v2 (tasks: {id,stateId,projectId}[]) formats.
 */

import { readFile } from 'fs/promises';

interface ManifestV1 {
  version: 1;
  platform: string;
  generatedAt: number;
  sdId: string;
  notes: string[];
  tasks: string[];
  folders: string[];
  projects: string[];
  virtualFolders: string[];
}

interface TaskEntry {
  id: string;
  stateId: string;
  projectId: string;
}

interface ManifestV2 {
  version: 2;
  platform: string;
  generatedAt: number;
  sdId: string;
  notes: string[];
  tasks: TaskEntry[];
  folders: string[];
  projects: string[];
  virtualFolders: string[];
}

type Manifest = ManifestV1 | ManifestV2;

function normalizeTasks(m: Manifest): Map<string, TaskEntry> {
  const map = new Map<string, TaskEntry>();
  if (m.version === 1) {
    for (const id of m.tasks) {
      map.set(id, { id, stateId: '?', projectId: '?' });
    }
  } else {
    for (const t of m.tasks) {
      map.set(t.id, t);
    }
  }
  return map;
}

function diffSets(label: string, aLabel: string, aIds: string[], bLabel: string, bIds: string[]) {
  const aSet = new Set(aIds);
  const bSet = new Set(bIds);
  const onlyA = aIds.filter((id) => !bSet.has(id));
  const onlyB = bIds.filter((id) => !aSet.has(id));

  console.log(`\n── ${label} ──`);
  console.log(`  ${aLabel}: ${aIds.length}  ${bLabel}: ${bIds.length}`);

  if (onlyA.length === 0 && onlyB.length === 0) {
    console.log(`  ✓ identical`);
  } else {
    if (onlyA.length > 0) {
      console.log(`  only in ${aLabel} (${onlyA.length}):`);
      for (const id of onlyA) console.log(`    ${id}`);
    }
    if (onlyB.length > 0) {
      console.log(`  only in ${bLabel} (${onlyB.length}):`);
      for (const id of onlyB) console.log(`    ${id}`);
    }
  }
}

function diffTasks(
  aLabel: string,
  aTasks: Map<string, TaskEntry>,
  bLabel: string,
  bTasks: Map<string, TaskEntry>
) {
  const onlyA = [...aTasks.keys()].filter((id) => !bTasks.has(id));
  const onlyB = [...bTasks.keys()].filter((id) => !aTasks.has(id));
  const shared = [...aTasks.keys()].filter((id) => bTasks.has(id));
  const stateMismatch = shared.filter((id) => {
    const a = aTasks.get(id)!;
    const b = bTasks.get(id)!;
    return a.stateId !== '?' && b.stateId !== '?' && a.stateId !== b.stateId;
  });

  console.log(`\n── Tasks ──`);
  console.log(`  ${aLabel}: ${aTasks.size}  ${bLabel}: ${bTasks.size}`);

  if (onlyA.length === 0 && onlyB.length === 0 && stateMismatch.length === 0) {
    console.log(`  ✓ identical`);
    return;
  }

  if (onlyA.length > 0) {
    console.log(`  only in ${aLabel} (${onlyA.length}):`);
    for (const id of onlyA) console.log(`    ${id}`);
  }
  if (onlyB.length > 0) {
    console.log(`  only in ${bLabel} (${onlyB.length}):`);
    for (const id of onlyB) console.log(`    ${id}`);
  }
  if (stateMismatch.length > 0) {
    console.log(`  state_id mismatch (${stateMismatch.length}):`);
    for (const id of stateMismatch) {
      const a = aTasks.get(id)!;
      const b = bTasks.get(id)!;
      console.log(`    ${id}  ${aLabel}=${a.stateId}  ${bLabel}=${b.stateId}`);
    }
  }
}

async function main() {
  const [, , file1, file2] = process.argv;
  if (!file1 || !file2) {
    console.error('Usage: compare-sync-manifests.ts <manifest1.json> <manifest2.json>');
    process.exit(1);
  }

  const [raw1, raw2] = await Promise.all([readFile(file1, 'utf-8'), readFile(file2, 'utf-8')]);
  const m1 = JSON.parse(raw1) as Manifest;
  const m2 = JSON.parse(raw2) as Manifest;

  const l1 = `${m1.platform} (v${m1.version})`;
  const l2 = `${m2.platform} (v${m2.version})`;

  console.log(`\nComparing sync manifests`);
  console.log(`  A: ${file1}`);
  console.log(`     ${l1}  sdId=${m1.sdId}  generatedAt=${new Date(m1.generatedAt).toISOString()}`);
  console.log(`  B: ${file2}`);
  console.log(`     ${l2}  sdId=${m2.sdId}  generatedAt=${new Date(m2.generatedAt).toISOString()}`);

  if (m1.sdId !== m2.sdId) {
    console.warn(`\n  ⚠️  SD IDs differ: ${m1.sdId} vs ${m2.sdId}`);
  }

  diffSets('Notes', l1, m1.notes, l2, m2.notes);
  diffTasks(l1, normalizeTasks(m1), l2, normalizeTasks(m2));
  diffSets('Folders', l1, m1.folders, l2, m2.folders);
  diffSets('Projects', l1, m1.projects, l2, m2.projects);
  diffSets('Virtual Folders', l1, m1.virtualFolders, l2, m2.virtualFolders);

  console.log('');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
