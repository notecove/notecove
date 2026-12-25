import { Command } from 'commander';
import { createCommand } from './create.js';
import { listCommand } from './list.js';
import { showCommand } from './show.js';
import { postCommand } from './post.js';
import { messagesCommand } from './messages.js';
import { replyCommand } from './reply.js';
import { reactCommand } from './react.js';
import { deleteCommand } from './delete.js';
import { restoreCommand } from './restore.js';
import { purgeCommand } from './purge.js';
import { editMessageCommand } from './edit-message.js';
import { deleteMessageCommand } from './delete-message.js';
import { exportCommand } from './export.js';
import { createChannelHistoryCommand } from './history.js';

export const channelCommand = new Command('channel')
  .description('Chat channel operations')
  .addCommand(createCommand)
  .addCommand(listCommand)
  .addCommand(showCommand)
  .addCommand(postCommand)
  .addCommand(messagesCommand)
  .addCommand(replyCommand)
  .addCommand(reactCommand)
  .addCommand(deleteCommand)
  .addCommand(restoreCommand)
  .addCommand(purgeCommand)
  .addCommand(editMessageCommand)
  .addCommand(deleteMessageCommand)
  .addCommand(exportCommand)
  .addCommand(createChannelHistoryCommand());
