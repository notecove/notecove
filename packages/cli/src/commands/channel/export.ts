import { Command } from 'commander';
import fs from 'fs';
import path from 'path';
import { getConfigOrFail, getClient } from '../../utils/index.js';

const SUPPORTED_FORMATS = ['markdown', 'json'] as const;
type ExportFormat = (typeof SUPPORTED_FORMATS)[number];

interface ExportOptions {
  format: string;
  output?: string;
}

export const exportCommand = new Command('export')
  .description('Export a chat channel transcript to a file')
  .argument('<id>', 'Channel ID to export')
  .requiredOption('--format <format>', 'Export format (markdown, json)')
  .option('--output <path>', 'Write output to file instead of stdout')
  .action(async (id: string, options: ExportOptions) => {
    if (!SUPPORTED_FORMATS.includes(options.format as ExportFormat)) {
      console.error(
        `error: unsupported format "${options.format}". Supported: ${SUPPORTED_FORMATS.join(', ')}`
      );
      process.exit(1);
    }

    const { config } = getConfigOrFail();
    const client = await getClient(config);

    try {
      const { data } = await client.requestBinary(`/cli/channels/${id}/export/${options.format}`);

      if (options.output) {
        const outPath = path.resolve(options.output);
        fs.writeFileSync(outPath, data);
        console.log(JSON.stringify({ saved: outPath }));
      } else {
        process.stdout.write(data);
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.error('error: failed to export channel', message);
      process.exit(1);
    }
  });
