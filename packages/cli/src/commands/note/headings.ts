import { Command } from 'commander';
import { getConfigOrFail, getClient } from '../../utils/index.js';
import { NOTE_HEADINGS_FORMAT } from '../../utils/json-format.js';
import { jsonSchemaOption } from '../../utils/json-schema-option.js';
import { printJson, printJsonSchema } from '../../utils/json-schema-runtime.js';
import { NoteHeadingsResultSchema } from '@notecove/shared/schemas';

interface HeadingsOptions {
  json?: boolean;
  jsonFormat?: boolean;
  jsonSchema?: boolean;
}

export const headingsCommand = jsonSchemaOption(
  new Command('headings')
    .description('List headings for a note (IDs required for heading links)')
    .argument('<id>', 'Note ID')
    .option('--json', 'Output as JSON')
    .option('--json-format', 'Describe the --json output schema and exit')
).action(async (id: string, options: HeadingsOptions) => {
  if (options.jsonFormat) {
    console.log(NOTE_HEADINGS_FORMAT);
    return;
  }

  if (options.jsonSchema) {
    printJsonSchema(NoteHeadingsResultSchema);
    return;
  }

  const { config } = getConfigOrFail();
  const client = await getClient(config);

  const result = await client.getNoteHeadings(id);

  if (options.json) {
    printJson(NoteHeadingsResultSchema, result);
    return;
  }

  if (result.headings.length === 0) {
    console.log('No headings (note may not have been opened in the editor yet)');
    return;
  }

  for (const h of result.headings) {
    const indent = '  '.repeat(h.level - 1);
    console.log(`${indent}${h.id}\th${'#'.repeat(h.level)} ${h.text}`);
  }
});
