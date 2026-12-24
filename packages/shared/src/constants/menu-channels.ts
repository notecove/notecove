/**
 * IPC channel names for the Tools-menu commands that are focus-gated in the
 * renderer (GH #72). The main process broadcasts these to every open window
 * via safeBroadcast instead of targeting a single focused window, so each
 * renderer must self-filter with document.hasFocus() (see
 * packages/desktop/src/renderer/src/utils/menu-command-guard.ts). Shared here
 * so the main-process sender, the preload bridge, and tests all reference the
 * same string instead of independently retyping it.
 */
export const MENU_CHANNELS = {
  viewHistory: 'menu:viewHistory',
  viewBacklinks: 'menu:viewBacklinks',
  itemInfo: 'menu:itemInfo',
  viewItemJSON: 'menu:viewItemJSON',
  createSnapshot: 'menu:createSnapshot',
  print: 'menu:print',
} as const;
