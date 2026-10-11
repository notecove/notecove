import { Command } from 'commander';
import { listCommand } from './list.js';
import { createCommand } from './create.js';
import { attachCommand } from './attach.js';
import { renameCommand } from './rename.js';
import { removeCommand } from './remove.js';

export const sdCommand = new Command('sd')
  .description('Storage directory management commands')
  .addCommand(listCommand)
  .addCommand(createCommand)
  .addCommand(attachCommand)
  .addCommand(renameCommand)
  .addCommand(removeCommand);
