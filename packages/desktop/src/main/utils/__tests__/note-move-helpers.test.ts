/**
 * rewriteWikilinksForMove broadcasts a renderer-bound title/preview update for each
 * rewritten linking note. It must use the colon-syntax `note:title-updated` channel
 * with a title-shaped payload (see ADR/integration/event-naming-convention.md).
 */

jest.mock('../../sync-note-indexes.js', () => ({ syncNoteIndexes: jest.fn() }));
jest.mock('../wikilink-rewriter.js', () => ({
  replaceWikilinkId: jest.fn((text: string) => `${text}!`),
  rewriteWikilinksInFragment: jest.fn(),
}));

import { rewriteWikilinksForMove } from '../note-move-helpers';

describe('rewriteWikilinksForMove broadcast', () => {
  it('broadcasts note:title-updated with title, modified and contentPreview', async () => {
    const linkingNote = {
      id: 'linking-1',
      sdId: 'sd-1',
      title: 'Linker',
      modified: 1234,
      contentPreview: 'preview',
      contentText: 'text',
    };
    const database = {
      getLinksToNote: jest.fn().mockResolvedValue(['linking-1']),
      getNote: jest.fn().mockResolvedValue(linkingNote),
      upsertNote: jest.fn().mockResolvedValue(undefined),
    };
    const crdtManager = {
      getDocument: jest.fn().mockReturnValue(null),
      loadNote: jest.fn().mockResolvedValue(undefined),
      getNoteDoc: jest.fn().mockReturnValue(null),
      markDirty: jest.fn(),
      unloadNote: jest.fn().mockResolvedValue(undefined),
    };
    const broadcastToAll = jest.fn();

    await rewriteWikilinksForMove(
      'old-id',
      'new-id',
      database as never,
      crdtManager as never,
      broadcastToAll
    );

    expect(broadcastToAll).toHaveBeenCalledTimes(1);
    expect(broadcastToAll).toHaveBeenCalledWith(
      'note:title-updated',
      expect.objectContaining({
        noteId: 'linking-1',
        title: 'Linker',
        modified: 1234,
        contentPreview: 'preview',
      })
    );
  });
});
