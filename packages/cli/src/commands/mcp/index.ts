/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access */
import { Command } from 'commander';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import chalk from 'chalk';
import { createMcpServer } from './server.js';
import { startPortServer } from './port-server.js';
import { buildPrintConfig } from './print-config.js';
import { buildMcpbPackage, findBundlePath } from './package-builder.js';
import { ensureMcpSecret, findNotecoveConfig } from '../../config/notecove-file.js';

/**
 * Apply a config path override from the --config-path CLI flag.
 *
 * Sets NOTECOVE_CONFIG_PATH so the rest of the codebase picks it up via
 * findNotecoveConfig(). Silently ignores empty values and unsubstituted
 * DXT placeholders (e.g. "${user_config.notecove_config_path}") so that
 * leaving the field blank in Claude Desktop's extension settings is safe.
 */
export function applyConfigPath(configPath: string | undefined): void {
  if (configPath && !configPath.startsWith('${')) {
    process.env.NOTECOVE_CONFIG_PATH = configPath;
  }
}

export const mcpCommand = new Command('mcp')
  .description('Start an MCP server for AI assistant integration')
  .option('--port <n>', 'Listen on TCP port instead of stdio', parseInt)
  .option('--host <addr>', 'Host to bind when using --port (default: 127.0.0.1)', '127.0.0.1')
  .option('--print-config', 'Print Claude Desktop config snippet and exit')
  .option(
    '--config-path <path>',
    'Path to .notecove config file (overrides NOTECOVE_CONFIG_PATH env var)'
  )
  .option('--package', 'Emit a .mcpb bundle for one-click Claude Desktop installation')
  .option(
    '--package-debug',
    'Like --package but wraps entry in a diagnostic shim that logs to ~/notecove-mcp-debug.log'
  )
  .action(
    async (options: {
      port?: number;
      host: string;
      printConfig?: boolean;
      configPath?: string;
      package?: boolean;
      packageDebug?: boolean;
    }) => {
      applyConfigPath(options.configPath);

      if (options.printConfig) {
        runPrintConfig(options.port, options.host);
        return;
      }

      if (options.packageDebug) {
        await runPackage({ debug: true });
        return;
      }

      if (options.package) {
        await runPackage();
        return;
      }

      if (options.port !== undefined) {
        await runPortMode(options.port, options.host);
        return;
      }

      await runStdioMode();
    }
  );

async function runStdioMode(): Promise<void> {
  const server = createMcpServer();
  const transport = new StdioServerTransport();

  // Await transport close so the process stays alive until the client disconnects.
  // Without this, runStdioMode() returns immediately after connect() and the
  // event loop may drain before any messages arrive (observed in Claude Desktop's
  // nodeHost.js UtilityProcess environment).
  const closedPromise = new Promise<void>((resolve) => {
    transport.onclose = () => resolve();
  });

  await server.connect(transport);
  await closedPromise;
}

async function runPortMode(port: number, host: string): Promise<void> {
  let secret: string;
  try {
    secret = ensureMcpSecret();
  } catch (err) {
    console.error(chalk.red('Error:'), err instanceof Error ? err.message : String(err));
    process.exit(1);
  }

  const { server, port: boundPort } = await startPortServer({ port, host, secret });
  console.error(chalk.green(`✓ MCP server listening on http://${host}:${boundPort}/mcp`));

  // Keep running until SIGINT/SIGTERM
  await new Promise<void>((resolve) => {
    process.on('SIGINT', () => {
      server.close();
      resolve();
    });
    process.on('SIGTERM', () => {
      server.close();
      resolve();
    });
  });
}

function runPrintConfig(port?: number, host?: string): void {
  let secret: string | undefined;
  if (port !== undefined) {
    const configResult = findNotecoveConfig();
    secret = configResult?.config.mcpSecret;
    if (!secret) {
      console.error(
        chalk.yellow('No MCP secret found. Run `notecove mcp --port` once to generate one.')
      );
    }
  }

  const binaryPath = process.argv[1] ?? 'notecove';
  const output = buildPrintConfig({ binaryPath, port, host, secret });
  console.log(output);
}

async function runPackage({ debug = false } = {}): Promise<void> {
  let bundlePath: string;
  try {
    bundlePath = findBundlePath();
  } catch (err) {
    console.error(chalk.red('Error:'), err instanceof Error ? err.message : String(err));
    process.exit(1);
  }

  const outputPath = 'notecove-mcp.mcpb';
  try {
    await buildMcpbPackage({ bundlePath, outputPath, debug });
    console.log(chalk.green(`✓ Package created: ${outputPath}${debug ? ' (debug)' : ''}`));
    if (debug) {
      console.log(chalk.yellow('  Debug log will be written to ~/notecove-mcp-debug.log'));
    }
  } catch (err) {
    console.error(
      chalk.red('Error building package:'),
      err instanceof Error ? err.message : String(err)
    );
    process.exit(1);
  }
}
