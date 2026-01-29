/**
 * Renderer Process Entry Point
 */

import React from 'react';
import ReactDOM from 'react-dom/client';
import { initApi } from './api';
import App from './App';
import { getEmojiRegistry, loadUnicodeEmojis } from '@notecove/shared';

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
    await loadUnicodeEmojis(registry);
    console.log('[Main] Emoji registry initialized:', registry.getStats());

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

const root = document.getElementById('root');

if (!root) {
  throw new Error('Root element not found');
}

// Start emoji loading (non-blocking)
void initEmojis();

ReactDOM.createRoot(root).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
