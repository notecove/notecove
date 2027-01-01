/**
 * E2E helper: create a chat channel with a posted message via the UI.
 *
 * Used by accessibility specs (gh#131 ADR review) that need a chat surface open on screen
 * (channel list, header, message list, composer) so axe/zoom/screen-reader scans cover it,
 * without duplicating the full create-channel/select/compose sequence in each spec. Mirrors
 * createNoteWithUnfurledTaskLink's role for the note editor.
 */

import type { Page } from 'playwright';
import { expect } from '@playwright/test';
import { getFirstSdId } from './sd-helpers';

/**
 * Opens the channel browser, creates a channel named "a11y-test", posts a message through the
 * composer, and leaves the channel selected and visible.
 */
export async function createAndOpenChatChannelWithMessage(page: Page): Promise<void> {
  const sdId = await getFirstSdId(page);

  await page.locator(`[data-testid="folder-tree-node-channels:${sdId}"]`).click();

  const createButton = page.locator('[data-testid="chat-channel-create-button"]');
  await expect(createButton).toBeVisible({ timeout: 15000 });
  await createButton.click();

  const dialog = page.locator('[data-testid="chat-channel-create-dialog"]');
  await expect(dialog).toBeVisible();
  await dialog.locator('[data-testid="chat-channel-create-name-input"] input').fill('a11y-test');
  await dialog.locator('[data-testid="chat-channel-create-submit"]').click();
  await expect(dialog).not.toBeVisible();

  const composer = page.locator('[data-testid="chat-message-composer"]');
  await expect(composer).toBeVisible({ timeout: 15000 });

  const editor = composer.locator('.ProseMirror');
  await editor.click();
  await page.keyboard.type('Hello from the a11y scan');
  await composer.locator('[data-testid="chat-message-composer-submit"]').click();

  const messageList = page.locator('[data-testid="chat-message-list"]');
  const message = messageList.locator('[data-testid="chat-message-item"]', {
    hasText: 'Hello from the a11y scan',
  });
  await expect(message).toBeVisible({ timeout: 15000 });
}
