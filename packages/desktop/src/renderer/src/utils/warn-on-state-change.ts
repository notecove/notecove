/**
 * Whether to warn before changing a task's state while a comment draft is
 * unsaved (GH #79). Default is to warn, unless the user has turned it off
 * in Settings.
 */

import { AppStateKey } from '@notecove/shared';
import { isElectron } from './platform';

export async function shouldWarnOnStateChangeWithUnsavedComment(): Promise<boolean> {
  if (!isElectron()) return true;
  const val = await window.electronAPI.appState.get(
    AppStateKey.WarnOnTaskStateChangeWithUnsavedComment
  );
  return val !== 'false';
}
