/**
 * Spellcheck Settings API: broadcasts for spellcheck setting + spell suggestion queries
 */

import { ipcRenderer, webFrame } from 'electron';

export const spellcheckSettingsApi = {
  /**
   * Listen for spellcheck settings changes broadcast from main process.
   * Called when any window changes the spellcheck setting.
   */
  onChanged: (callback: () => void): (() => void) => {
    const listener = (): void => {
      callback();
    };
    ipcRenderer.on('spellcheckSettings:changed', listener);
    return () => {
      ipcRenderer.removeListener('spellcheckSettings:changed', listener);
    };
  },

  /**
   * Check if a word is misspelled according to the built-in spellchecker.
   */
  isWordMisspelled: (word: string): boolean => {
    return webFrame.isWordMisspelled(word);
  },

  /**
   * Get spelling suggestions for a misspelled word.
   */
  getWordSuggestions: (word: string): string[] => {
    return webFrame.getWordSuggestions(word);
  },
};
