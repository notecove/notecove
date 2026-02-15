/**
 * Renderer Process Entry Point
 */

import React from 'react';
import ReactDOM from 'react-dom/client';
import { initApi } from './api';
import App from './App';
import {
  getEmojiRegistry,
  loadUnicodeEmojisFromUrl,
  loadBlobEmojis,
  type EmojiPack,
} from '@notecove/shared';

// Set dev mode flag for debug tooling (used by Image extension, etc.)
// eslint-disable-next-line @typescript-eslint/no-explicit-any
(window as any).__NOTECOVE_DEV_MODE__ = import.meta.env.DEV;

// Initialize the API adapter before rendering
// This detects Electron vs browser and sets up window.electronAPI
initApi();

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
      <App />
    </React.StrictMode>
  );
}

// Start bootstrap process
void bootstrap();
