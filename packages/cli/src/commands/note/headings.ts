import { Command } from 'commander';
import { getConfigOrFail, getClient } from '../../utils/index.js';
import { NOTE_HEADINGS_FORMAT } from '../../utils/json-format.js';

interface HeadingsOptions {
  json?: boolean;
  jsonFormat?: boolean;
}

export const headingsCommand = new Command('headings')
  .description('List headings for a note (IDs required for heading links)')
  .argument('<id>', 'Note ID')
  .option('--json', 'Output as JSON')
  .option('--json-format', 'Describe the --json output schema and exit')
  .action(async (id: string, options: HeadingsOptions) => {
    if (options.jsonFormat) {
      console.log(NOTE_HEADINGS_FORMAT);
      return;
    }

    const { config } = getConfigOrFail();
    const client = await getClient(config);

    const result = await client.getNoteHeadings(id);

    if (options.json) {
      console.log(JSON.stringify(result, null, 2));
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
