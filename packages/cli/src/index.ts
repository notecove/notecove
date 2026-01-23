#!/usr/bin/env node
import { Command } from 'commander';
import { profilesCommand } from './commands/profiles.js';
import { initCommand } from './commands/init.js';
import { taskCommand } from './commands/task/index.js';
import { projectCommand } from './commands/project/index.js';

const program = new Command();

program.name('notecove').description('Notecove CLI for task and note management').version('0.3.0');

// Add commands
program.addCommand(profilesCommand);
program.addCommand(initCommand);
program.addCommand(taskCommand);
program.addCommand(projectCommand);

program.parse();
