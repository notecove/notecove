import { execFile } from 'child_process';
import { promisify } from 'util';

const execFileAsync = promisify(execFile);

export interface DesktopNotification {
  title: string;
  message: string;
}

/** Escapes a string for safe interpolation inside an AppleScript double-quoted literal. */
function escapeAppleScriptString(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

/**
 * Fires a native OS notification. Never throws or rejects — a long-running `notecove link`
 * process must never crash because a notification couldn't be delivered (e.g. missing
 * `notify-send`, no display server, unsupported platform).
 */
export async function sendDesktopNotification(notification: DesktopNotification): Promise<void> {
  try {
    if (process.platform === 'darwin') {
      const title = escapeAppleScriptString(notification.title);
      const message = escapeAppleScriptString(notification.message);
      await execFileAsync('osascript', [
        '-e',
        `display notification "${message}" with title "${title}"`,
      ]);
    } else if (process.platform === 'linux') {
      await execFileAsync('notify-send', [notification.title, notification.message]);
    }
  } catch {
    // Non-throwing contract: swallow any failure (missing binary, no display, etc.).
  }
}
