import { Command } from 'commander';
import fs from 'fs';
import path from 'path';
import { getConfigOrFail, getClient } from '../../utils/index.js';

const SUPPORTED_FORMATS = ['docx'] as const;
type ExportFormat = (typeof SUPPORTED_FORMATS)[number];

interface ExportOptions {
  format: string;
  output?: string;
  folder?: string;
  outputDir?: string;
}

function sanitizeFilename(title: string): string {
  return title.replace(/[/\\?%*:|"<>]/g, '-').trim() || 'untitled';
}

export const exportCommand = new Command('export')
  .description('Export a note to a file format')
  .argument('[id]', 'Note ID to export (omit when using --folder for batch)')
  .requiredOption('--format <format>', 'Export format (docx)')
  .option('--output <path>', 'Write output to file instead of stdout')
  .option('--folder <folderId>', 'Batch export all notes in folder (requires --output-dir)')
  .option('--output-dir <dir>', 'Directory for batch export output files')
  .action(async (id: string | undefined, options: ExportOptions) => {
    if (!SUPPORTED_FORMATS.includes(options.format as ExportFormat)) {
      console.error(
        `error: unsupported format "${options.format}". Supported: ${SUPPORTED_FORMATS.join(', ')}`
      );
      process.exit(1);
    }

    const { config } = getConfigOrFail();
    const client = await getClient(config);

    // Batch mode
    if (options.folder) {
      if (!options.outputDir) {
        console.error('error: --output-dir is required when using --folder for batch export');
        process.exit(1);
      }

      const { notes } = (await client.listNotes({ folderId: options.folder })) as {
        notes: Array<{ id: string; title: string }>;
      };

      let exported = 0;
      const errors: string[] = [];

      for (const note of notes) {
        try {
          const { data } = await client.requestBinary(`/cli/notes/${note.id}/export/docx`);
          const filename = `${sanitizeFilename(note.title || 'untitled')}.docx`;
          const outPath = path.join(options.outputDir, filename);
          fs.writeFileSync(outPath, data);
          exported++;
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);
          errors.push(`${note.id}: ${message}`);
        }
      }

      console.log(JSON.stringify({ exported, errors }));
      return;
    }

    // Single note mode
    if (!id) {
      console.error("error: missing required argument 'id'");
      process.exit(1);
    }

    try {
      const { data } = await client.requestBinary(`/cli/notes/${id}/export/docx`);

      if (options.output) {
        const outPath = path.resolve(options.output);
        fs.writeFileSync(outPath, data);
        console.log(JSON.stringify({ saved: outPath }));
      } else {
        process.stdout.write(data);
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.error('error: failed to export note', message);
      process.exit(1);
    }
  });
