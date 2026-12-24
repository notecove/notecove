/**
 * Deletion Discovery External Tests
 *
 * These tests manipulate SD files externally to verify the app's
 * deletion discovery mechanism works correctly.
 *
 * IMPORTANT: These tests are designed to run while the app is also running.
 * They manipulate files on disk that the app is watching.
 *
 * To run:
 *   1. Start the desktop app (or iOS simulator)
 *   2. Run: pnpm test -- --testPathPattern=deletion-discovery.external
 *   3. Observe the app's behavior
 *
 * The tests use a real SD path, so you need to configure it below.
 */

import { ExternalSDTestHarness } from './external-sd-test-harness';

// Configure this to point to your active SD
// For iOS simulator: ~/Library/Developer/CoreSimulator/.../Documents/...
// For macOS iCloud: ~/Library/Mobile Documents/iCloud~com~notecove~app/Documents/...
// For desktop local: wherever your SD is configured

const TEST_SD_PATH = process.env['TEST_SD_PATH'] || '';

// Skip tests if no SD path configured
const describeIfConfigured = TEST_SD_PATH ? describe : describe.skip;

describeIfConfigured('Deletion Discovery (External)', () => {
  let harness: ExternalSDTestHarness;

  beforeAll(() => {
    if (!TEST_SD_PATH) {
      console.warn('TEST_SD_PATH not set. Skipping external SD tests.');
      return;
    }
    harness = new ExternalSDTestHarness(TEST_SD_PATH, 'jest-test-instance', 'jest-test-profile');
  });

  describe('SD Harness Setup', () => {
    it('should connect to the SD', async () => {
      const info = await harness.getSDInfo();
      console.log('SD Info:', info);

      expect(info.exists).toBe(true);
    });

    it('should list current SD contents', async () => {
      const info = await harness.getSDInfo();

      console.log(`Notes on disk: ${info.notesCount}`);
      console.log(`Tasks on disk: ${info.tasksCount}`);
      console.log(`Deletion log entries: ${info.deletionEntries}`);

      // Just log, don't assert specific counts
      expect(info.exists).toBe(true);
    });
  });

  describe('Deletion Log Operations', () => {
    it('should write a deletion log entry', async () => {
      const testItemId = `test-item-${Date.now()}`;

      await harness.writeDeletionLogEntry({
        itemType: 'task',
        itemId: testItemId,
        timestamp: Date.now(),
        vectorClock: JSON.stringify({ 'jest-test-instance': 1 }),
      });

      const entries = await harness.listDeletionLogEntries();
      const found = entries.find((e) => e.itemId === testItemId);

      expect(found).toBeDefined();
      expect(found?.itemType).toBe('task');
    });

    it('should use convenience methods for task deletion', async () => {
      const testTaskId = `test-task-${Date.now()}`;

      await harness.recordTaskDeletion(testTaskId);

      const entries = await harness.listDeletionLogEntries();
      const found = entries.find((e) => e.itemId === testTaskId);

      expect(found).toBeDefined();
      expect(found?.itemType).toBe('task');
    });
  });

  describe('Simulated Deletion Scenarios', () => {
    // This test requires a real task ID that exists in the SD
    // Set via environment variable or skip
    const REAL_TASK_ID = process.env['TEST_TASK_ID'];

    const itIfTaskConfigured = REAL_TASK_ID ? it : it.skip;

    itIfTaskConfigured('should simulate external permanent deletion', async () => {
      if (!REAL_TASK_ID) return;

      console.log(`\n=== Testing deletion of task: ${REAL_TASK_ID} ===\n`);

      // Check if task exists
      const existsBefore = await harness.taskExistsOnDisk(REAL_TASK_ID);
      console.log(`Task exists before: ${existsBefore}`);

      if (!existsBefore) {
        console.log('Task does not exist on disk. Skipping deletion test.');
        return;
      }

      // Delete the task files
      await harness.deleteTaskFiles(REAL_TASK_ID);

      // Record the deletion
      await harness.recordTaskDeletion(REAL_TASK_ID);

      // Verify files are gone
      const existsAfter = await harness.taskExistsOnDisk(REAL_TASK_ID);
      console.log(`Task exists after: ${existsAfter}`);

      expect(existsAfter).toBe(false);

      console.log('\n=== Deletion simulated ===');
      console.log('The running app should now discover this deletion.');
      console.log('Trigger a sync to see the deletion applied.');
    });
  });
});

/**
 * Interactive test runner for manual testing
 *
 * This can be run directly to interactively test deletion discovery:
 *   npx ts-node src/test/deletion-discovery.external.test.ts <sd-path> <task-id>
 */
if (require.main === module) {
  const args = process.argv.slice(2);

  if (args.length < 1) {
    console.log('Interactive Deletion Discovery Test');
    console.log('');
    console.log('Usage:');
    console.log('  npx ts-node src/test/deletion-discovery.external.test.ts <sd-path> [task-id]');
    console.log('');
    console.log('Examples:');
    console.log('  # List SD info');
    console.log('  npx ts-node src/test/deletion-discovery.external.test.ts /path/to/sd');
    console.log('');
    console.log('  # Delete a specific task');
    console.log(
      '  npx ts-node src/test/deletion-discovery.external.test.ts /path/to/sd abc123taskid'
    );
    console.log('');
    process.exit(1);
  }

  const [sdPath, taskId] = args;

  (async () => {
    const harness = new ExternalSDTestHarness(sdPath!, 'interactive-test', 'interactive-profile');

    console.log('\n=== SD Information ===\n');
    const info = await harness.getSDInfo();
    console.log(JSON.stringify(info, null, 2));

    if (taskId) {
      console.log(`\n=== Deleting Task: ${taskId} ===\n`);

      const exists = await harness.taskExistsOnDisk(taskId);
      if (!exists) {
        console.log('Task does not exist on disk. Nothing to delete.');
        return;
      }

      console.log('Task exists. Deleting...');
      await harness.deleteTaskFiles(taskId);
      await harness.recordTaskDeletion(taskId);

      console.log('Deletion complete. The app should discover this on next sync.');
    } else {
      console.log('\nNo task ID provided. Use the info above to find a task to delete.');
      console.log('Then run again with the task ID to test deletion discovery.');
    }
  })().catch(console.error);
}
