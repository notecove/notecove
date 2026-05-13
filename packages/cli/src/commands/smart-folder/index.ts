import { Command } from 'commander';
import { listCommand } from './list.js';
import { showCommand } from './show.js';
import { createCommand } from './create.js';
import { updateCommand } from './update.js';
import { queryCommand } from './query.js';
import { deleteCommand } from './delete.js';

function createSmartFolderCommand() {
  const smartFolder = new Command('smart-folder').description('Smart folder operations');

  smartFolder.addCommand(listCommand);
  smartFolder.addCommand(showCommand);
  smartFolder.addCommand(createCommand);
  smartFolder.addCommand(updateCommand);
  smartFolder.addCommand(queryCommand);
  smartFolder.addCommand(deleteCommand);

  return smartFolder;
}

export const smartFolderCommand = createSmartFolderCommand();
