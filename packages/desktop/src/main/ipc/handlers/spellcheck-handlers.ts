/**
 * Spellcheck Dictionary IPC Handlers
 *
 * Manages the custom spell check dictionary using Electron's built-in
 * session.addWordToSpellCheckerDictionary() API.
 *
 * Two persistence modes:
 * - "Add to Dictionary": permanent — survives app restarts
 * - "Ignore word": session-only — stored in IgnoredWords DB key and removed
 *   from Electron's dictionary on next startup via cleanupIgnoredWords()
 */

import { ipcMain } from 'electron';
import { AppStateKey } from '@notecove/shared';
import type { HandlerContext } from './types';

async function getIgnoredWords(ctx: HandlerContext): Promise<string[]> {
  const raw = await ctx.database.getState(AppStateKey.IgnoredWords);
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as string[]) : [];
  } catch {
    return [];
  }
}

export function registerSpellcheckHandlers(ctx: HandlerContext): void {
  ipcMain.handle('spellcheck:addWord', async (_event, word: string) => {
    const { session } = await import('electron');
    session.defaultSession.addWordToSpellCheckerDictionary(word);

    // If this word was previously session-ignored, remove it from the ignored list
    // so startup cleanup doesn't accidentally evict the permanent add.
    const ignored = await getIgnoredWords(ctx);
    if (ignored.includes(word)) {
      await ctx.database.setState(
        AppStateKey.IgnoredWords,
        JSON.stringify(ignored.filter((w) => w !== word))
      );
    }

    ctx.broadcastToAll('spellcheckSettings:dictionaryChanged');
  });

  ipcMain.handle('spellcheck:removeWord', async (_event, word: string) => {
    const { session } = await import('electron');
    session.defaultSession.removeWordFromSpellCheckerDictionary(word);
    ctx.broadcastToAll('spellcheckSettings:dictionaryChanged');
  });

  ipcMain.handle('spellcheck:listWords', async () => {
    const { session } = await import('electron');
    const allWords = await session.defaultSession.listWordsInSpellCheckerDictionary();
    const ignored = await getIgnoredWords(ctx);
    const ignoredSet = new Set(ignored);
    return allWords.filter((w) => !ignoredSet.has(w));
  });

  ipcMain.handle('spellcheck:ignoreWord', async (_event, word: string) => {
    const { session } = await import('electron');
    session.defaultSession.addWordToSpellCheckerDictionary(word);

    // Track as session-only so startup cleanup can remove it
    const ignored = await getIgnoredWords(ctx);
    if (!ignored.includes(word)) {
      await ctx.database.setState(AppStateKey.IgnoredWords, JSON.stringify([...ignored, word]));
      ctx.broadcastToAll('spellcheckSettings:dictionaryChanged');
    }
  });
}

export function unregisterSpellcheckHandlers(): void {
  ipcMain.removeHandler('spellcheck:addWord');
  ipcMain.removeHandler('spellcheck:removeWord');
  ipcMain.removeHandler('spellcheck:listWords');
  ipcMain.removeHandler('spellcheck:ignoreWord');
}

/**
 * Called at app startup to remove session-ignored words from Electron's
 * dictionary. These were added temporarily in the previous session and
 * should not persist across restarts.
 */
export async function cleanupIgnoredWords(ctx: Pick<HandlerContext, 'database'>): Promise<void> {
  const raw = await ctx.database.getState(AppStateKey.IgnoredWords);
  if (!raw) return;

  let words: string[];
  try {
    const parsed: unknown = JSON.parse(raw);
    words = Array.isArray(parsed) ? (parsed as string[]) : [];
  } catch {
    return;
  }

  if (words.length === 0) return;

  const { session } = await import('electron');
  for (const word of words) {
    session.defaultSession.removeWordFromSpellCheckerDictionary(word);
  }

  await ctx.database.setState(AppStateKey.IgnoredWords, '[]');
}
