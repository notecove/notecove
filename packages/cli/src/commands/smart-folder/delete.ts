import { Command } from 'commander';
import { getConfigOrFail, getClient } from '../../utils/index.js';
import { jsonSchemaOption } from '../../utils/json-schema-option.js';
import { printJson, printJsonSchema } from '../../utils/json-schema-runtime.js';
import { SuccessResultSchema } from '@notecove/shared/schemas';
import chalk from 'chalk';
import readline from 'readline';

interface DeleteSmartFolderOptions {
  force?: boolean;
  json?: boolean;
  jsonSchema?: boolean;
}

export function createDeleteCommand() {
  return jsonSchemaOption(
    new Command('delete')
      .description('Delete a smart folder')
      .argument('<id>', 'Smart folder ID')
      .option('--force', 'Skip confirmation prompt')
      .option('--json', 'Output result as JSON')
  ).action(async (id: string, options: DeleteSmartFolderOptions) => {
    if (options.jsonSchema) {
      printJsonSchema(SuccessResultSchema);
      return;
    }

    const { config } = getConfigOrFail();
    const client = await getClient(config);

    try {
      if (!options.force && process.stdin.isTTY) {
        const rl = readline.createInterface({
          input: process.stdin,
          output: process.stdout,
        });

        const answer = await new Promise<string>((resolve) => {
          rl.question(`Delete smart folder ${chalk.bold(id)}? (y/N) `, resolve);
        });
        rl.close();

        if (!answer || !['y', 'yes'].includes(answer.toLowerCase())) {
          console.log('Deletion cancelled.');
          return;
        }
      }

      const result = await client.deleteSmartFolder(id);

      if (options.json) {
        printJson(SuccessResultSchema, result);
        return;
      }

      console.log(chalk.green(`✓ Smart folder deleted`));
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.error(chalk.red('Failed to delete smart folder:'), message);
      process.exit(1);
    }
  });
}

export const deleteCommand = createDeleteCommand();
