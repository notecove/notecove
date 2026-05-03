import { Command } from 'commander';
import { createStatusCommand } from './status.js';

export const syncCommand = new Command('sync')
  .description('Nearby sync (MPC) management commands')
  .addCommand(createStatusCommand());
