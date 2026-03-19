#!/usr/bin/env node
import { Command } from 'commander';
import { profilesCommand } from './commands/profiles.js';
import { initCommand } from './commands/init.js';
import { debugCommand } from './commands/debug.js';
import { taskCommand } from './commands/task/index.js';
import { noteCommand } from './commands/note/index.js';
import { folderCommand } from './commands/folder/index.js';
import { projectCommand } from './commands/project/index.js';
import { sdCommand } from './commands/sd/index.js';
import { searchCommand } from './commands/search.js';
import { openCommand } from './commands/open.js';
import { toolsCommand } from './commands/tools/index.js';
import { serveCommand } from './commands/serve.js';
import { setVerbose } from './utils/logger.js';
import { CLI_VERSION } from './version.js';

export { CLI_VERSION };

const program = new Command();

program
  .name('notecove')
  .description('Notecove CLI for task and note management')
  .version(CLI_VERSION)
  .option('-v, --verbose', 'Enable verbose logging');

// Add commands
program.addCommand(profilesCommand);
program.addCommand(initCommand);
program.addCommand(debugCommand);
program.addCommand(taskCommand);
program.addCommand(noteCommand);
program.addCommand(folderCommand);
program.addCommand(projectCommand);
program.addCommand(sdCommand);
program.addCommand(searchCommand);
program.addCommand(openCommand);
program.addCommand(toolsCommand);
program.addCommand(serveCommand);

program.parse();

// Set verbose flag for logging
const opts = program.opts();
if (opts.verbose) {
  setVerbose(true);
}
