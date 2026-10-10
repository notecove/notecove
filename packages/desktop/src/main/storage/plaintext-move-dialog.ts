import { dialog } from 'electron';

/** Ask the user to confirm storing previously encrypted content unencrypted. */
export async function askPlaintextMoveConfirmation(
  sourceName: string,
  targetName: string
): Promise<boolean> {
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
