/**
 * CLI Test Data Generator
 *
 * Creates sample notes, folders, and tasks for testing CLI commands during development.
 *
 * Usage:
 *   pnpm tsx scripts/cli-test-data.ts create
 *   pnpm tsx scripts/cli-test-data.ts reset
 */

import { NoteDoc } from '@notecove/shared/crdt/note-doc';
import * as Y from 'yjs';
import { v4 as uuidv4 } from 'uuid';

// This would need to be connected to the actual database and storage
// For now, this is a template showing the structure

interface TestDataConfig {
  sdId: string;
  folderId: string | null;
}

export async function createTestNotes(config: TestDataConfig) {
  console.log('Creating test notes...');

  const notes = [
    {
      title: 'Short Note',
      content: 'This is a short note for testing.',
    },
    {
      title: 'Medium Note',
      content: `# Medium Note

This is a medium-length note for testing CLI commands.

## Section 1

Some content here with **bold** and *italic* text.

## Section 2

More content with a [link](https://example.com).

- Bullet point 1
- Bullet point 2
- Bullet point 3`,
    },
    {
      title: 'Long Note',
      content: `# Long Note

${Array.from({ length: 50 })
  .map(
    (_, i) =>
      `## Section ${i + 1}\n\nThis is section ${i + 1} with some sample content. Lorem ipsum dolor sit amet, consectetur adipiscing elit. Integer nec odio. Praesent libero. Sed cursus ante dapibus diam.`
  )
  .join('\n\n')}`,
    },
    {
      title: 'Note with Code Blocks',
      content: `# Code Examples

\`\`\`typescript
function hello(name: string) {
  console.log(\`Hello, \${name}!\`);
}
\`\`\`

\`\`\`python
def hello(name):
    print(f"Hello, {name}!")
\`\`\``,
    },
    {
      title: 'Note with Special Characters',
      content: 'Testing special chars: <>&"\'`~!@#$%^&*()[]{}',
    },
  ];

  for (const note of notes) {
    console.log(`  - Creating: ${note.title}`);
    // TODO: Actually create notes via note repository
    // const noteId = await createNote(config.sdId, config.folderId, note.title, note.content);
  }

  console.log(`Created ${notes.length} test notes`);
}

export async function createTestFolders(config: TestDataConfig) {
  console.log('Creating test folders...');

  const folders = [
    { name: 'Projects', children: ['Active', 'Archive'] },
    { name: 'Personal', children: ['Journal', 'Ideas'] },
    {
      name: 'Work',
      children: ['Meetings', 'Documents', 'Planning'],
    },
    { name: 'Reference', children: [] },
  ];

  for (const folder of folders) {
    console.log(`  - Creating: ${folder.name}`);
    // TODO: Create folder via folder repository
    // const folderId = await createFolder(config.sdId, null, folder.name);

    for (const child of folder.children) {
      console.log(`    - Creating: ${child}`);
      // TODO: Create child folder
      // await createFolder(config.sdId, folderId, child);
    }
  }

  console.log(`Created ${folders.length} top-level folders`);
}

export async function createTestTasks(config: TestDataConfig) {
  console.log('Creating test tasks...');

  const tasks = [
    {
      title: 'Implement user authentication',
      state: 'In Progress',
      priority: 5,
      type: 'Feature',
    },
    {
      title: 'Fix login bug',
      state: 'To Do',
      priority: 4,
      type: 'Bug',
    },
    {
      title: 'Update documentation',
      state: 'To Do',
      priority: 2,
      type: 'Chore',
    },
    {
      title: 'Completed task',
      state: 'Done',
      priority: 3,
      type: 'Feature',
    },
  ];

  for (const task of tasks) {
    console.log(`  - Creating: ${task.title}`);
    // TODO: Create task via task repository
  }

  console.log(`Created ${tasks.length} test tasks`);
}

export async function resetTestEnvironment() {
  console.log('Resetting test environment...');
  console.log('WARNING: This will delete test data!');

  // TODO: Implement cleanup
  // - Delete test notes
  // - Delete test folders
  // - Delete test tasks

  console.log('Test environment reset complete');
}

// CLI interface
const command = process.argv[2];

if (command === 'create') {
  console.log('Creating test data...\n');

  // TODO: Get actual SD ID from config or parameter
  const config: TestDataConfig = {
    sdId: 'test-sd-id',
    folderId: null,
  };

  (async () => {
    await createTestFolders(config);
    await createTestNotes(config);
    await createTestTasks(config);
    console.log('\nTest data creation complete!');
  })();
} else if (command === 'reset') {
  console.log('Resetting test environment...\n');
  (async () => {
    await resetTestEnvironment();
    console.log('\nReset complete!');
  })();
} else {
  console.log('Usage:');
  console.log('  pnpm tsx scripts/cli-test-data.ts create   # Create test data');
  console.log('  pnpm tsx scripts/cli-test-data.ts reset    # Reset test environment');
}
