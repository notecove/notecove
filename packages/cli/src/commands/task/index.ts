import { Command } from 'commander';
import { createCommand } from './create.js';
import { listCommand } from './list.js';
import { showCommand } from './show.js';

export const taskCommand = new Command('task')
  .description('Task management commands')
  .addCommand(createCommand)
  .addCommand(listCommand)
  .addCommand(showCommand);
