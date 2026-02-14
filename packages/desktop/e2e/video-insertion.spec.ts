/**
 * E2E Tests: Video Insertion
 *
 * Tests the complete workflow of inserting video attachments into notes.
 * Verifies file picker, storage, database records, and editor integration.
 *
 * @see plans/task-attachments/PLAN.md Phase 3.6
 */

import { test, expect } from '@playwright/test';
import {
  setupTest,
  createNoteViaAPI,
  openNoteInEditor,
  waitForEditorToSettle,
  type TestContext,
} from './test-helpers';
import { writeFileSync, unlinkSync, mkdtempSync } from 'fs';
import { join } from 'path';
import { tmpdir } from 'os';

/**
 * Create a minimal valid MP4 file for testing and write to temp file
 * @returns Path to the temporary video file
 */
function createTempVideo(): string {
  const testVideoData = createTestVideoBuffer();
  const tempDir = mkdtempSync(join(tmpdir(), 'notecove-video-test-'));
  const videoPath = join(tempDir, 'test-video.mp4');
  writeFileSync(videoPath, testVideoData);
  return videoPath;
}

/**
 * Create a minimal valid MP4 file buffer for testing
 * This is a tiny MP4 with basic structure
 */
function createTestVideoBuffer(): Buffer {
  // Minimal MP4 with ftyp and mdat boxes (very basic structure)
  const base64MP4 = 'AAAAGGZ0eXBpc29tAAACAGlzb21pc28yYXZjMQAAAAhmcmVlAAAAE21kYXQAAAAKSEVMTE8gTVA0';
  return Buffer.from(base64MP4, 'base64');
}

test.describe('Video Insertion', () => {
  let ctx: TestContext;

  test.beforeEach(async () => {
    ctx = await setupTest();
  });

  test.afterEach(async () => {
    if (ctx?.cleanup) {
      await ctx.cleanup();
    }
  });

  test('should insert video attachment into note via IPC', async () => {
    const { page } = ctx;
    // Create a note
    const { noteId } = await createNoteViaAPI(ctx, {
      title: 'Note with video',
      content: '',
    });

    await openNoteInEditor(page, noteId);
    await waitForEditorToSettle(page);

    // Get active SD
    const sdId = await page.evaluate(() => window.electronAPI.sd.getActive());
    expect(sdId).toBeTruthy();

    // Create test video and get its path
    const videoPath = createTempVideo();

    // Add video via IPC
    const result = await page.evaluate(
      async ({ noteId, sdId, videoPath }) => {
        return window.electronAPI.attachment.addVideo('note', noteId, sdId, videoPath);
      },
      {
        noteId,
        sdId,
        videoPath,
      }
    );

    const attachmentId = result.attachmentId;

    expect(attachmentId).toBeTruthy();
    expect(typeof attachmentId).toBe('string');
    expect(attachmentId.length).toBeGreaterThan(0);

    // Verify attachment exists in database
    const attachment = await page.evaluate(
      async ({ attachmentId }) => {
        const { database } = (window as any).__testContext;
        return database.getAttachment(attachmentId);
      },
      { attachmentId }
    );

    expect(attachment).toBeTruthy();
    expect(attachment.id).toBe(attachmentId);
    expect(attachment.type).toBe('video');
    expect(attachment.filename).toBe('test-video.mp4');
    expect(attachment.mime_type).toBeTruthy();
    expect(attachment.size).toBeGreaterThan(0);
  });

  test('should insert video node into editor', async () => {
    const { page } = ctx;
    const { noteId } = await createNoteViaAPI(ctx, {
      title: 'Note with video node',
      content: '',
    });

    await openNoteInEditor(page, noteId);
    await waitForEditorToSettle(page);

    const sdId = await page.evaluate(() => window.electronAPI.sd.getActive());
    const videoPath = createTempVideo();

    // Add video
    const result = await page.evaluate(
      async ({ noteId, sdId, videoPath }) => {
        return window.electronAPI.attachment.addVideo('note', noteId, sdId, videoPath);
      },
      { noteId, sdId, videoPath }
    );

    const attachmentId = result.attachmentId;

    // Insert video node into editor
    await page.evaluate(
      ({ attachmentId, sdId }) => {
        const editor = (window as any).__testEditor;
        if (!editor) throw new Error('Editor not available');
        editor.commands.insertVideo({
          attachmentId,
          sdId,
          filename: 'test-video.mp4',
          duration: 10,
          width: 640,
          height: 480,
        });
      },
      { attachmentId, sdId }
    );

    // Wait for video node to render
    await page.waitForTimeout(1000);

    // Verify video node is visible
    const videoNode = page.locator('.notecove-video').first();
    await expect(videoNode).toBeVisible();

    // Verify video node has correct attributes
    const videoAttrs = await videoNode.evaluate((node) => ({
      attachmentId: node.getAttribute('data-attachment-id'),
      sdId: node.getAttribute('data-sd-id'),
      filename: node.getAttribute('data-filename'),
    }));

    expect(videoAttrs.attachmentId).toBe(attachmentId);
    expect(videoAttrs.sdId).toBe(sdId);
    expect(videoAttrs.filename).toBe('test-video.mp4');
  });

  test('should load video player component', async () => {
    const { page } = ctx;
    const { noteId } = await createNoteViaAPI(ctx, {
      title: 'Note with video player',
      content: '',
    });

    await openNoteInEditor(page, noteId);
    await waitForEditorToSettle(page);

    const sdId = await page.evaluate(() => window.electronAPI.sd.getActive());
    const videoPath = createTempVideo();

    const result = await page.evaluate(
      async ({ noteId, sdId, videoPath }) => {
        return window.electronAPI.attachment.addVideo('note', noteId, sdId, videoPath);
      },
      { noteId, sdId, videoPath }
    );

    const attachmentId = result.attachmentId;

    await page.evaluate(
      ({ attachmentId, sdId }) => {
        const editor = (window as any).__testEditor;
        editor.commands.insertVideo({
          attachmentId,
          sdId,
          filename: 'test-video.mp4',
          duration: 10,
          width: 640,
          height: 480,
        });
      },
      { attachmentId, sdId }
    );

    await page.waitForTimeout(1500);

    // Verify video player container is present
    const playerContainer = page.locator('.notecove-video-player-container').first();
    await expect(playerContainer).toBeVisible();

    // Verify no error state is shown
    const errorPlaceholder = page.locator('.notecove-video-error').first();
    await expect(errorPlaceholder).not.toBeVisible();
  });

  test('should handle multiple video insertions', async () => {
    const { page } = ctx;
    const { noteId } = await createNoteViaAPI(ctx, {
      title: 'Note with multiple videos',
      content: '',
    });

    await openNoteInEditor(page, noteId);
    await waitForEditorToSettle(page);

    const sdId = await page.evaluate(() => window.electronAPI.sd.getActive());
    const videoPath1 = createTempVideo();
    const videoPath2 = createTempVideo();

    // Add two videos
    const result1 = await page.evaluate(
      async ({ noteId, sdId, videoPath }) => {
        return window.electronAPI.attachment.addVideo('note', noteId, sdId, videoPath);
      },
      { noteId, sdId, videoPath: videoPath1 }
    );

    const result2 = await page.evaluate(
      async ({ noteId, sdId, videoPath }) => {
        return window.electronAPI.attachment.addVideo('note', noteId, sdId, videoPath);
      },
      { noteId, sdId, videoPath: videoPath2 }
    );

    const attachmentId1 = result1.attachmentId;
    const attachmentId2 = result2.attachmentId;

    // Insert both videos into editor
    await page.evaluate(
      ({ attachmentId1, attachmentId2, sdId }) => {
        const editor = (window as any).__testEditor;
        editor.commands.insertVideo({
          attachmentId: attachmentId1,
          sdId,
          filename: 'video1.mp4',
          duration: 10,
          width: 640,
          height: 480,
        });
        editor.commands.insertVideo({
          attachmentId: attachmentId2,
          sdId,
          filename: 'video2.mp4',
          duration: 15,
          width: 1280,
          height: 720,
        });
      },
      { attachmentId1, attachmentId2, sdId }
    );

    await page.waitForTimeout(1500);

    // Verify both video nodes are visible
    const videoNodes = page.locator('.notecove-video');
    await expect(videoNodes).toHaveCount(2);

    // Verify both have different attachment IDs
    const video1 = videoNodes.first();
    const video2 = videoNodes.nth(1);

    const attrs1 = await video1.getAttribute('data-attachment-id');
    const attrs2 = await video2.getAttribute('data-attachment-id');

    expect(attrs1).toBe(attachmentId1);
    expect(attrs2).toBe(attachmentId2);
  });

  test('should persist video attachment after note reload', async () => {
    const { page } = ctx;
    const { noteId } = await createNoteViaAPI(ctx, {
      title: 'Note with persistent video',
      content: '',
    });

    await openNoteInEditor(page, noteId);
    await waitForEditorToSettle(page);

    const sdId = await page.evaluate(() => window.electronAPI.sd.getActive());
    const videoPath = createTempVideo();

    const result = await page.evaluate(
      async ({ noteId, sdId, videoPath }) => {
        return window.electronAPI.attachment.addVideo('note', noteId, sdId, videoPath);
      },
      { noteId, sdId, videoPath }
    );

    const attachmentId = result.attachmentId;

    await page.evaluate(
      ({ attachmentId, sdId }) => {
        const editor = (window as any).__testEditor;
        editor.commands.insertVideo({
          attachmentId,
          sdId,
          filename: 'persistent-video.mp4',
          duration: 20,
          width: 1920,
          height: 1080,
        });
      },
      { attachmentId, sdId }
    );

    await page.waitForTimeout(1000);

    // Reload the page
    await page.reload();
    await waitForEditorToSettle(page);

    // Reopen the note
    await openNoteInEditor(page, noteId);
    await waitForEditorToSettle(page);
    await page.waitForTimeout(1500);

    // Verify video node still exists
    const videoNode = page.locator('.notecove-video').first();
    await expect(videoNode).toBeVisible();

    const persistedAttachmentId = await videoNode.getAttribute('data-attachment-id');
    expect(persistedAttachmentId).toBe(attachmentId);

    // Verify attachment still in database
    const attachment = await page.evaluate(
      async ({ attachmentId }) => {
        const { database } = (window as any).__testContext;
        return database.getAttachment(attachmentId);
      },
      { attachmentId }
    );

    expect(attachment).toBeTruthy();
    expect(attachment.filename).toBe('persistent-video.mp4');
  });

  test('should export video via IPC', async () => {
    const { page } = ctx;
    const { noteId } = await createNoteViaAPI(ctx, {
      title: 'Note with exportable video',
      content: '',
    });

    await openNoteInEditor(page, noteId);
    await waitForEditorToSettle(page);

    const sdId = await page.evaluate(() => window.electronAPI.sd.getActive());
    const videoPath = createTempVideo();

    const result = await page.evaluate(
      async ({ noteId, sdId, videoPath }) => {
        return window.electronAPI.attachment.addVideo('note', noteId, sdId, videoPath);
      },
      { noteId, sdId, videoPath }
    );

    const attachmentId = result.attachmentId;

    // Get video path (verify it exists)
    const retrievedVideoPath = await page.evaluate(
      async ({ noteId, sdId, attachmentId }) => {
        return window.electronAPI.attachment.getVideoPath('note', noteId, sdId, attachmentId);
      },
      { noteId, sdId, attachmentId }
    );

    expect(retrievedVideoPath).toBeTruthy();
    expect(typeof retrievedVideoPath).toBe('string');
    expect(retrievedVideoPath).toContain('.mp4');
  });

  test('should delete video attachment via IPC', async () => {
    const { page } = ctx;
    const { noteId } = await createNoteViaAPI(ctx, {
      title: 'Note with deletable video',
      content: '',
    });

    await openNoteInEditor(page, noteId);
    await waitForEditorToSettle(page);

    const sdId = await page.evaluate(() => window.electronAPI.sd.getActive());
    const videoPath = createTempVideo();

    const result = await page.evaluate(
      async ({ noteId, sdId, videoPath }) => {
        return window.electronAPI.attachment.addVideo('note', noteId, sdId, videoPath);
      },
      { noteId, sdId, videoPath }
    );

    const attachmentId = result.attachmentId;

    // Verify attachment exists
    let attachment = await page.evaluate(
      async ({ attachmentId }) => {
        const { database } = (window as any).__testContext;
        return database.getAttachment(attachmentId);
      },
      { attachmentId }
    );

    expect(attachment).toBeTruthy();
    expect(attachment.deleted_at).toBeNull();

    // Delete video (soft delete)
    await page.evaluate(
      async ({ attachmentId }) => {
        return window.electronAPI.attachment.deleteVideo(attachmentId);
      },
      { attachmentId }
    );

    // Verify attachment is marked as deleted
    attachment = await page.evaluate(
      async ({ attachmentId }) => {
        const { database } = (window as any).__testContext;
        return database.getAttachment(attachmentId);
      },
      { attachmentId }
    );

    expect(attachment).toBeTruthy();
    expect(attachment.deleted_at).toBeTruthy();
    expect(typeof attachment.deleted_at).toBe('number');
  });
});
