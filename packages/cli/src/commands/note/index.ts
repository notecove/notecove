import { Command } from 'commander';
import { listCommand } from './list.js';
import { showCommand } from './show.js';
import { createCommand } from './create.js';
import { editCommand } from './edit.js';
import { deleteCommand } from './delete.js';
import { openCommand } from './open.js';
import { editorCommand } from './editor.js';
import { pinCommand, unpinCommand } from './pin.js';
import { noteCommentsCommand } from './comments.js';
import { createNoteHistoryCommand } from './history.js';
import { attachmentsCommand } from './attachments.js';
import { attachmentCommand } from './attachment-get.js';
import { headingsCommand } from './headings.js';
import { recentCommand } from './recent.js';
import { noteSimilarCommand } from './similar.js';
import { exportCommand } from './export.js';

export const noteCommand = new Command('note')
  .description('Note operations')
  .addCommand(listCommand)
  .addCommand(recentCommand)
  .addCommand(noteSimilarCommand)
  .addCommand(showCommand)
  .addCommand(createCommand)
  .addCommand(editCommand)
  .addCommand(deleteCommand)
  .addCommand(openCommand)
  .addCommand(editorCommand)
  .addCommand(pinCommand)
  .addCommand(unpinCommand)
  .addCommand(noteCommentsCommand)
  .addCommand(createNoteHistoryCommand())
  .addCommand(attachmentsCommand)
  .addCommand(attachmentCommand)
  .addCommand(headingsCommand)
  .addCommand(exportCommand);
