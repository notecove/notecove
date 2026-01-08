# Questions: Disable About Window Restoration

## Context Summary

I've analyzed the window restoration system. There are **two** restoration mechanisms:

### 1. App's Own Window State Restoration (WindowStateManager)

- Location: `packages/desktop/src/main/window-state-manager.ts`
- **Status: About window is ALREADY excluded** via `TRANSIENT_WINDOW_TYPES` set (line 273-279)
- The about window is never saved to the database and never restored by our code

### 2. macOS Native Window Restoration (NSQuitAlwaysKeepsWindows)

- This is a macOS feature that automatically saves and restores window state across app restarts
- The e2e tests disable this globally via `defaults write` commands
- In production, macOS can still restore the about window on startup

## Questions

1. **Which restoration mechanism is causing the problem?**
   - Are you seeing the about window appear on startup when it was open before quitting?
   - Is this on macOS specifically?

2. **Desired behavior clarification:**
   - Should we prevent macOS from restoring the about window at all?
   - Or is there something else happening that causes the about window to open on startup?

3. **Implementation approach preference:**
   - **Option A:** Use Electron's `window.setRestorable(false)` on the about window specifically (per-window fix)
   - **Option B:** Disable macOS window restoration entirely for the app (affects ALL windows, not just about)
   - **Option C:** Something else I haven't identified?

4. **Is there a specific scenario you're seeing?**
   - e.g., "I quit the app with the about window open, and when I restart, the about window appears again"
