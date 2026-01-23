import { Command } from 'commander';
import { listCommand } from './list.js';
import { showCommand } from './show.js';

export const projectCommand = new Command('project')
  .description('Project management commands')
  .addCommand(listCommand)
  .addCommand(showCommand);
