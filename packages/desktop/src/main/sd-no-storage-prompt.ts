/**
 * Shown at startup when no storage directory is left to open (GH #42), e.g. the only one was
 * removed or is missing. Lets the user pick a folder to continue with, or quit.
 */

import { dirname } from 'path';

interface Deps {
  /** Encrypted copies the user chose to switch to; they are added (with their passphrase) once the app is open */
  suggestions?: { name: string; path: string }[];
  showMessageBox(options: {
    type: 'warning';
    title: string;
    message: string;
    detail: string;
    buttons: string[];
    defaultId: number;
    cancelId: number;
    noLink: true;
  }): Promise<{ response: number }>;
  showOpenDialog(options: {
    title: string;
    properties: ('openDirectory' | 'createDirectory')[];
    defaultPath?: string;
  }): Promise<{ canceled: boolean; filePaths: string[] }>;
  inspect(path: string): Promise<{ isSd: boolean; encrypted: boolean }>;
}

/** The folder to use as the profile's storage directory, or null if the user quits. */
export async function chooseReplacementSdFolder(deps: Deps): Promise<string | null> {
  // Test hook: native dialogs cannot be driven from e2e tests
  const forced = process.env['E2E_NO_SD_FOLDER'];
  if (process.env['NODE_ENV'] === 'test' && forced) return forced;

  const suggested = deps.suggestions?.[0];
  let detail =
    'There is no storage directory to open. Choose a folder to keep your notes in: an empty or new folder starts fresh, an existing unencrypted NoteCove folder is opened as is.';
  if (suggested) {
    detail += ` NoteCove will then ask for the passphrase of "${suggested.name}" so you can switch to it.`;
  }
  for (;;) {
    const { response } = await deps.showMessageBox({
      type: 'warning',
      title: 'No Storage Directory',
      message: 'NoteCove has no storage directory to open.',
      detail,
      buttons: ['Choose Folder…', 'Quit'],
      defaultId: 0,
      cancelId: 1,
      noLink: true,
    });
    if (response !== 0) return null;

    const picked = await deps.showOpenDialog({
      title: 'Choose Storage Folder',
      properties: ['openDirectory', 'createDirectory'],
      ...(suggested ? { defaultPath: dirname(suggested.path) } : {}),
    });
    const path = picked.canceled ? undefined : picked.filePaths[0];
    if (!path) continue;

    const found = await deps.inspect(path);
    if (found.isSd && found.encrypted) {
      detail =
        'That folder is an encrypted storage directory, which needs its passphrase. Choose another folder for now; once NoteCove is open you can add the encrypted one from Settings.';
      continue;
    }
    return path;
  }
}
