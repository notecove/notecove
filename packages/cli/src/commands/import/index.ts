import { Command } from 'commander';
import { appleNotesCommand } from './apple-notes.js';

export const importCommand = new Command('import')
  .description('Import notes from external sources')
  .addCommand(appleNotesCommand);
