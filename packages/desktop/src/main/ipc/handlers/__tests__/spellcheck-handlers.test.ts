/**
 * Tests for spell check dictionary IPC handlers
 */

import type { HandlerContext } from '../types';
import { AppStateKey } from '@notecove/shared';

const mockAddWord = jest.fn().mockResolvedValue(true);
const mockRemoveWord = jest.fn().mockResolvedValue(true);
const mockListWords = jest.fn().mockResolvedValue([]);

jest.mock('electron', () => ({
  ipcMain: {
    handle: jest.fn((channel: string, handler: (...args: unknown[]) => unknown) => {
      handlerRegistry.set(channel, handler);
    }),
    removeHandler: jest.fn((channel: string) => {
      handlerRegistry.delete(channel);
    }),
  },
  session: {
    defaultSession: {
      addWordToSpellCheckerDictionary: (...args: unknown[]) => mockAddWord(...args),
      removeWordFromSpellCheckerDictionary: (...args: unknown[]) => mockRemoveWord(...args),
      listWordsInSpellCheckerDictionary: () => mockListWords(),
    },
  },
}));

const handlerRegistry = new Map<string, (...args: unknown[]) => unknown>();

import { registerSpellcheckHandlers, cleanupIgnoredWords } from '../spellcheck-handlers';

const mockEvent = { sender: { id: 1 } };

async function invokeHandler<T = unknown>(channel: string, ...args: unknown[]): Promise<T> {
  const handler = handlerRegistry.get(channel);
  if (!handler) throw new Error(`Handler not registered: ${channel}`);
  return (await handler(mockEvent, ...args)) as T;
}

describe('Spellcheck Dictionary IPC Handlers', () => {
  let mockDatabase: { getState: jest.Mock; setState: jest.Mock };
  let mockBroadcast: jest.Mock;
  let mockCtx: Partial<HandlerContext>;

  beforeEach(() => {
    handlerRegistry.clear();
    mockDatabase = {
      getState: jest.fn().mockResolvedValue(null),
      setState: jest.fn().mockResolvedValue(undefined),
    };
    mockBroadcast = jest.fn();
    mockCtx = {
      database: mockDatabase as unknown as HandlerContext['database'],
      broadcastToAll: mockBroadcast,
    };

    jest.clearAllMocks();
    mockListWords.mockResolvedValue([]);
  });

  describe('spellcheck:addWord', () => {
    it('should be registered', () => {
      registerSpellcheckHandlers(mockCtx as HandlerContext);
      expect(handlerRegistry.has('spellcheck:addWord')).toBe(true);
    });

    it('should call session.addWordToSpellCheckerDictionary', async () => {
      registerSpellcheckHandlers(mockCtx as HandlerContext);
      await invokeHandler('spellcheck:addWord', 'testword');
      expect(mockAddWord).toHaveBeenCalledWith('testword');
    });

    it('should broadcast dictionaryChanged after adding a word', async () => {
      registerSpellcheckHandlers(mockCtx as HandlerContext);
      await invokeHandler('spellcheck:addWord', 'testword');
      expect(mockBroadcast).toHaveBeenCalledWith('spellcheckSettings:dictionaryChanged');
    });

    it('should remove the word from IgnoredWords DB if it was previously ignored', async () => {
      mockDatabase.getState.mockResolvedValue(JSON.stringify(['testword', 'other']));
      registerSpellcheckHandlers(mockCtx as HandlerContext);
      await invokeHandler('spellcheck:addWord', 'testword');
      expect(mockDatabase.setState).toHaveBeenCalledWith(
        AppStateKey.IgnoredWords,
        JSON.stringify(['other'])
      );
    });

    it('should not update IgnoredWords when word was not previously ignored', async () => {
      mockDatabase.getState.mockResolvedValue(null);
      registerSpellcheckHandlers(mockCtx as HandlerContext);
      await invokeHandler('spellcheck:addWord', 'newword');
      expect(mockDatabase.setState).not.toHaveBeenCalledWith(
        AppStateKey.IgnoredWords,
        expect.anything()
      );
    });
  });

  describe('spellcheck:removeWord', () => {
    it('should be registered', () => {
      registerSpellcheckHandlers(mockCtx as HandlerContext);
      expect(handlerRegistry.has('spellcheck:removeWord')).toBe(true);
    });

    it('should call session.removeWordFromSpellCheckerDictionary', async () => {
      registerSpellcheckHandlers(mockCtx as HandlerContext);
      await invokeHandler('spellcheck:removeWord', 'testword');
      expect(mockRemoveWord).toHaveBeenCalledWith('testword');
    });

    it('should broadcast dictionaryChanged after removing a word', async () => {
      registerSpellcheckHandlers(mockCtx as HandlerContext);
      await invokeHandler('spellcheck:removeWord', 'testword');
      expect(mockBroadcast).toHaveBeenCalledWith('spellcheckSettings:dictionaryChanged');
    });
  });

  describe('spellcheck:listWords', () => {
    it('should be registered', () => {
      registerSpellcheckHandlers(mockCtx as HandlerContext);
      expect(handlerRegistry.has('spellcheck:listWords')).toBe(true);
    });

    it('should return words from session dictionary', async () => {
      mockListWords.mockResolvedValue(['hello', 'world']);
      registerSpellcheckHandlers(mockCtx as HandlerContext);
      const result = await invokeHandler<string[]>('spellcheck:listWords');
      expect(result).toEqual(['hello', 'world']);
    });

    it('should subtract IgnoredWords from the list', async () => {
      mockListWords.mockResolvedValue(['hello', 'world', 'ignored']);
      mockDatabase.getState.mockResolvedValue(JSON.stringify(['ignored']));
      registerSpellcheckHandlers(mockCtx as HandlerContext);
      const result = await invokeHandler<string[]>('spellcheck:listWords');
      expect(result).toEqual(['hello', 'world']);
    });

    it('should return all words when no ignored words exist', async () => {
      mockListWords.mockResolvedValue(['foo', 'bar']);
      mockDatabase.getState.mockResolvedValue(null);
      registerSpellcheckHandlers(mockCtx as HandlerContext);
      const result = await invokeHandler<string[]>('spellcheck:listWords');
      expect(result).toEqual(['foo', 'bar']);
    });
  });

  describe('spellcheck:ignoreWord', () => {
    it('should be registered', () => {
      registerSpellcheckHandlers(mockCtx as HandlerContext);
      expect(handlerRegistry.has('spellcheck:ignoreWord')).toBe(true);
    });

    it('should call session.addWordToSpellCheckerDictionary to suppress squiggle', async () => {
      registerSpellcheckHandlers(mockCtx as HandlerContext);
      await invokeHandler('spellcheck:ignoreWord', 'testword');
      expect(mockAddWord).toHaveBeenCalledWith('testword');
    });

    it('should save the word to IgnoredWords DB', async () => {
      mockDatabase.getState.mockResolvedValue(null);
      registerSpellcheckHandlers(mockCtx as HandlerContext);
      await invokeHandler('spellcheck:ignoreWord', 'testword');
      expect(mockDatabase.setState).toHaveBeenCalledWith(
        AppStateKey.IgnoredWords,
        JSON.stringify(['testword'])
      );
    });

    it('should append to existing IgnoredWords list', async () => {
      mockDatabase.getState.mockResolvedValue(JSON.stringify(['existing']));
      registerSpellcheckHandlers(mockCtx as HandlerContext);
      await invokeHandler('spellcheck:ignoreWord', 'newword');
      expect(mockDatabase.setState).toHaveBeenCalledWith(
        AppStateKey.IgnoredWords,
        JSON.stringify(['existing', 'newword'])
      );
    });

    it('should not add duplicate words to IgnoredWords', async () => {
      mockDatabase.getState.mockResolvedValue(JSON.stringify(['testword']));
      registerSpellcheckHandlers(mockCtx as HandlerContext);
      await invokeHandler('spellcheck:ignoreWord', 'testword');
      expect(mockDatabase.setState).not.toHaveBeenCalled();
    });

    it('should broadcast dictionaryChanged after ignoring a word', async () => {
      registerSpellcheckHandlers(mockCtx as HandlerContext);
      await invokeHandler('spellcheck:ignoreWord', 'testword');
      expect(mockBroadcast).toHaveBeenCalledWith('spellcheckSettings:dictionaryChanged');
    });
  });

  describe('cleanupIgnoredWords (startup cleanup)', () => {
    it('should remove each ignored word from Electron dictionary', async () => {
      mockDatabase.getState.mockResolvedValue(JSON.stringify(['word1', 'word2']));
      await cleanupIgnoredWords(mockCtx as HandlerContext);
      expect(mockRemoveWord).toHaveBeenCalledWith('word1');
      expect(mockRemoveWord).toHaveBeenCalledWith('word2');
    });

    it('should clear the IgnoredWords DB entry after cleanup', async () => {
      mockDatabase.getState.mockResolvedValue(JSON.stringify(['word1']));
      await cleanupIgnoredWords(mockCtx as HandlerContext);
      expect(mockDatabase.setState).toHaveBeenCalledWith(AppStateKey.IgnoredWords, '[]');
    });

    it('should do nothing when no ignored words exist', async () => {
      mockDatabase.getState.mockResolvedValue(null);
      await cleanupIgnoredWords(mockCtx as HandlerContext);
      expect(mockRemoveWord).not.toHaveBeenCalled();
      expect(mockDatabase.setState).not.toHaveBeenCalled();
    });

    it('should handle malformed JSON gracefully', async () => {
      mockDatabase.getState.mockResolvedValue('not-valid-json');
      await expect(cleanupIgnoredWords(mockCtx as HandlerContext)).resolves.not.toThrow();
      expect(mockRemoveWord).not.toHaveBeenCalled();
    });
  });
});
