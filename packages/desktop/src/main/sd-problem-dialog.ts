/**
 * The question asked at startup about a storage directory that is missing or was migrated
 * to an encrypted copy (GH #42).
 */

import { basename } from 'path';
import type { SdProblemChoice, SdProblemInfo } from './sd-problem-resolver';

interface SdLike {
  name: string;
  path: string;
}

export interface SdProblemDialog {
  message: string;
  detail: string;
  buttons: string[];
  /** The choice behind each button, same order */
  choices: SdProblemChoice[];
  defaultId: number;
  cancelId: number;
}

export function buildSdProblemDialog(info: SdProblemInfo<SdLike>): SdProblemDialog {
  const { sd, kind, encryptedSibling } = info;
  const message =
    kind === 'frozen'
      ? `"${sd.name}" was converted to an encrypted copy and is now read-only.`
      : `"${sd.name}" could not be found.`;

  const lines = [`Path: ${sd.path}`];
  if (encryptedSibling) {
    lines.push(
      '',
      `An encrypted copy was found at:\n${encryptedSibling}`,
      'Using it replaces this storage directory in your profile. You will need its passphrase or recovery key.'
    );
  }
  lines.push(
    '',
    'Removing it only takes it out of this profile; no files are deleted.',
    kind === 'frozen'
      ? 'Opening it read-only keeps your notes visible but nothing can be changed.'
      : 'If the folder is on a drive that is not connected, choose "Skip for now" and reconnect it.'
  );

  const buttons: string[] = [];
  const choices: SdProblemChoice[] = [];
  if (encryptedSibling) {
    buttons.push(`Use "${basename(encryptedSibling)}"`);
    choices.push('use-encrypted');
  }
  buttons.push('Remove from this profile');
  choices.push('remove');
  buttons.push(kind === 'frozen' ? 'Open read-only' : 'Skip for now');
  choices.push('skip');

  return {
    message,
    detail: lines.join('\n'),
    buttons,
    choices,
    defaultId: encryptedSibling ? 0 : choices.indexOf('skip'),
    cancelId: choices.indexOf('skip'),
  };
}

type ShowMessageBox = (options: {
  type: 'question';
  title: string;
  message: string;
  detail: string;
  buttons: string[];
  defaultId: number;
  cancelId: number;
  noLink: true;
}) => Promise<{ response: number }>;

const VALID: readonly SdProblemChoice[] = ['use-encrypted', 'remove', 'skip'];

/** Ask the user. In tests the answer can come from E2E_SD_PROBLEM_ANSWER (native dialogs cannot be driven). */
export async function promptSdProblem(
  info: SdProblemInfo<SdLike>,
  showMessageBox: ShowMessageBox
): Promise<SdProblemChoice> {
  const forced = process.env['E2E_SD_PROBLEM_ANSWER'] as SdProblemChoice | undefined;
  if (process.env['NODE_ENV'] === 'test' && forced && VALID.includes(forced)) return forced;

  const d = buildSdProblemDialog(info);
  const { response } = await showMessageBox({
    type: 'question',
    title: 'Storage Directory Unavailable',
    message: d.message,
    detail: d.detail,
    buttons: d.buttons,
    defaultId: d.defaultId,
    cancelId: d.cancelId,
    noLink: true,
  });
  return d.choices[response] ?? 'skip';
}
