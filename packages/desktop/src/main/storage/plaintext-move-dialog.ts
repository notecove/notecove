// Not a top-level value import: a real top-level `import ... from 'electron'` would be a
// static require evaluated at module load, which crashes the packaged headless daemon (no
// node_modules/electron there) even though this function is only reachable from GUI-only IPC
// task handlers that headless mode never calls. `dialog` is required lazily below instead.

/** Ask the user to confirm storing previously encrypted content unencrypted. */
export async function askPlaintextMoveConfirmation(
  sourceName: string,
  targetName: string
): Promise<boolean> {
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- see import comment above
  const { dialog } = require('electron') as typeof import('electron');
  const { response } = await dialog.showMessageBox({
    type: 'warning',
    title: 'Move to an unencrypted storage directory?',
    message: `"${targetName}" is not encrypted.`,
    detail:
      `Moving this item out of "${sourceName}" will store its content unencrypted in "${targetName}". ` +
      "A copy stays in the encrypted directory's Recently Deleted until it is emptied.",
    buttons: ['Cancel', 'Move Unencrypted'],
    defaultId: 0,
    cancelId: 0,
  });
  return response === 1;
}
