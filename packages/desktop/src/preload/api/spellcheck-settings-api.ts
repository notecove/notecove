/**
 * Spellcheck Settings API: broadcasts for spellcheck setting + spell suggestion queries
 */

import { ipcRenderer, webFrame } from 'electron';

export const spellcheckSettingsApi = {
  onChanged: (callback: () => void): (() => void) => {
    const listener = (): void => {
      callback();
    };
    ipcRenderer.on('spellcheckSettings:changed', listener);
    return () => {
      ipcRenderer.removeListener('spellcheckSettings:changed', listener);
    };
  },

  onDictionaryChanged: (callback: () => void): (() => void) => {
    const listener = (): void => {
      callback();
    };
    ipcRenderer.on('spellcheckSettings:dictionaryChanged', listener);
    return () => {
      ipcRenderer.removeListener('spellcheckSettings:dictionaryChanged', listener);
    };
  },

  isWordMisspelled: (word: string): boolean => {
    return webFrame.isWordMisspelled(word);
  },

  getWordSuggestions: (word: string): string[] => {
    return webFrame.getWordSuggestions(word);
  },

  addWordToDictionary: (word: string): Promise<void> => {
    return ipcRenderer.invoke('spellcheck:addWord', word);
  },

  removeWordFromDictionary: (word: string): Promise<void> => {
    return ipcRenderer.invoke('spellcheck:removeWord', word);
  },

  listDictionaryWords: (): Promise<string[]> => {
    return ipcRenderer.invoke('spellcheck:listWords');
  },

  ignoreWord: (word: string): Promise<void> => {
    return ipcRenderer.invoke('spellcheck:ignoreWord', word);
  },
};
