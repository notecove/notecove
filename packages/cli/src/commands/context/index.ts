import { Command } from 'commander';
import { createSnapshotCommand } from './snapshot.js';

function createContextCommand() {
  const context = new Command('context').description('Context and temporal insight commands');

  context.addCommand(createSnapshotCommand());

  return context;
}

export const contextCommand = createContextCommand();
