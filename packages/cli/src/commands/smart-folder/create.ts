import { Command } from 'commander';
import { getConfigOrFail, getClient } from '../../utils/index.js';
import { jsonSchemaOption } from '../../utils/json-schema-option.js';
import { printJson, printJsonSchema } from '../../utils/json-schema-runtime.js';
import { SmartFolderSchema } from '@notecove/shared/schemas';
import chalk from 'chalk';

interface CreateSmartFolderOptions {
  sd?: string;
  icon?: string;
  tags?: string;
  itemTypes?: string;
  filterJson?: string;
  json?: boolean;
  jsonSchema?: boolean;
}

function buildFilter(options: CreateSmartFolderOptions): Record<string, unknown> | undefined {
  if (options.filterJson) {
    return JSON.parse(options.filterJson) as Record<string, unknown>;
  }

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

  return hasFilter ? filter : undefined;
}

export function createCreateCommand() {
  return jsonSchemaOption(
    new Command('create')
      .description('Create a smart folder')
      .argument('<name>', 'Smart folder name')
      .option('--sd <sdId>', 'Storage directory ID')
      .option('--icon <icon>', 'Icon name')
      .option('--tags <tags>', 'Comma-separated tag names to include')
      .option('--item-types <types>', 'Comma-separated item types (note,task)')
      .option('--filter-json <json>', 'Full filter config as JSON (overrides other filter flags)')
      .option('--json', 'Output created smart folder as JSON')
  ).action(async (name: string, options: CreateSmartFolderOptions) => {
    if (options.jsonSchema) {
      printJsonSchema(SmartFolderSchema);
      return;
    }

    if (!options.sd) {
      console.error(chalk.red('--sd <sdId> is required'));
      process.exit(1);
    }

    const { config } = getConfigOrFail();
    const client = await getClient(config);

    try {
      const params: {
        sdId: string;
        name: string;
        icon?: string;
        filter?: Record<string, unknown>;
      } = {
        sdId: options.sd,
        name,
      };

      if (options.icon) params.icon = options.icon;

      const filter = buildFilter(options);
      if (filter) params.filter = filter;

      const result = await client.createSmartFolder(params);

      if (options.json) {
        printJson(SmartFolderSchema, result.smartFolder);
        return;
      }

      const sf = result.smartFolder;
      console.log(chalk.green('✓ Smart folder created'));
      console.log(chalk.dim(`ID: ${sf.id}`));
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.error(chalk.red('Failed to create smart folder:'), message);
      process.exit(1);
    }
  });
}

export const createCommand = createCreateCommand();
