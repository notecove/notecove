/**
 * iOS <-> Desktop Reference Sync E2E Tests
 *
 * Tests that desktop correctly discovers and imports reference CRDTs
 * written by a simulated iOS app.
 *
 * References use a per-item sharded CRDT at {SD}/references/{a}/{b}/{id}/logs/.
 * The iOS simulator writes .crdtlog files and activity log entries, then
 * we verify desktop picks them up via ActivitySync and populates the SQLite cache.
 */

import { test, expect } from './fixtures';
import { getFirstSdId, getReference, listReferences } from './cross-machine-sync-helpers';
import {
  simulateIOSCreateReference,
  writeReferenceCRDTLog,
  writeActivityLogEntry,
  createReferenceDoc,
  IOS_INSTANCE_ID,
} from './utils/ios-simulator';
import { waitForEditorReady, CRDT_SYNC_BARRIER } from './utils/e2e-wait-helpers';

test.setTimeout(120000);

function generateReferenceId(): string {
  return 'ref' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
}

test.describe('iOS -> Desktop Reference Sync', () => {
  test('iOS-created reference syncs to desktop', async ({ launchInstance, storageDir }) => {
    const { window } = await launchInstance({
      storageDir,
      env: { INSTANCE_ID: 'desktop-ref-test' },
    });

    await waitForEditorReady(window);

    const sdId = await getFirstSdId(window);
    const refId = generateReferenceId();

    // Simulate iOS writing a reference CRDT log + activity entry
    await simulateIOSCreateReference(storageDir, refId, {
      sdId,
      citekey: 'ios2024',
      title: 'iOS Created Reference',
      authors: ['iOS Author'],
      year: 2024,
      type: 'article',
      journal: 'iOS Journal',
      doi: '10.1234/ios.2024',
    });

    // Wait for ActivitySync to pick up the file and load the reference
    await expect(async () => {
      const ref = await getReference(window, refId);
      expect(ref).toBeTruthy();
      expect(ref!.citekey).toBe('ios2024');
      expect(ref!.title).toBe('iOS Created Reference');
      expect(ref!.year).toBe(2024);
      expect(ref!.doi).toBe('10.1234/ios.2024');
    }).toPass({ timeout: 30000 });

    // Verify authors array deserialized correctly
    const ref = await getReference(window, refId);
    const authors = JSON.parse(ref!.authorsJson) as string[];
    expect(authors).toContain('iOS Author');

    console.log('[iOS->Desktop] Reference creation synced');
  });

  test('iOS reference update syncs to desktop', async ({ launchInstance, storageDir }) => {
    const { window } = await launchInstance({
      storageDir,
      env: { INSTANCE_ID: 'desktop-ref-update-test' },
    });

    await waitForEditorReady(window);

    const sdId = await getFirstSdId(window);
    const refId = generateReferenceId();

    // iOS creates reference
    const doc = await simulateIOSCreateReference(storageDir, refId, {
      sdId,
      citekey: 'iosupdate2024',
      title: 'Original iOS Title',
      type: 'book',
    });

    // Wait for initial sync
    await expect(async () => {
      const ref = await getReference(window, refId);
      expect(ref).toBeTruthy();
      expect(ref!.title).toBe('Original iOS Title');
    }).toPass({ timeout: 30000 });

    // iOS updates the title — write a second CRDT log with the updated state
    const metadata = doc.getMap('metadata');
    doc.transact(() => {
      metadata.set('title', 'Updated iOS Title');
      metadata.set('abstract', 'Added by iOS update');
      metadata.set('modified', Date.now());
    }, 'user');

    await writeReferenceCRDTLog(storageDir, refId, doc, 2);
    await writeActivityLogEntry(storageDir, 'reference', refId, 2);

    // Desktop should see the update
    await expect(async () => {
      const ref = await getReference(window, refId);
      expect(ref!.title).toBe('Updated iOS Title');
      expect(ref!.abstract).toBe('Added by iOS update');
    }).toPass({ timeout: 30000 });

    console.log('[iOS->Desktop] Reference update synced');
  });

  test('iOS soft-delete syncs to desktop', async ({ launchInstance, storageDir }) => {
    const { window } = await launchInstance({
      storageDir,
      env: { INSTANCE_ID: 'desktop-ref-delete-test' },
    });

    await waitForEditorReady(window);

    const sdId = await getFirstSdId(window);
    const refId = generateReferenceId();

    // iOS creates reference
    const doc = await simulateIOSCreateReference(storageDir, refId, {
      sdId,
      citekey: 'iosdelete2024',
      title: 'Will Be iOS Deleted',
      type: 'misc',
    });

    await expect(async () => {
      const list = await listReferences(window, sdId);
      expect(list.find((r) => r.id === refId)).toBeTruthy();
    }).toPass({ timeout: 30000 });

    // iOS soft-deletes the reference
    const metadata = doc.getMap('metadata');
    doc.transact(() => {
      metadata.set('deleted', true);
      metadata.set('modified', Date.now());
    }, 'user');

    await writeReferenceCRDTLog(storageDir, refId, doc, 2);
    await writeActivityLogEntry(storageDir, 'reference', refId, 2);

    // Desktop should see the deletion
    await expect(async () => {
      const list = await listReferences(window, sdId);
      const found = list.find((r) => r.id === refId);
      expect(!found || found.deleted).toBe(true);
    }).toPass({ timeout: 30000 });

    console.log('[iOS->Desktop] Reference soft-delete synced');
  });

  test('multiple iOS-created references all sync to desktop', async ({
    launchInstance,
    storageDir,
  }) => {
    const { window } = await launchInstance({
      storageDir,
      env: { INSTANCE_ID: 'desktop-ref-multi-test' },
    });

    await waitForEditorReady(window);

    const sdId = await getFirstSdId(window);

    const refs = [
      {
        id: generateReferenceId(),
        citekey: 'multi01',
        title: 'Multi Reference 1',
        type: 'article' as const,
      },
      {
        id: generateReferenceId(),
        citekey: 'multi02',
        title: 'Multi Reference 2',
        type: 'book' as const,
      },
      {
        id: generateReferenceId(),
        citekey: 'multi03',
        title: 'Multi Reference 3',
        type: 'inproceedings' as const,
      },
    ];

    // Write all three from iOS in quick succession
    for (const ref of refs) {
      await simulateIOSCreateReference(storageDir, ref.id, {
        sdId,
        citekey: ref.citekey,
        title: ref.title,
        type: ref.type,
      });
      // Small gap to avoid same-timestamp filenames
      await new Promise((r) => setTimeout(r, 50));
    }

    // All three should appear on desktop
    await expect(async () => {
      const list = await listReferences(window, sdId);
      for (const ref of refs) {
        const found = list.find((r) => r.id === ref.id);
        expect(found).toBeTruthy();
        expect(found!.citekey).toBe(ref.citekey);
      }
    }).toPass({ timeout: 30000 });

    console.log('[iOS->Desktop] Multiple iOS references all synced');
  });
});

test.describe('Desktop -> iOS Reference Sync', () => {
  test('desktop-created reference produces correctly sharded CRDT files for iOS', async ({
    launchInstance,
    storageDir,
  }) => {
    const { window } = await launchInstance({
      storageDir,
      env: { INSTANCE_ID: 'desktop-to-ios-ref-test' },
    });

    await waitForEditorReady(window);

    const sdId = await getFirstSdId(window);
    const refId = generateReferenceId();

    // Create a reference from desktop
    const result = await window.evaluate(
      async ({ sdId, refId }) => {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const api = window as any;
        return api.electronAPI.reference.create(sdId, {
          id: refId,
          sdId,
          citekey: 'desktop2024',
          title: 'Desktop Reference',
          authors: ['Desktop Author'],
          year: 2024,
          abstract: 'Created on desktop',
          journal: 'Desktop Journal',
          doi: '10.1234/desktop.2024',
          url: '',
          type: 'article',
          tags: [],
          sourceFile: '',
        });
      },
      { sdId, refId }
    );

    expect(result).toBeTruthy();

    // eslint-disable-next-line playwright/no-wait-for-timeout -- CRDT write flush; no observable signal
    await window.waitForTimeout(CRDT_SYNC_BARRIER);

    // Verify the sharded CRDT files exist at the expected path for iOS to read
    const { existsSync, readdirSync } = await import('fs');
    const { join } = await import('path');

    const first = refId.charAt(0).toLowerCase();
    const second = refId.charAt(1).toLowerCase();
    const refDir = join(storageDir, 'references', first, second, refId, 'logs');

    expect(existsSync(refDir)).toBe(true);

    const logFiles = readdirSync(refDir).filter((f) => f.endsWith('.crdtlog'));
    expect(logFiles.length).toBeGreaterThan(0);
    console.log(`[Desktop->iOS] Found ${logFiles.length} .crdtlog file(s) in ${refDir}`);

    // Verify the activity log has an entry for this reference
    const activityDir = join(storageDir, 'activity');
    expect(existsSync(activityDir)).toBe(true);

    const activityFiles = readdirSync(activityDir).filter((f) => f.endsWith('.log'));
    expect(activityFiles.length).toBeGreaterThan(0);

    // Read all activity log lines and verify our reference has an entry
    const { readFileSync } = await import('fs');
    let foundActivityEntry = false;
    for (const file of activityFiles) {
      const content = readFileSync(join(activityDir, file), 'utf-8');
      if (content.includes(`reference|${refId}|`)) {
        foundActivityEntry = true;
        break;
      }
    }
    expect(foundActivityEntry).toBe(true);

    console.log('[Desktop->iOS] CRDT files present and activity log entry written');
  });
});
