/**
 * Tests for SmartFolderDoc order functionality
 */

import { SmartFolderDoc } from '../smart-folder-doc';
import type { CreateSmartFolderInput } from '../../types/smart-folder-types';
import * as Y from 'yjs';

const SD_ID = 'test-sd-id';

function createInput(name: string): CreateSmartFolderInput {
  return {
    name,
    icon: 'folder' as const,
    sdId: SD_ID,
  };
}

describe('SmartFolderDoc order', () => {
  it('should set order to 0 when creating first folder', () => {
    const doc = SmartFolderDoc.create(SD_ID);
    const folder = doc.createFolder(createInput('First'));
    expect(folder.order).toBe(0);
  });

  it('should auto-increment order for subsequent folders', () => {
    const doc = SmartFolderDoc.create(SD_ID);
    const f1 = doc.createFolder(createInput('First'));
    const f2 = doc.createFolder(createInput('Second'));
    const f3 = doc.createFolder(createInput('Third'));
    expect(f1.order).toBe(0);
    expect(f2.order).toBe(1);
    expect(f3.order).toBe(2);
  });

  it('should default order to 0 for folders without order field (backward compat)', () => {
    const doc = SmartFolderDoc.create(SD_ID);
    // Create a folder directly in Y.Map without order field
    doc.doc.transact(() => {
      const folderMap = new Y.Map<unknown>();
      folderMap.set('id', 'legacy-folder');
      folderMap.set('name', 'Legacy');
      folderMap.set('icon', 'folder');
      folderMap.set('filter', '{}');
      folderMap.set('sort', '{}');
      folderMap.set('sdId', SD_ID);
      folderMap.set('created', Date.now());
      folderMap.set('modified', Date.now());
      folderMap.set('deleted', false);
      folderMap.set('itemPositions', new Y.Map<string>());
      // No order field
      doc.smartFolders.set('legacy-folder', folderMap);
    });

    const folder = doc.getFolder('legacy-folder');
    expect(folder).not.toBeNull();
    expect(folder!.order).toBe(0);
  });

  it('should reorder smart folders', () => {
    const doc = SmartFolderDoc.create(SD_ID);
    const f1 = doc.createFolder(createInput('First'));
    const f2 = doc.createFolder(createInput('Second'));
    const f3 = doc.createFolder(createInput('Third'));

    // Reorder: Third, First, Second
    doc.reorderSmartFolders([f3.id, f1.id, f2.id]);

    const updated1 = doc.getFolder(f1.id)!;
    const updated2 = doc.getFolder(f2.id)!;
    const updated3 = doc.getFolder(f3.id)!;

    expect(updated3.order).toBe(0);
    expect(updated1.order).toBe(1);
    expect(updated2.order).toBe(2);
  });

  it('should sync order between two docs', () => {
    const doc1 = SmartFolderDoc.create(SD_ID);
    const f1 = doc1.createFolder(createInput('First'));
    const f2 = doc1.createFolder(createInput('Second'));

    // Sync to doc2
    const doc2 = SmartFolderDoc.fromUpdate(SD_ID, doc1.encodeStateAsUpdate());

    // Reorder in doc1
    doc1.reorderSmartFolders([f2.id, f1.id]);

    // Sync update to doc2
    const update = Y.encodeStateAsUpdate(doc1.doc, Y.encodeStateVector(doc2.doc));
    doc2.applyUpdate(update);

    const synced1 = doc2.getFolder(f1.id)!;
    const synced2 = doc2.getFolder(f2.id)!;

    expect(synced2.order).toBe(0);
    expect(synced1.order).toBe(1);
  });
});
