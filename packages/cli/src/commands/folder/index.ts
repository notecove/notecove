import { Command } from 'commander';
import { listCommand } from './list.js';
import { showCommand } from './show.js';
import { createCommand } from './create.js';
import { renameCommand } from './rename.js';
import { moveCommand } from './move.js';
import { deleteCommand } from './delete.js';
import { openCommand } from './open.js';

export function createFolderCommand() {
  const folder = new Command('folder').description('Folder operations');

  folder.addCommand(listCommand);
  folder.addCommand(showCommand);
  folder.addCommand(createCommand);
  folder.addCommand(renameCommand);
  folder.addCommand(moveCommand);
  folder.addCommand(deleteCommand);
  folder.addCommand(openCommand);

  return folder;
}

export const folderCommand = createFolderCommand();
