/**
 * iOS Editor
 *
 * Main entry point for the iOS TipTap editor.
 * This module composes all extensions and exposes the NoteCoveEditor interface to Swift.
 *
 * NOTE: This is a work-in-progress refactoring. Some extensions are still being extracted
 * from the original ios-editor.ts file. Once complete, the original file will be replaced
 * by this modular structure.
 */

// Re-export utilities
export {
  escapeHtml,
  base64ToUint8Array,
  uint8ArrayToBase64,
  perfLog,
  generateRequestId,
} from './utils.js';

// Re-export Swift bridge
export { postToSwift, swiftRequest, resolveSwiftRequest } from './swift-bridge.js';

// Re-export all extensions
export * from './extensions/index.js';

// Re-export all nodes
export * from './nodes/index.js';

// Re-export the main editor
export { NoteCoveEditor, default } from './editor.js';
