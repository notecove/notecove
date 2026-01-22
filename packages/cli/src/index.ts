#!/usr/bin/env node
import { Command } from 'commander';
import { profilesCommand } from './commands/profiles.js';
import { initCommand } from './commands/init.js';
import { taskCommand } from './commands/task/index.js';

const program = new Command();

program.name('notecove').description('Notecove CLI for task and note management').version('0.3.0');

// Add commands
program.addCommand(profilesCommand);
program.addCommand(initCommand);
program.addCommand(taskCommand);

const projectCommand = program.command('project').description('Project management commands');

projectCommand
  .command('list')
  .description('List projects')
  .action(() => {
    console.log('notecove project list - coming soon (Phase 6.6)');
  });

program.parse();
