import { Command } from 'commander';
import { createCommand } from './create.js';
import { listCommand } from './list.js';
import { showCommand } from './show.js';
import { postCommand } from './post.js';
import { messagesCommand } from './messages.js';
import { replyCommand } from './reply.js';
import { reactCommand } from './react.js';

export const channelCommand = new Command('channel')
  .description('Chat channel operations')
  .addCommand(createCommand)
  .addCommand(listCommand)
  .addCommand(showCommand)
  .addCommand(postCommand)
  .addCommand(messagesCommand)
  .addCommand(replyCommand)
  .addCommand(reactCommand);
