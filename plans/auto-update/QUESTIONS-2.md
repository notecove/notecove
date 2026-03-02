# Auto-Update: Follow-up Answers

## Q4: Update UX — Option C (Silent download + prompt to restart)

1. Check for update silently in background
2. Download silently if available
3. Show non-intrusive notification: "Update downloaded. Restart to apply?"
4. User clicks "Restart" when ready, or dismisses and gets reminded next launch
5. No forced updates for now — keep it simple for pre-launch

## Q5: Update Check Timing — Launch + periodic + manual

- Check on launch (after ~10s delay to not slow startup)
- Check every 4 hours while running
- "Check for Updates..." menu item for manual trigger

## Q1 Follow-up: Custom URL Hosting

- Host update artifacts + manifest YAMLs at a static URL (e.g., `https://notecove.com/updates/`)
- electron-updater checks `latest-mac.yml` / `latest-linux.yml` at that URL
- Add release instructions to a `RELEASE.md` file at repo root
- Create scripts to automate the upload/publish step

## Summary of All Decisions

| Decision             | Choice                                           |
| -------------------- | ------------------------------------------------ |
| Distribution channel | Custom URL (notecove.com)                        |
| Code signing         | Apple Developer ID (have it). Windows later.     |
| Platforms            | macOS + Linux now. Windows later.                |
| Update UX            | Silent download + restart prompt (Option C)      |
| Check timing         | Launch (10s delay) + every 4h + manual menu item |
| Distribution status  | Pre-launch prep                                  |
| Release workflow     | Local builds, scripts to automate upload         |
| Website docs         | No feature page needed                           |
| Forced updates       | Not now, easy to add later                       |
| Verification         | Unit tests + E2E + manual verification           |
