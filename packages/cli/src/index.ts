#!/usr/bin/env node
import { Command } from 'commander';
import { profilesCommand } from './commands/profiles.js';

const program = new Command();

program
  .name('notecove')
  .description('Notecove CLI for task and note management')
  .version('0.3.0');

// Add commands
program.addCommand(profilesCommand);

// Placeholder commands - will be implemented in later sections
program
  .command('init')
  .description('Initialize Notecove CLI in the current directory')
  .action(() => {
    console.log('notecove init - coming soon in section 5.4.2');
  });

const taskCommand = program
  .command('task')
  .description('Task management commands');

taskCommand
  .command('list')
  .description('List tasks')
  .action(() => {
    console.log('notecove task list - coming soon in Phase 6');
  });

const projectCommand = program
  .command('project')
  .description('Project management commands');

projectCommand
  .command('list')
  .description('List projects')
  .action(() => {
    console.log('notecove project list - coming soon in Phase 6');
  });

program.parse();
