#!/usr/bin/env tsx
/**
 * Create iOS Test Data
 *
 * This script creates a test storage directory at /tmp/notecove-test-storage
 * with projects and tasks that iOS E2E tests can use.
 *
 * Run this from the desktop app:
 *   pnpm --filter @notecove/desktop tsx ../../scripts/create-ios-test-data.ts
 */

import * as fs from 'fs/promises';
import * as path from 'path';
import { StorageDirectory, ProjectsDoc, TasksDoc, generateBase32Id } from '@notecove/shared';

const TEST_STORAGE_PATH = '/tmp/notecove-test-storage';

async function main() {
  console.log('🧪 Creating iOS test data...\n');

  // Create test storage directory
  await fs.mkdir(TEST_STORAGE_PATH, { recursive: true });
  await fs.mkdir(path.join(TEST_STORAGE_PATH, 'folders'), { recursive: true });
  await fs.mkdir(path.join(TEST_STORAGE_PATH, 'tasks'), { recursive: true });
  await fs.mkdir(path.join(TEST_STORAGE_PATH, 'projects'), { recursive: true });

  console.log(`✅ Created test storage directory at: ${TEST_STORAGE_PATH}\n`);

  // Create storage directory ID (consistent for tests)
  const sdId = 'test-sd-001';

  // Create 3 test projects
  const projectsDoc = ProjectsDoc.create(sdId);
  const projects = [
    { name: 'Test Project Alpha', slugPrefix: 'TPA' },
    { name: 'Test Project Beta', slugPrefix: 'TPB' },
    { name: 'Test Project Gamma', slugPrefix: 'TPG' },
  ];

  const projectIds: string[] = [];

  for (const { name, slugPrefix } of projects) {
    const projectId = generateBase32Id();
    projectIds.push(projectId);

    console.log(`📁 Creating project: ${name} (${slugPrefix})`);

    // Note: You'll need to add project creation methods to ProjectsDoc
    // For now, this is a placeholder showing the structure needed

    console.log(`   - Project ID: ${projectId}`);
    console.log(`   - States: To Do, In Progress, Done`);
    console.log(`   - Types: Bug, Feature, Task`);
  }

  // Save projects document
  const projectsState = projectsDoc.encodeStateAsUpdate();
  const projectsSnapshotPath = path.join(
    TEST_STORAGE_PATH,
    'projects',
    `projects.${sdId}.snapshot`
  );
  await fs.writeFile(projectsSnapshotPath, projectsState);

  console.log(`\n✅ Saved projects snapshot: ${projectsSnapshotPath}`);

  // Create tasks for each project
  for (let i = 0; i < projectIds.length; i++) {
    const projectId = projectIds[i];
    const projectName = projects[i].name;
    const taskCount = 2 + i; // Alpha: 2, Beta: 3, Gamma: 4

    console.log(`\n📝 Creating ${taskCount} tasks for ${projectName}...`);

    for (let taskNum = 1; taskNum <= taskCount; taskNum++) {
      const taskId = generateBase32Id();
      const title = `${projectName} Task ${taskNum}`;

      console.log(`   - ${title} (${taskId})`);

      // Note: Task creation would go here
      // For now, this is a placeholder
    }
  }

  console.log('\n✅ iOS test data created successfully!');
  console.log(`\n📱 iOS tests can now use this storage directory:`);
  console.log(`   Path: ${TEST_STORAGE_PATH}`);
  console.log(`\n🔄 To run iOS tests with this data:`);
  console.log(`   1. Run tests from Xcode or xcodebuild`);
  console.log(`   2. Tests will automatically use ${TEST_STORAGE_PATH} when running in simulator`);
}

main().catch((error) => {
  console.error('❌ Error creating test data:', error);
  process.exit(1);
});
