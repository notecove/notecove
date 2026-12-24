/**
 * Tests for the spellcheck settings preload API — new dictionary methods.
 */

const mockInvoke = jest.fn();
const mockOn = jest.fn();
const mockRemoveListener = jest.fn();
const mockIsWordMisspelled = jest.fn().mockReturnValue(false);
const mockGetWordSuggestions = jest.fn().mockReturnValue([]);

jest.mock('electron', () => ({
  ipcRenderer: {
    invoke: mockInvoke,
    on: mockOn,
    removeListener: mockRemoveListener,
  },
  webFrame: {
    isWordMisspelled: mockIsWordMisspelled,
    getWordSuggestions: mockGetWordSuggestions,
  },
}));

import { spellcheckSettingsApi } from '../api/spellcheck-settings-api';

beforeEach(() => {
  jest.clearAllMocks();
});

describe('spellcheckSettingsApi — existing methods', () => {
  it('onChanged registers on spellcheckSettings:changed', () => {
    const cb = jest.fn();
    spellcheckSettingsApi.onChanged(cb);
    expect(mockOn).toHaveBeenCalledWith('spellcheckSettings:changed', expect.any(Function));
  });

  it('isWordMisspelled delegates to webFrame', () => {
    mockIsWordMisspelled.mockReturnValue(true);
    expect(spellcheckSettingsApi.isWordMisspelled('hello')).toBe(true);
  });

  it('getWordSuggestions delegates to webFrame', () => {
    mockGetWordSuggestions.mockReturnValue(['helo', 'hell']);
    expect(spellcheckSettingsApi.getWordSuggestions('helo')).toEqual(['helo', 'hell']);
  });
});

describe('spellcheckSettingsApi — new dictionary methods', () => {
  it('onDictionaryChanged registers on spellcheckSettings:dictionaryChanged', () => {
    const cb = jest.fn();
    spellcheckSettingsApi.onDictionaryChanged(cb);
    expect(mockOn).toHaveBeenCalledWith(
      'spellcheckSettings:dictionaryChanged',
      expect.any(Function)
    );
  });

  it('onDictionaryChanged returns an unsubscribe function', () => {
    const cb = jest.fn();
    const unsubscribe = spellcheckSettingsApi.onDictionaryChanged(cb);
    unsubscribe();
    expect(mockRemoveListener).toHaveBeenCalledWith(
      'spellcheckSettings:dictionaryChanged',
      expect.any(Function)
    );
  });

  it('addWordToDictionary invokes spellcheck:addWord', async () => {
    mockInvoke.mockResolvedValue(undefined);
    await spellcheckSettingsApi.addWordToDictionary('foobar');
    expect(mockInvoke).toHaveBeenCalledWith('spellcheck:addWord', 'foobar');
  });

  it('removeWordFromDictionary invokes spellcheck:removeWord', async () => {
    mockInvoke.mockResolvedValue(undefined);
    await spellcheckSettingsApi.removeWordFromDictionary('foobar');
    expect(mockInvoke).toHaveBeenCalledWith('spellcheck:removeWord', 'foobar');
  });

  it('listDictionaryWords invokes spellcheck:listWords and returns result', async () => {
    mockInvoke.mockResolvedValue(['foo', 'bar']);
    const result = await spellcheckSettingsApi.listDictionaryWords();
    expect(mockInvoke).toHaveBeenCalledWith('spellcheck:listWords');
    expect(result).toEqual(['foo', 'bar']);
  });

  it('ignoreWord invokes spellcheck:ignoreWord', async () => {
    mockInvoke.mockResolvedValue(undefined);
    await spellcheckSettingsApi.ignoreWord('foobar');
    expect(mockInvoke).toHaveBeenCalledWith('spellcheck:ignoreWord', 'foobar');
  });
});
