import { Command } from 'commander';
import { createCommand } from './create.js';
import { listCommand } from './list.js';
import { showCommand } from './show.js';
import { changeCommand } from './change.js';
import { deleteCommand } from './delete.js';
import { searchCommand } from './search.js';
import { readyCommand } from './ready.js';
import { commentsCommand } from './comments.js';
import { treeCommand } from './tree.js';
import { openCommand } from './open.js';
import { migrateSdMismatchesCommand } from './migrate-sd-mismatches.js';
import { createTaskHistoryCommand } from './history.js';
import { taskAttachmentsCommand, taskAttachmentCommand } from './attachments.js';
import { createInboundLinksCommand } from './inbound-links.js';
import { recentCommand } from './recent.js';
import { taskSimilarCommand } from './similar.js';

export const taskCommand = new Command('task')
  .description('Task management commands')
  .addCommand(createCommand)
  .addCommand(listCommand)
  .addCommand(showCommand)
  .addCommand(changeCommand)
  .addCommand(deleteCommand)
  .addCommand(searchCommand)
  .addCommand(readyCommand)
  .addCommand(recentCommand)
  .addCommand(commentsCommand)
  .addCommand(treeCommand)
  .addCommand(openCommand)
  .addCommand(migrateSdMismatchesCommand)
  .addCommand(createTaskHistoryCommand())
  .addCommand(taskAttachmentsCommand)
  .addCommand(taskAttachmentCommand)
  .addCommand(createInboundLinksCommand())
  .addCommand(taskSimilarCommand);
