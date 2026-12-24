import { Command } from 'commander';
import { getConfigOrFail, getClient } from '../../utils/index.js';
import { jsonSchemaOption } from '../../utils/json-schema-option.js';
import { printJson, printJsonSchema } from '../../utils/json-schema-runtime.js';
import { SmartFolderQueryResponseSchema } from '@notecove/shared/schemas';
import chalk from 'chalk';

interface QuerySmartFolderOptions {
  limit?: string;
  json?: boolean;
  jsonSchema?: boolean;
}

export function createQueryCommand() {
  return jsonSchemaOption(
    new Command('query')
      .description('Run a smart folder query and return matching items')
      .argument('<id>', 'Smart folder ID')
      .option('--limit <n>', 'Maximum number of results')
      .option('--json', 'Output as JSON')
  ).action(async (id: string, options: QuerySmartFolderOptions) => {
    if (options.jsonSchema) {
      printJsonSchema(SmartFolderQueryResponseSchema);
      return;
    }

    const { config } = getConfigOrFail();
    const client = await getClient(config);

    try {
      const limit = options.limit ? parseInt(options.limit, 10) : undefined;
      const result = await client.querySmartFolder(id, limit);

      if (options.json) {
        printJson(SmartFolderQueryResponseSchema, result.results);
        return;
      }

      if (result.results.length === 0) {
        console.log(chalk.dim('No results'));
        return;
      }

      for (const item of result.results) {
        console.log(`${chalk.bold(item.title)} ${chalk.dim(`(${item.id})`)}`);
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.error(chalk.red('Failed to query smart folder:'), message);
      process.exit(1);
    }
  });
}

export const queryCommand = createQueryCommand();
