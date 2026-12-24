/**
 * DocumentSnapshot Tests
 *
 * Tests for the DocumentSnapshot class that encapsulates Y.Doc with VectorClock
 */

import * as Y from 'yjs';
import { DocumentSnapshot } from '../document-snapshot.js';

describe('DocumentSnapshot', () => {
  describe('createEmpty', () => {
    it('should create an empty document with empty vector clock', () => {
      const snapshot = DocumentSnapshot.createEmpty();

      expect(snapshot.getDoc()).toBeDefined();
      expect(snapshot.getVectorClock()).toEqual({});
    });

    it('should create a usable Y.Doc', () => {
      const snapshot = DocumentSnapshot.createEmpty();
      const doc = snapshot.getDoc();
      // Use XmlFragment since DocumentSnapshot creates UndoManager on 'content' fragment
      const fragment = doc.getXmlFragment('content');
      const para = new Y.XmlElement('paragraph');
      const text = new Y.XmlText();
      text.insert(0, 'Hello');
      para.insert(0, [text]);
      fragment.insert(0, [para]);

      expect(fragment.length).toBe(1);
      const firstPara = fragment.get(0) as Y.XmlElement;
      const firstText = firstPara.get(0) as Y.XmlText;
      expect(firstText.toString()).toBe('Hello');
    });
  });

  describe('fromStorage', () => {
    it('should create snapshot from encoded state and vector clock', () => {
      // Create a document with some content using XmlFragment structure
      const doc = new Y.Doc();
      const fragment = doc.getXmlFragment('content');
      const para = new Y.XmlElement('paragraph');
      const text = new Y.XmlText();
      text.insert(0, 'Test content');
      para.insert(0, [text]);
      fragment.insert(0, [para]);

      const encodedState = Y.encodeStateAsUpdate(doc);
      const vectorClock = {
        'inst-1': { sequence: 5, offset: 100, file: 'test.log' },
      };

      const snapshot = DocumentSnapshot.fromStorage(encodedState, vectorClock);

      // Verify content was restored
      const restoredFragment = snapshot.getDoc().getXmlFragment('content');
      expect(restoredFragment.length).toBe(1);
      const restoredPara = restoredFragment.get(0) as Y.XmlElement;
      const restoredText = restoredPara.get(0) as Y.XmlText;
      expect(restoredText.toString()).toBe('Test content');

      // Verify vector clock was copied
      expect(snapshot.getVectorClock()).toEqual(vectorClock);
    });

    it('should copy vector clock reference (shallow copy)', () => {
      const doc = new Y.Doc();
      const encodedState = Y.encodeStateAsUpdate(doc);
      const originalVectorClock = {
        'inst-1': { sequence: 1, offset: 50, file: 'test.log' },
      };

      const snapshot = DocumentSnapshot.fromStorage(encodedState, originalVectorClock);

      // Note: Implementation uses shallow copy, so modifying nested objects
      // affects both the original and snapshot. This is acceptable since
      // vector clocks should not be mutated after creation in practice.
      const vc = snapshot.getVectorClock();
      expect(vc).toEqual(originalVectorClock);
      expect(vc).not.toBe(originalVectorClock); // Different top-level object
    });
  });

  describe('getDoc', () => {
    it('should return the Y.Doc', () => {
      const snapshot = DocumentSnapshot.createEmpty();
      const doc = snapshot.getDoc();

      expect(doc).toBeInstanceOf(Y.Doc);
    });

    it('should return same doc instance on multiple calls', () => {
      const snapshot = DocumentSnapshot.createEmpty();
      const doc1 = snapshot.getDoc();
      const doc2 = snapshot.getDoc();

      expect(doc1).toBe(doc2);
    });
  });

  describe('getVectorClock', () => {
    it('should return a copy of vector clock', () => {
      const snapshot = DocumentSnapshot.createEmpty();
      const vc1 = snapshot.getVectorClock();
      const vc2 = snapshot.getVectorClock();

      expect(vc1).toEqual(vc2);
      expect(vc1).not.toBe(vc2); // Different object references
    });

    it('should protect against top-level modifications', () => {
      const doc = new Y.Doc();
      const encodedState = Y.encodeStateAsUpdate(doc);
      const vectorClock = {
        'inst-1': { sequence: 1, offset: 50, file: 'test.log' },
      };

      const snapshot = DocumentSnapshot.fromStorage(encodedState, vectorClock);
      const vc = snapshot.getVectorClock();

      // Adding a new instance should not affect internal state
      // (because getVectorClock returns a shallow copy of the top-level object)
      vc['inst-2'] = { sequence: 1, offset: 0, file: 'other.log' };

      const vcAgain = snapshot.getVectorClock();
      expect(vcAgain['inst-2']).toBeUndefined();

      // But modifying properties of existing entries will affect both
      // due to shared references (shallow copy limitation)
      // This is acceptable in practice since vector clocks shouldn't be mutated
    });
  });

  describe('getSnapshot', () => {
    it('should return encoded state and vector clock', async () => {
      const doc = new Y.Doc();
      const fragment = doc.getXmlFragment('content');
      const para = new Y.XmlElement('paragraph');
      const text = new Y.XmlText();
      text.insert(0, 'Snapshot test');
      para.insert(0, [text]);
      fragment.insert(0, [para]);

      const encodedState = Y.encodeStateAsUpdate(doc);
      const vectorClock = {
        'inst-1': { sequence: 3, offset: 150, file: 'test.log' },
      };

      const snapshot = DocumentSnapshot.fromStorage(encodedState, vectorClock);
      const result = await snapshot.getSnapshot();

      // Verify we can restore from the snapshot
      const newDoc = new Y.Doc();
      Y.applyUpdate(newDoc, result.state);
      const newFragment = newDoc.getXmlFragment('content');
      const newPara = newFragment.get(0) as Y.XmlElement;
      const newText = newPara.get(0) as Y.XmlText;
      expect(newText.toString()).toBe('Snapshot test');

      // Verify vector clock
      expect(result.vectorClock).toEqual(vectorClock);
    });

    it('should wait for pending operations to complete', async () => {
      const snapshot = DocumentSnapshot.createEmpty();

      // Apply an update that will be processed
      const doc = new Y.Doc();
      const fragment = doc.getXmlFragment('content');
      const para = new Y.XmlElement('paragraph');
      const text = new Y.XmlText();
      text.insert(0, 'Test');
      para.insert(0, [text]);
      fragment.insert(0, [para]);
      const update = Y.encodeStateAsUpdate(doc);

      snapshot.applyUpdate(update, 'inst-1', 1, 0, 'test.log');

      // getSnapshot should work immediately
      const result = await snapshot.getSnapshot();
      expect(result.vectorClock['inst-1']!.sequence).toBe(1);
    });
  });

  describe('applyUpdate', () => {
    it('should apply update and update vector clock', () => {
      const snapshot = DocumentSnapshot.createEmpty();

      // Create an update
      const doc = new Y.Doc();
      const fragment = doc.getXmlFragment('content');
      const para = new Y.XmlElement('paragraph');
      const text = new Y.XmlText();
      text.insert(0, 'Hello');
      para.insert(0, [text]);
      fragment.insert(0, [para]);
      const update = Y.encodeStateAsUpdate(doc);

      snapshot.applyUpdate(update, 'inst-1', 1, 100, 'test.log');

      // Verify update was applied
      const content = snapshot.getDoc().getXmlFragment('content');
      expect(content.length).toBe(1);
      const contentPara = content.get(0) as Y.XmlElement;
      const contentText = contentPara.get(0) as Y.XmlText;
      expect(contentText.toString()).toBe('Hello');

      // Verify vector clock was updated
      const vc = snapshot.getVectorClock();
      expect(vc['inst-1']).toEqual({
        sequence: 1,
        offset: 100,
        file: 'test.log',
      });
    });

    it('should enforce sequence contiguity', () => {
      const snapshot = DocumentSnapshot.createEmpty();

      const doc = new Y.Doc();
      const fragment = doc.getXmlFragment('content');
      const para = new Y.XmlElement('paragraph');
      const text = new Y.XmlText();
      text.insert(0, 'Test');
      para.insert(0, [text]);
      fragment.insert(0, [para]);
      const update = Y.encodeStateAsUpdate(doc);

      // First update - sequence 1 is fine
      snapshot.applyUpdate(update, 'inst-1', 1, 100, 'test.log');

      // Trying to apply sequence 3 (skipping 2) should fail
      expect(() => {
        snapshot.applyUpdate(update, 'inst-1', 3, 200, 'test.log');
      }).toThrow('Sequence violation');
    });

    it('should accept sequence 1 for new instance', () => {
      const snapshot = DocumentSnapshot.createEmpty();

      const doc = new Y.Doc();
      const fragment = doc.getXmlFragment('content');
      const para = new Y.XmlElement('paragraph');
      const text = new Y.XmlText();
      text.insert(0, 'Test');
      para.insert(0, [text]);
      fragment.insert(0, [para]);
      const update = Y.encodeStateAsUpdate(doc);

      // First sequence for new instance must be 1
      expect(() => {
        snapshot.applyUpdate(update, 'new-inst', 1, 0, 'test.log');
      }).not.toThrow();

      expect(snapshot.getVectorClock()['new-inst']!.sequence).toBe(1);
    });

    it('should reject sequence != 1 for new instance', () => {
      const snapshot = DocumentSnapshot.createEmpty();

      const doc = new Y.Doc();
      const fragment = doc.getXmlFragment('content');
      const para = new Y.XmlElement('paragraph');
      const text = new Y.XmlText();
      text.insert(0, 'Test');
      para.insert(0, [text]);
      fragment.insert(0, [para]);
      const update = Y.encodeStateAsUpdate(doc);

      // Starting with sequence 2 for new instance should fail
      expect(() => {
        snapshot.applyUpdate(update, 'new-inst', 2, 0, 'test.log');
      }).toThrow('Sequence violation');
    });

    it('should handle multiple instances independently', () => {
      const snapshot = DocumentSnapshot.createEmpty();

      const doc1 = new Y.Doc();
      const frag1 = doc1.getXmlFragment('content');
      const para1 = new Y.XmlElement('paragraph');
      const text1 = new Y.XmlText();
      text1.insert(0, 'From inst-1');
      para1.insert(0, [text1]);
      frag1.insert(0, [para1]);
      const update1 = Y.encodeStateAsUpdate(doc1);

      const doc2 = new Y.Doc();
      const frag2 = doc2.getXmlFragment('content');
      const para2 = new Y.XmlElement('paragraph');
      const text2 = new Y.XmlText();
      text2.insert(0, 'From inst-2');
      para2.insert(0, [text2]);
      frag2.insert(0, [para2]);
      const update2 = Y.encodeStateAsUpdate(doc2);

      snapshot.applyUpdate(update1, 'inst-1', 1, 100, 'file1.log');
      snapshot.applyUpdate(update2, 'inst-2', 1, 200, 'file2.log');
      snapshot.applyUpdate(update1, 'inst-1', 2, 150, 'file1.log');

      const vc = snapshot.getVectorClock();
      expect(vc['inst-1']!.sequence).toBe(2);
      expect(vc['inst-2']!.sequence).toBe(1);
    });

    it('should pass origin parameter to Y.applyUpdate', () => {
      const snapshot = DocumentSnapshot.createEmpty();

      const doc = new Y.Doc();
      const fragment = doc.getXmlFragment('content');
      const para = new Y.XmlElement('paragraph');
      const text = new Y.XmlText();
      text.insert(0, 'Test');
      para.insert(0, [text]);
      fragment.insert(0, [para]);
      const update = Y.encodeStateAsUpdate(doc);

      // This should not throw - origin is passed through
      snapshot.applyUpdate(update, 'inst-1', 1, 0, 'test.log', 'ipc');

      expect(snapshot.getVectorClock()['inst-1']!.sequence).toBe(1);
    });
  });

  describe('replaceWith', () => {
    it('should replace document state and vector clock', () => {
      const snapshot = DocumentSnapshot.createEmpty();

      // Add some initial content
      const doc1 = new Y.Doc();
      const frag1 = doc1.getXmlFragment('content');
      const para1 = new Y.XmlElement('paragraph');
      const text1 = new Y.XmlText();
      text1.insert(0, 'Initial');
      para1.insert(0, [text1]);
      frag1.insert(0, [para1]);
      const update1 = Y.encodeStateAsUpdate(doc1);
      snapshot.applyUpdate(update1, 'inst-1', 1, 100, 'test.log');

      // Create new state to replace with
      const doc2 = new Y.Doc();
      const frag2 = doc2.getXmlFragment('content');
      const para2 = new Y.XmlElement('paragraph');
      const text2 = new Y.XmlText();
      text2.insert(0, 'Replaced');
      para2.insert(0, [text2]);
      frag2.insert(0, [para2]);
      const newState = Y.encodeStateAsUpdate(doc2);
      const newVectorClock = {
        'inst-2': { sequence: 5, offset: 500, file: 'new.log' },
      };

      snapshot.replaceWith(newState, newVectorClock);

      // Verify state was replaced
      const content = snapshot.getDoc().getXmlFragment('content');
      const contentPara = content.get(0) as Y.XmlElement;
      const contentText = contentPara.get(0) as Y.XmlText;
      expect(contentText.toString()).toBe('Replaced');

      // Verify vector clock was replaced
      const vc = snapshot.getVectorClock();
      expect(vc['inst-1']).toBeUndefined();
      expect(vc['inst-2']).toEqual({
        sequence: 5,
        offset: 500,
        file: 'new.log',
      });
    });

    it('should replace vector clock entirely', () => {
      const snapshot = DocumentSnapshot.createEmpty();

      // Add initial vector clock entry
      const doc1 = new Y.Doc();
      const frag1 = doc1.getXmlFragment('content');
      const para1 = new Y.XmlElement('paragraph');
      const text1 = new Y.XmlText();
      text1.insert(0, 'Initial');
      para1.insert(0, [text1]);
      frag1.insert(0, [para1]);
      const update1 = Y.encodeStateAsUpdate(doc1);
      snapshot.applyUpdate(update1, 'inst-1', 1, 100, 'test.log');

      const doc = new Y.Doc();
      const newState = Y.encodeStateAsUpdate(doc);
      const newVectorClock = {
        'inst-2': { sequence: 5, offset: 500, file: 'new.log' },
      };

      snapshot.replaceWith(newState, newVectorClock);

      const vc = snapshot.getVectorClock();
      expect(vc['inst-1']).toBeUndefined(); // Old entry gone
      expect(vc['inst-2']).toEqual({ sequence: 5, offset: 500, file: 'new.log' });
    });
  });

  describe('recordExternalUpdate', () => {
    it('should update vector clock without applying to doc', async () => {
      const snapshot = DocumentSnapshot.createEmpty();

      await snapshot.recordExternalUpdate('inst-1', 1, 100, 'test.log');

      const vc = snapshot.getVectorClock();
      expect(vc['inst-1']).toEqual({
        sequence: 1,
        offset: 100,
        file: 'test.log',
      });
    });

    it('should enforce sequence contiguity', async () => {
      const snapshot = DocumentSnapshot.createEmpty();

      await snapshot.recordExternalUpdate('inst-1', 1, 100, 'test.log');

      // Skipping sequence 2 should fail
      await expect(snapshot.recordExternalUpdate('inst-1', 3, 200, 'test.log')).rejects.toThrow(
        'Sequence violation'
      );
    });

    // gh#95: one rejected operation used to permanently wedge the operationLock chain
    // (`this.operationLock = this.operationLock.then(cb)` leaves operationLock REJECTED
    // forever, so every subsequent `.then(newCb)` skips newCb and re-throws the SAME
    // stale rejection) — meaning a single transient sequence mismatch made every future
    // edit to that note fail permanently, with no recovery short of unloading/reloading
    // the note. The lock must self-heal: a later call with the CORRECT next sequence
    // must still succeed.
    it('should not permanently wedge the lock after a sequence violation', async () => {
      const snapshot = DocumentSnapshot.createEmpty();

      await snapshot.recordExternalUpdate('inst-1', 1, 100, 'test.log');

      // This call is out of order and must reject.
      await expect(snapshot.recordExternalUpdate('inst-1', 3, 200, 'test.log')).rejects.toThrow(
        'Sequence violation'
      );

      // A later call with the correct next sequence (2) must still succeed — the
      // earlier rejection must not have permanently poisoned the lock chain.
      await expect(
        snapshot.recordExternalUpdate('inst-1', 2, 150, 'test.log')
      ).resolves.toBeUndefined();
      expect(snapshot.getVectorClock()['inst-1']!.sequence).toBe(2);

      // And normal forward progress continues to work after recovery.
      await snapshot.recordExternalUpdate('inst-1', 3, 200, 'test.log');
      expect(snapshot.getVectorClock()['inst-1']!.sequence).toBe(3);
    });

    it('should silently accept a duplicate sequence (race condition with syncFromOtherInstances)', async () => {
      // Simulates the race where syncFromOtherInstances reads the just-written CRDT log
      // and calls updateVectorClock(seq=1) before handleUpdate calls recordExternalUpdate(seq=1).
      const snapshot = DocumentSnapshot.createEmpty();

      // Simulate syncFromOtherInstances advancing the clock to seq=1
      snapshot.updateVectorClock({ 'inst-1': { sequence: 1, offset: 100, file: 'test.log' } });

      // handleUpdate now calls recordExternalUpdate with seq=1 — should NOT throw
      await expect(
        snapshot.recordExternalUpdate('inst-1', 1, 100, 'test.log')
      ).resolves.toBeUndefined();

      // Clock should still be at seq=1
      expect(snapshot.getVectorClock()['inst-1']!.sequence).toBe(1);

      // Subsequent seq=2 should work normally
      await snapshot.recordExternalUpdate('inst-1', 2, 150, 'test.log');
      expect(snapshot.getVectorClock()['inst-1']!.sequence).toBe(2);
    });

    it('should chain operations sequentially', async () => {
      const snapshot = DocumentSnapshot.createEmpty();

      // Fire off multiple operations
      const promises = [
        snapshot.recordExternalUpdate('inst-1', 1, 100, 'test.log'),
        snapshot.recordExternalUpdate('inst-1', 2, 150, 'test.log'),
        snapshot.recordExternalUpdate('inst-1', 3, 200, 'test.log'),
      ];

      await Promise.all(promises);

      const vc = snapshot.getVectorClock();
      expect(vc['inst-1']!.sequence).toBe(3);
    });

    it('should block getSnapshot until operation completes', async () => {
      const snapshot = DocumentSnapshot.createEmpty();

      // Start an external update
      const updatePromise = snapshot.recordExternalUpdate('inst-1', 1, 100, 'test.log');

      // Get snapshot should wait for it
      const snapshotPromise = snapshot.getSnapshot();

      await Promise.all([updatePromise, snapshotPromise]);

      const result = await snapshotPromise;
      expect(result.vectorClock['inst-1']!.sequence).toBe(1);
    });
  });

  describe('destroy', () => {
    it('should clean up Y.Doc resources', () => {
      const snapshot = DocumentSnapshot.createEmpty();
      const doc = snapshot.getDoc();

      snapshot.destroy();

      // Doc should be marked as destroyed
      expect(doc.isDestroyed).toBe(true);
    });
  });

  describe('integration scenarios', () => {
    it('should handle mixed applyUpdate and recordExternalUpdate', async () => {
      const snapshot = DocumentSnapshot.createEmpty();

      // Apply an update directly
      const doc1 = new Y.Doc();
      const frag1 = doc1.getXmlFragment('content');
      const para1 = new Y.XmlElement('paragraph');
      const text1 = new Y.XmlText();
      text1.insert(0, 'Direct');
      para1.insert(0, [text1]);
      frag1.insert(0, [para1]);
      const update1 = Y.encodeStateAsUpdate(doc1);
      snapshot.applyUpdate(update1, 'inst-1', 1, 100, 'test.log');

      // Record an external update
      await snapshot.recordExternalUpdate('inst-2', 1, 200, 'test.log');

      // Continue with direct update
      snapshot.applyUpdate(update1, 'inst-1', 2, 150, 'test.log');

      const vc = snapshot.getVectorClock();
      expect(vc['inst-1']!.sequence).toBe(2);
      expect(vc['inst-2']!.sequence).toBe(1);
    });

    it('should handle full lifecycle: create, apply, snapshot, replace', async () => {
      const snapshot = DocumentSnapshot.createEmpty();

      // Apply some updates
      const doc1 = new Y.Doc();
      const frag1 = doc1.getXmlFragment('content');
      const para1 = new Y.XmlElement('paragraph');
      const text1 = new Y.XmlText();
      text1.insert(0, 'Version 1');
      para1.insert(0, [text1]);
      frag1.insert(0, [para1]);
      const update1 = Y.encodeStateAsUpdate(doc1);
      snapshot.applyUpdate(update1, 'inst-1', 1, 100, 'test.log');

      // Get a snapshot
      const snap1 = await snapshot.getSnapshot();
      expect(snap1.vectorClock['inst-1']!.sequence).toBe(1);

      // Replace with new state
      const doc2 = new Y.Doc();
      const frag2 = doc2.getXmlFragment('content');
      const para2 = new Y.XmlElement('paragraph');
      const text2 = new Y.XmlText();
      text2.insert(0, 'Version 2');
      para2.insert(0, [text2]);
      frag2.insert(0, [para2]);
      const state2 = Y.encodeStateAsUpdate(doc2);
      snapshot.replaceWith(state2, { 'inst-2': { sequence: 5, offset: 500, file: 'new.log' } });

      // Verify replacement
      const snap2 = await snapshot.getSnapshot();
      expect(snap2.vectorClock['inst-2']!.sequence).toBe(5);
      expect(snap2.vectorClock['inst-1']).toBeUndefined();

      // Clean up
      snapshot.destroy();
      expect(snapshot.getDoc().isDestroyed).toBe(true);
    });
  });
});
