import { Command } from 'commander';
import { createCommand } from './create.js';
import { listCommand } from './list.js';
import { showCommand } from './show.js';
import { changeCommand } from './change.js';
import { searchCommand } from './search.js';
import { readyCommand } from './ready.js';
import { commentsCommand } from './comments.js';

export const taskCommand = new Command('task')
  .description('Task management commands')
  .addCommand(createCommand)
  .addCommand(listCommand)
  .addCommand(showCommand)
  .addCommand(changeCommand)
  .addCommand(searchCommand)
  .addCommand(readyCommand)
  .addCommand(commentsCommand);
