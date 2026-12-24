import { Command } from 'commander';
import { getConfigOrFail, getClient } from '../../utils/index.js';
import { jsonSchemaOption } from '../../utils/json-schema-option.js';
import { printJson, printJsonSchema } from '../../utils/json-schema-runtime.js';
import { SuccessResultSchema } from '@notecove/shared/schemas';
import chalk from 'chalk';

interface UpdateSmartFolderOptions {
  name?: string;
  icon?: string;
  tags?: string;
  itemTypes?: string;
  filterJson?: string;
  json?: boolean;
  jsonSchema?: boolean;
}

export function createUpdateCommand() {
  return jsonSchemaOption(
    new Command('update')
      .description('Update a smart folder')
      .argument('<id>', 'Smart folder ID')
      .option('--name <name>', 'New name')
      .option('--icon <icon>', 'New icon name')
      .option('--tags <tags>', 'Comma-separated tag names to include')
      .option('--item-types <types>', 'Comma-separated item types (note,task)')
      .option('--filter-json <json>', 'Full filter config as JSON (overrides other filter flags)')
      .option('--json', 'Output result as JSON')
  ).action(async (id: string, options: UpdateSmartFolderOptions) => {
    if (options.jsonSchema) {
      printJsonSchema(SuccessResultSchema);
      return;
    }

    const hasUpdate =
      options.name || options.icon || options.tags || options.itemTypes || options.filterJson;
    if (!hasUpdate) {
      console.error(
        chalk.red(
          'At least one update flag is required (--name, --icon, --tags, --item-types, --filter-json)'
        )
      );
      process.exit(1);
    }

    const { config } = getConfigOrFail();
    const client = await getClient(config);

    try {
      const updates: {
        name?: string;
        icon?: string;
        filter?: Record<string, unknown>;
      } = {};

      if (options.name) updates.name = options.name;
      if (options.icon) updates.icon = options.icon;

      if (options.filterJson) {
        updates.filter = JSON.parse(options.filterJson) as Record<string, unknown>;
      } else {
        const filter: Record<string, unknown> = {};
        let hasFilter = false;

        if (options.tags) {
          filter.tagFilter = { includeTagNames: options.tags.split(',').map((t) => t.trim()) };
          hasFilter = true;
        }

        if (options.itemTypes) {
          filter.itemTypes = options.itemTypes.split(',').map((t) => t.trim());
          hasFilter = true;
        }

        if (hasFilter) updates.filter = filter;
      }

      const result = await client.updateSmartFolder(id, updates);

      if (options.json) {
        printJson(SuccessResultSchema, result);
        return;
      }

      console.log(chalk.green('✓ Smart folder updated'));
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.error(chalk.red('Failed to update smart folder:'), message);
      process.exit(1);
    }
  });
}

export const updateCommand = createUpdateCommand();
