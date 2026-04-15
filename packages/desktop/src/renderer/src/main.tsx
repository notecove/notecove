/**
 * Renderer Process Entry Point
 */

import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { EntitlementsProvider } from './contexts/EntitlementsContext';
import {
  getEmojiRegistry,
  loadUnicodeEmojisFromUrl,
  loadBlobEmojis,
  type EmojiPack,
} from '@notecove/shared';
import { hasUnsavedComments } from './utils/unsaved-comment-state';

// Block window close when there are unsaved comment inputs.
// The main process `will-prevent-unload` handler (window-manager.ts) shows
// a native confirmation dialog when this fires.
// Skip entirely in test mode (testMode URL param set by main process) to avoid
// CDP dialog errors in Playwright tests.
function isTestMode(): boolean {
  try {
    const searchParams = new URLSearchParams(window.location.search);
    if (searchParams.get('testMode')) return true;
    const hashParams = new URLSearchParams(window.location.hash.replace(/^[#?]/, ''));
    return !!hashParams.get('testMode');
  } catch {
    return false;
  }
}

window.addEventListener('beforeunload', (e) => {
  if (!isTestMode() && hasUnsavedComments()) {
    e.preventDefault();
    e.returnValue = ''; // Required for Electron will-prevent-unload to fire
  }
});

// Set dev mode flag for debug tooling (used by Image extension, etc.)
// eslint-disable-next-line @typescript-eslint/no-explicit-any
(window as any).__NOTECOVE_DEV_MODE__ = import.meta.env.DEV;

// Initialize emoji registry
async function initEmojis() {
  try {
    const registry = getEmojiRegistry();
    console.log('[Main] Initializing emoji registry...');

    // Load Unicode emojis from bundled JSON file
    await loadUnicodeEmojisFromUrl(registry, './emojis/unicode/emojis.json');
    console.log('[Main] Unicode emojis loaded:', registry.getStats());

    // Load Blob emoji pack
    try {
      // Use relative path so it works with both Vite dev server and file:// protocol in production
      const manifestResponse = await fetch('./emojis/blob-emoji/manifest.json');
      const blobPack = (await manifestResponse.json()) as EmojiPack;

      // Platform-specific URL generator for Desktop (Electron/Vite)
      const getImageUrl = (filename: string) => `./emojis/blob-emoji/${filename}`;

      loadBlobEmojis(registry, blobPack, getImageUrl);
      console.log('[Main] Blob emojis loaded:', registry.getStats());
    } catch (error) {
      console.error('[Main] Failed to load Blob emojis (non-fatal):', error);
    }

    console.log('[Main] Emoji registry fully initialized:', registry.getStats());

    // Expose debug commands in dev mode
    if (import.meta.env.DEV) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (window as any).emojiRegistry = registry;
      console.log('[Main] Emoji registry available at window.emojiRegistry');
      console.log('[Main] Try: window.emojiRegistry.search("smile")');
    }
  } catch (error) {
    console.error('[Main] Failed to initialize emoji registry:', error);
  }
}

// Initialize emojis and then render the app
async function bootstrap() {
  const root = document.getElementById('root');

  if (!root) {
    throw new Error('Root element not found');
  }

  // Start emoji loading and wait for it to complete before rendering
  // This ensures the emoji registry is ready when the editor initializes
  await initEmojis();

  ReactDOM.createRoot(root).render(
    <React.StrictMode>
      <EntitlementsProvider>
        <App />
      </EntitlementsProvider>
    </React.StrictMode>
  );
}

// Start bootstrap process
void bootstrap();
