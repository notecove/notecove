import { Command } from 'commander';
import { getConfigOrFail, getClient } from '../../utils/index.js';
import { jsonSchemaOption } from '../../utils/json-schema-option.js';
import { printJson, printJsonSchema } from '../../utils/json-schema-runtime.js';
import { SmartFolderSchema } from '@notecove/shared/schemas';
import chalk from 'chalk';

interface ShowSmartFolderOptions {
  json?: boolean;
  jsonSchema?: boolean;
}

export function createShowCommand() {
  return jsonSchemaOption(
    new Command('show')
      .description('Show smart folder details')
      .argument('<id>', 'Smart folder ID')
      .option('--json', 'Output as JSON')
  ).action(async (id: string, options: ShowSmartFolderOptions) => {
    if (options.jsonSchema) {
      printJsonSchema(SmartFolderSchema);
      return;
    }

    const { config } = getConfigOrFail();
    const client = await getClient(config);

    try {
      const result = await client.getSmartFolder(id);
      const sf = result.smartFolder;

      if (options.json) {
        printJson(SmartFolderSchema, sf);
        return;
      }

      const icon = sf.icon ? `${sf.icon} ` : '';
      console.log(`${icon}${chalk.bold(sf.name)}`);
      console.log(chalk.dim(`ID:   ${sf.id}`));
      console.log(chalk.dim(`SD:   ${sf.sdId}`));

      console.log();
      console.log(chalk.bold('Filter:'));
      if (sf.filter.itemTypes) console.log(`  Item types: ${JSON.stringify(sf.filter.itemTypes)}`);
      if (sf.filter.textSearch) console.log(`  Text search: ${sf.filter.textSearch}`);
      if (sf.filter.tagFilter) console.log(`  Tags: ${JSON.stringify(sf.filter.tagFilter)}`);

      console.log();
      console.log(chalk.bold('Sort:'));
      console.log(`  ${sf.sort.field} ${sf.sort.direction}`);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.error(chalk.red('Failed to get smart folder:'), message);
      process.exit(1);
    }
  });
}

export const showCommand = createShowCommand();
