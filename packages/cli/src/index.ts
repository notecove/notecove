#!/usr/bin/env node
import { Command } from 'commander';
import { profilesCommand } from './commands/profiles.js';
import { initCommand } from './commands/init.js';
import { debugCommand } from './commands/debug.js';
import { taskCommand } from './commands/task/index.js';
import { noteCommand } from './commands/note/index.js';
import { channelCommand } from './commands/channel/index.js';
import { folderCommand } from './commands/folder/index.js';
import { projectCommand } from './commands/project/index.js';
import { sdCommand } from './commands/sd/index.js';
import { searchCommand } from './commands/search.js';
import { openCommand } from './commands/open.js';
import { toolsCommand } from './commands/tools/index.js';
import { serveCommand } from './commands/serve.js';
import { installCliCommand } from './commands/install-cli.js';
import { installHeadlessCommand } from './commands/install-headless.js';
import { mcpCommand } from './commands/mcp/index.js';
import { agentInstructionsCommand, AGENT_HINT } from './commands/agent-instructions.js';
import { importCommand } from './commands/import/index.js';
import { recentCommand } from './commands/recent.js';
import { eventsCommand } from './commands/events.js';
import { activityCommand } from './commands/activity.js';
import { contextCommand } from './commands/context/index.js';
import { syncCommand } from './commands/sync/index.js';
import { syncAgentCommand } from './commands/sync-agent.js';
import { linkCommand } from './commands/link.js';
import { smartFolderCommand } from './commands/smart-folder/index.js';
import { setVerbose } from './utils/logger.js';
import { setExplicitConfigPath } from './config/notecove-file.js';
import { setExplicitTimeoutMs } from './config/timeout.js';
import { CLI_VERSION } from './version.js';
import chalk from 'chalk';

export { CLI_VERSION };

const program = new Command();

program
  .name('notecove')
  .description('Notecove CLI for task and note management')
  .version(CLI_VERSION)
  .option('-v, --verbose', 'Enable verbose logging')
  .option('--config <path>', 'Path to .notecove config file (overrides auto-discovery)')
  .option('--timeout <ms>', 'Request timeout in milliseconds (default: 30000)');

// Add commands
program.addCommand(profilesCommand);
program.addCommand(initCommand);
program.addCommand(debugCommand);
program.addCommand(taskCommand);
program.addCommand(noteCommand);
program.addCommand(channelCommand);
program.addCommand(folderCommand);
program.addCommand(projectCommand);
program.addCommand(sdCommand);
program.addCommand(searchCommand);
program.addCommand(openCommand);
program.addCommand(toolsCommand);
program.addCommand(serveCommand);
program.addCommand(installCliCommand);
program.addCommand(installHeadlessCommand);
program.addCommand(mcpCommand);
program.addCommand(agentInstructionsCommand);
program.addCommand(importCommand);
program.addCommand(recentCommand);
program.addCommand(eventsCommand);
program.addCommand(activityCommand);
program.addCommand(contextCommand);
program.addCommand(syncCommand);
program.addCommand(syncAgentCommand);
program.addCommand(linkCommand);
program.addCommand(smartFolderCommand);
program.addHelpText('after', AGENT_HINT);

// Set explicit config path before any command runs, so all commands use the right .notecove file.
program.hook('preAction', () => {
  const opts = program.opts<{ config?: string; verbose?: boolean; timeout?: string }>();
  if (opts.config) {
    setExplicitConfigPath(opts.config);
  }
  if (opts.verbose) {
    setVerbose(true);
  }
  if (opts.timeout) {
    const ms = Number(opts.timeout);
    if (!Number.isFinite(ms) || ms <= 0) {
      console.error(
        chalk.red(
          `Invalid --timeout value "${opts.timeout}": must be a positive number of milliseconds`
        )
      );
      process.exit(1);
    }
    setExplicitTimeoutMs(ms);
  }
});

// Force 'node' parsing mode (strip argv[0] + argv[1]).
// Without this, Commander detects process.versions.electron and switches to
// Electron mode (argv.slice(1)), which causes it to treat the script path as
// the command name and call unknownCommand() on every invocation.
program.parseAsync(undefined, { from: 'node' }).catch((err: unknown) => {
  const msg = err instanceof Error ? err.message : String(err);
  process.stderr.write(`notecove: fatal error: ${msg}\n`);
  process.exit(1);
});
