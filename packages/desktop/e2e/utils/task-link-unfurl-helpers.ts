/**
 * E2E helper: create a note containing an unfurled task-link card.
 *
 * Used by accessibility specs (GH #57) that need an unfurled card present
 * on screen so axe/zoom scans cover it, without duplicating the full
 * create-project/create-task/type-link/unfurl sequence in each spec.
 */

import type { Page } from 'playwright';
import { expect } from '@playwright/test';
import { getFirstSdId } from './sd-helpers';
import { KEYBOARD_SETTLE } from './e2e-wait-helpers';

/**
 * Creates a project, a task, and a note containing a link to that task, then
 * unfurls the link via the editor's context menu. Leaves the note open and
 * the card visible in the editor.
 */
export async function createNoteWithUnfurledTaskLink(page: Page): Promise<void> {
  const sdId = await getFirstSdId(page);

  const task = await page.evaluate(async (id) => {
    const project = await window.electronAPI.project.create({
      sdId: id,
      name: 'A11y Test Project',
      slugPrefix: 'A11Y',
    });
    return window.electronAPI.task.create({
      projectId: project.id,
      title: 'A11y Test Task',
    });
  }, sdId);

  await page.click('button[title="Create note"]');
  const editor = page.locator('.ProseMirror');
  await editor.waitFor({ state: 'visible', timeout: 5000 });
  await editor.click();
  await page.keyboard.type(`Linked task: [[T:${task.id}|A11y Test Task]]`);
  await page.waitForTimeout(KEYBOARD_SETTLE);
  // Typing the link syntax can leave a hover-preview/suggestion popup open; dismiss it
  // before interacting further (see task-links.spec.ts "close ... on Escape" tests).
  await page.keyboard.press('Escape');

  const chip = page.locator('.ProseMirror .task-link');
  await chip.waitFor({ state: 'visible', timeout: 5000 });
  await chip.click({ button: 'right' });

  const unfurlItem = page.getByRole('menuitem', { name: 'Unfurl', exact: true });
  await unfurlItem.waitFor({ state: 'visible', timeout: 5000 });
  await unfurlItem.click();

  await page
    .locator('[data-testid="task-link-unfurl-card"]')
    .waitFor({ state: 'visible', timeout: 5000 });

  // Under heavy parallel-worker CPU contention, the suggestion popup's close animation can
  // lag well behind the keypress that dismissed it, and a still-visible tooltip can overlap
  // and intercept clicks on unrelated UI later in a spec (observed with the Folders/Notes
  // pane tabs in a11y-zoom.spec.ts). Wait for it to fully clear so callers see a settled DOM.
  await expect(page.locator('[role="tooltip"]')).toHaveCount(0, { timeout: 15000 });
}
