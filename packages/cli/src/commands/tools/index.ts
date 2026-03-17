import { Command } from 'commander';
import { createReindexCommand } from './reindex.js';

export function createToolsCommand(): Command {
  const tools = new Command('tools').description('Maintenance and repair tools');

  tools.addCommand(createReindexCommand());

  return tools;
}

export const toolsCommand = createToolsCommand();
