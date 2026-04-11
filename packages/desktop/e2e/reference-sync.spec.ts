/**
 * Reference Sync E2E Tests
 *
 * Tests reference CRDT sync across multiple desktop instances.
 * References use a per-item sharded CRDT at {SD}/references/{a}/{b}/{id}/logs/.
 *
 * - Cross-instance CRUD per field (title, citekey, authors, year, doi, deleted)
 * - Restart persistence
 * - Concurrent edits converge (CRDT merge)
 */

import { test, expect } from './fixtures';
import { mkdtempSync, rmSync } from 'fs';
import { join } from 'path';
import { tmpdir } from 'os';
import {
  getFirstSdId,
  createReference,
  getReference,
  listReferences,
  updateReference,
  deleteReference,
  getReferenceByCitekey,
} from './cross-machine-sync-helpers';
import { restartApp } from './utils/multi-instance-helpers';
import { waitForEditorReady } from './utils/e2e-wait-helpers';

function generateReferenceId(): string {
  return 'ref' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
}

// ==================== Cross-Instance Per-Field Sync ====================

test.describe.serial('reference cross-instance sync', () => {
  test.setTimeout(300000);

  test('create: reference on A → appears on B', async ({ launchInstance }) => {
    const sharedStorageDir = mkdtempSync(join(tmpdir(), 'notecove-ref-sync-'));
    try {
      const inst1 = await launchInstance({ name: 'ref-sync-01', storageDir: sharedStorageDir });
      const inst2 = await launchInstance({ name: 'ref-sync-02', storageDir: sharedStorageDir });
      await waitForEditorReady(inst1.window, { timeout: 30000 });
      await waitForEditorReady(inst2.window, { timeout: 30000 });

      const sdId = await getFirstSdId(inst1.window);
      const refId = generateReferenceId();

      await createReference(inst1.window, refId, {
        sdId,
        citekey: 'smith2024',
        title: 'Test Reference',
        authors: ['Alice Smith'],
        year: 2024,
        type: 'article',
      });

      await expect(async () => {
        const ref = await getReference(inst2.window, refId);
        expect(ref).toBeTruthy();
        expect(ref!.citekey).toBe('smith2024');
        expect(ref!.title).toBe('Test Reference');
        expect(JSON.parse(ref!.authorsJson)).toContain('Alice Smith');
        expect(ref!.year).toBe(2024);
      }).toPass({ timeout: 30000 });

      console.log('[Ref Sync] create synced to B');
    } finally {
      rmSync(sharedStorageDir, { recursive: true, force: true });
    }
  });

  test('title: update on A → B sees new title', async ({ launchInstance }) => {
    const sharedStorageDir = mkdtempSync(join(tmpdir(), 'notecove-ref-sync-'));
    try {
      const inst1 = await launchInstance({ name: 'ref-sync-01', storageDir: sharedStorageDir });
      const inst2 = await launchInstance({ name: 'ref-sync-02', storageDir: sharedStorageDir });
      await waitForEditorReady(inst1.window, { timeout: 30000 });
      await waitForEditorReady(inst2.window, { timeout: 30000 });

      const sdId = await getFirstSdId(inst1.window);
      const refId = generateReferenceId();

      await createReference(inst1.window, refId, {
        sdId,
        citekey: 'jones2023',
        title: 'Old Title',
        type: 'article',
      });

      await expect(async () => {
        expect(await getReference(inst2.window, refId)).toBeTruthy();
      }).toPass({ timeout: 30000 });

      await updateReference(inst1.window, sdId, refId, { title: 'New Title' });

      await expect(async () => {
        const ref = await getReference(inst2.window, refId);
        expect(ref!.title).toBe('New Title');
      }).toPass({ timeout: 30000 });

      console.log('[Ref Sync] title update synced to B');
    } finally {
      rmSync(sharedStorageDir, { recursive: true, force: true });
    }
  });

  test('citekey: update on A → B sees new citekey and getByCitekey works', async ({
    launchInstance,
  }) => {
    const sharedStorageDir = mkdtempSync(join(tmpdir(), 'notecove-ref-sync-'));
    try {
      const inst1 = await launchInstance({ name: 'ref-sync-01', storageDir: sharedStorageDir });
      const inst2 = await launchInstance({ name: 'ref-sync-02', storageDir: sharedStorageDir });
      await waitForEditorReady(inst1.window, { timeout: 30000 });
      await waitForEditorReady(inst2.window, { timeout: 30000 });

      const sdId = await getFirstSdId(inst1.window);
      const refId = generateReferenceId();

      await createReference(inst1.window, refId, {
        sdId,
        citekey: 'oldkey2020',
        title: 'A Renaming Reference',
        type: 'book',
      });

      await expect(async () => {
        expect(await getReference(inst2.window, refId)).toBeTruthy();
      }).toPass({ timeout: 30000 });

      await updateReference(inst1.window, sdId, refId, { citekey: 'newkey2024' });

      await expect(async () => {
        const ref = await getReferenceByCitekey(inst2.window, sdId, 'newkey2024');
        expect(ref).toBeTruthy();
        expect(ref!.id).toBe(refId);
      }).toPass({ timeout: 30000 });

      console.log('[Ref Sync] citekey update synced to B');
    } finally {
      rmSync(sharedStorageDir, { recursive: true, force: true });
    }
  });

  test('authors: update on A → B sees updated authors array', async ({ launchInstance }) => {
    const sharedStorageDir = mkdtempSync(join(tmpdir(), 'notecove-ref-sync-'));
    try {
      const inst1 = await launchInstance({ name: 'ref-sync-01', storageDir: sharedStorageDir });
      const inst2 = await launchInstance({ name: 'ref-sync-02', storageDir: sharedStorageDir });
      await waitForEditorReady(inst1.window, { timeout: 30000 });
      await waitForEditorReady(inst2.window, { timeout: 30000 });

      const sdId = await getFirstSdId(inst1.window);
      const refId = generateReferenceId();

      await createReference(inst1.window, refId, {
        sdId,
        citekey: 'multi2024',
        title: 'Multi-Author Paper',
        authors: ['Alice Smith'],
        type: 'article',
      });

      await expect(async () => {
        expect(await getReference(inst2.window, refId)).toBeTruthy();
      }).toPass({ timeout: 30000 });

      await updateReference(inst1.window, sdId, refId, {
        authors: ['Alice Smith', 'Bob Jones', 'Carol Wu'],
      });

      await expect(async () => {
        const ref = await getReference(inst2.window, refId);
        const authors = JSON.parse(ref!.authorsJson) as string[];
        expect(authors).toHaveLength(3);
        expect(authors).toContain('Bob Jones');
      }).toPass({ timeout: 30000 });

      console.log('[Ref Sync] authors update synced to B');
    } finally {
      rmSync(sharedStorageDir, { recursive: true, force: true });
    }
  });

  test('doi: update on A → B sees new DOI', async ({ launchInstance }) => {
    const sharedStorageDir = mkdtempSync(join(tmpdir(), 'notecove-ref-sync-'));
    try {
      const inst1 = await launchInstance({ name: 'ref-sync-01', storageDir: sharedStorageDir });
      const inst2 = await launchInstance({ name: 'ref-sync-02', storageDir: sharedStorageDir });
      await waitForEditorReady(inst1.window, { timeout: 30000 });
      await waitForEditorReady(inst2.window, { timeout: 30000 });

      const sdId = await getFirstSdId(inst1.window);
      const refId = generateReferenceId();

      await createReference(inst1.window, refId, {
        sdId,
        citekey: 'doi2024',
        title: 'DOI Update Test',
        type: 'article',
      });

      await expect(async () => {
        expect(await getReference(inst2.window, refId)).toBeTruthy();
      }).toPass({ timeout: 30000 });

      await updateReference(inst1.window, sdId, refId, { doi: '10.1234/test.doi' });

      await expect(async () => {
        const ref = await getReference(inst2.window, refId);
        expect(ref!.doi).toBe('10.1234/test.doi');
      }).toPass({ timeout: 30000 });

      console.log('[Ref Sync] doi update synced to B');
    } finally {
      rmSync(sharedStorageDir, { recursive: true, force: true });
    }
  });

  test('deleted: delete on A → disappears from B list', async ({ launchInstance }) => {
    const sharedStorageDir = mkdtempSync(join(tmpdir(), 'notecove-ref-sync-'));
    try {
      const inst1 = await launchInstance({ name: 'ref-sync-01', storageDir: sharedStorageDir });
      const inst2 = await launchInstance({ name: 'ref-sync-02', storageDir: sharedStorageDir });
      await waitForEditorReady(inst1.window, { timeout: 30000 });
      await waitForEditorReady(inst2.window, { timeout: 30000 });

      const sdId = await getFirstSdId(inst1.window);
      const refId = generateReferenceId();

      await createReference(inst1.window, refId, {
        sdId,
        citekey: 'delete2024',
        title: 'To Be Deleted',
        type: 'misc',
      });

      await expect(async () => {
        const list = await listReferences(inst2.window, sdId);
        expect(list.find((r) => r.id === refId)).toBeTruthy();
      }).toPass({ timeout: 30000 });

      await deleteReference(inst1.window, sdId, refId);

      await expect(async () => {
        const list = await listReferences(inst2.window, sdId);
        const found = list.find((r) => r.id === refId);
        expect(!found || found.deleted).toBe(true);
      }).toPass({ timeout: 30000 });

      console.log('[Ref Sync] delete synced to B');
    } finally {
      rmSync(sharedStorageDir, { recursive: true, force: true });
    }
  });

  test('concurrent edits: both instances update different fields → CRDT merges', async ({
    launchInstance,
  }) => {
    const sharedStorageDir = mkdtempSync(join(tmpdir(), 'notecove-ref-sync-'));
    try {
      const inst1 = await launchInstance({ name: 'ref-sync-01', storageDir: sharedStorageDir });
      const inst2 = await launchInstance({ name: 'ref-sync-02', storageDir: sharedStorageDir });
      await waitForEditorReady(inst1.window, { timeout: 30000 });
      await waitForEditorReady(inst2.window, { timeout: 30000 });

      const sdId = await getFirstSdId(inst1.window);
      const refId = generateReferenceId();

      await createReference(inst1.window, refId, {
        sdId,
        citekey: 'concurrent2024',
        title: 'Initial Title',
        abstract: 'Initial Abstract',
        type: 'article',
      });

      // Wait for both instances to have the reference
      await expect(async () => {
        expect(await getReference(inst1.window, refId)).toBeTruthy();
        expect(await getReference(inst2.window, refId)).toBeTruthy();
      }).toPass({ timeout: 30000 });

      // Concurrent edits: A updates title, B updates abstract
      await Promise.all([
        updateReference(inst1.window, sdId, refId, { title: 'Title from A' }),
        updateReference(inst2.window, sdId, refId, { abstract: 'Abstract from B' }),
      ]);

      // Both instances should eventually converge with both fields updated
      await expect(async () => {
        const refOnA = await getReference(inst1.window, refId);
        expect(refOnA!.title).toBe('Title from A');
        expect(refOnA!.abstract).toBe('Abstract from B');
      }).toPass({ timeout: 30000 });

      await expect(async () => {
        const refOnB = await getReference(inst2.window, refId);
        expect(refOnB!.title).toBe('Title from A');
        expect(refOnB!.abstract).toBe('Abstract from B');
      }).toPass({ timeout: 30000 });

      console.log('[Ref Sync] concurrent edits converged on both instances');
    } finally {
      rmSync(sharedStorageDir, { recursive: true, force: true });
    }
  });
});

// ==================== Restart Persistence ====================

test.describe.serial('reference restart persistence', () => {
  test.setTimeout(300000);

  test('create reference → restart → still retrievable', async ({ launchInstance }) => {
    const sharedStorageDir = mkdtempSync(join(tmpdir(), 'notecove-ref-restart-'));
    try {
      const inst = await launchInstance({ name: 'ref-restart-test', storageDir: sharedStorageDir });
      await waitForEditorReady(inst.window, { timeout: 30000 });

      const sdId = await getFirstSdId(inst.window);
      const refId = generateReferenceId();

      await createReference(inst.window, refId, {
        sdId,
        citekey: 'persist2024',
        title: 'Persisted Reference',
        authors: ['Drew Author'],
        year: 2024,
        doi: '10.9999/persist',
        type: 'article',
      });

      const launchEnv = () => ({
        NODE_ENV: 'test',
        TEST_STORAGE_DIR: sharedStorageDir,
        INSTANCE_ID: 'ref-restart-test',
      });

      const restarted = await restartApp(inst.app, inst.userDataDir, launchEnv());

      const ref = await getReference(restarted.window, refId);
      expect(ref).toBeTruthy();
      expect(ref!.citekey).toBe('persist2024');
      expect(ref!.title).toBe('Persisted Reference');
      expect(ref!.doi).toBe('10.9999/persist');
      expect(ref!.year).toBe(2024);

      console.log('[Ref Restart] reference persists after restart');
    } finally {
      rmSync(sharedStorageDir, { recursive: true, force: true });
    }
  });

  test('create + update → restart → updated fields persist', async ({ launchInstance }) => {
    const sharedStorageDir = mkdtempSync(join(tmpdir(), 'notecove-ref-restart-'));
    try {
      const inst = await launchInstance({ name: 'ref-restart-test', storageDir: sharedStorageDir });
      await waitForEditorReady(inst.window, { timeout: 30000 });

      const sdId = await getFirstSdId(inst.window);
      const refId = generateReferenceId();

      await createReference(inst.window, refId, {
        sdId,
        citekey: 'update2024',
        title: 'Original Title',
        type: 'article',
      });

      await updateReference(inst.window, sdId, refId, {
        title: 'Updated Title',
        abstract: 'Updated abstract text',
        journal: 'Nature',
        year: 2025,
      });

      const launchEnv = () => ({
        NODE_ENV: 'test',
        TEST_STORAGE_DIR: sharedStorageDir,
        INSTANCE_ID: 'ref-restart-test',
      });

      const restarted = await restartApp(inst.app, inst.userDataDir, launchEnv());

      const ref = await getReference(restarted.window, refId);
      expect(ref!.title).toBe('Updated Title');
      expect(ref!.abstract).toBe('Updated abstract text');
      expect(ref!.journal).toBe('Nature');
      expect(ref!.year).toBe(2025);

      console.log('[Ref Restart] updated fields persist after restart');
    } finally {
      rmSync(sharedStorageDir, { recursive: true, force: true });
    }
  });

  test('delete reference → restart → not in list', async ({ launchInstance }) => {
    const sharedStorageDir = mkdtempSync(join(tmpdir(), 'notecove-ref-restart-'));
    try {
      const inst = await launchInstance({ name: 'ref-restart-test', storageDir: sharedStorageDir });
      await waitForEditorReady(inst.window, { timeout: 30000 });

      const sdId = await getFirstSdId(inst.window);
      const refId = generateReferenceId();

      await createReference(inst.window, refId, {
        sdId,
        citekey: 'deletepersist2024',
        title: 'Will Be Deleted',
        type: 'misc',
      });

      await deleteReference(inst.window, sdId, refId);

      const launchEnv = () => ({
        NODE_ENV: 'test',
        TEST_STORAGE_DIR: sharedStorageDir,
        INSTANCE_ID: 'ref-restart-test',
      });

      const restarted = await restartApp(inst.app, inst.userDataDir, launchEnv());

      const list = await listReferences(restarted.window, sdId);
      const found = list.find((r) => r.id === refId);
      expect(!found || found.deleted).toBe(true);

      console.log('[Ref Restart] deletion persists after restart');
    } finally {
      rmSync(sharedStorageDir, { recursive: true, force: true });
    }
  });
});
