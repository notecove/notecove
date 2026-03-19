import { Command } from 'commander';
import { createCommand } from './create.js';
import { listCommand } from './list.js';
import { showCommand } from './show.js';
import { changeCommand } from './change.js';

export const projectCommand = new Command('project')
  .description('Project management commands')
  .addCommand(createCommand)
  .addCommand(listCommand)
  .addCommand(showCommand)
  .addCommand(changeCommand);
