import { Command } from 'commander';
import chalk from 'chalk';
import fs from 'fs';
import path from 'path';
import {
  getConfigOrFail,
  getClient,
  getProjectSlug,
  resolveSlugOrExit,
} from '../../utils/index.js';
import { jsonSchemaOption } from '../../utils/json-schema-option.js';
import { printJson, printJsonSchema } from '../../utils/json-schema-runtime.js';
import { AttachmentAddResultSchema } from '@notecove/shared/schemas';

/** Map common file extensions to MIME types. */
const EXT_TO_MIME: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  heic: 'image/heic',
  heif: 'image/heif',
  svg: 'image/svg+xml',
  pdf: 'application/pdf',
  mp4: 'video/mp4',
  mov: 'video/quicktime',
  webm: 'video/webm',
  txt: 'text/plain',
  md: 'text/markdown',
  csv: 'text/csv',
  json: 'application/json',
  zip: 'application/zip',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
};

const IMAGE_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/gif',
  'image/webp',
  'image/heic',
  'image/heif',
  'image/svg+xml',
]);

/** Produce the markdown reference string for an uploaded attachment. */
export function buildMarkdownRef(filename: string, mimeType: string, attachmentId: string): string {
  if (IMAGE_MIMES.has(mimeType)) {
    return `![${filename}](${attachmentId})`;
  }
  return `[${filename}](${attachmentId})`;
}

interface AttachmentAddOptions {
  mimeType?: string;
  json?: boolean;
  jsonSchema?: boolean;
  project?: string;
}

/**
 * Shared factory for `note attachment add` and `task attachment add` commands.
 * @param itemType 'note' | 'task'
 */
export function createAttachmentAddCommand(itemType: 'note' | 'task'): Command {
  const idArgDescription =
    itemType === 'task'
      ? 'Task slug (e.g., ABC-123) or ID'
      : `${itemType.charAt(0).toUpperCase() + itemType.slice(1)} ID`;
  const command = new Command('add')
    .description(`Upload a file attachment to a ${itemType}`)
    .argument(`<${itemType}Id>`, idArgDescription)
    .argument('<file>', 'Path to file to upload')
    .option('--mime-type <type>', 'Override MIME type (detected from extension by default)')
    .option('--json', 'Output as JSON');
  if (itemType === 'task') {
    command.option('--project <slug>', 'Project slug prefix');
  }
  return jsonSchemaOption(command).action(
    async (itemIdArg: string, filePath: string, options: AttachmentAddOptions) => {
      if (options.jsonSchema) {
        printJsonSchema(AttachmentAddResultSchema);
        return;
      }

      if (!fs.existsSync(filePath)) {
        console.error(chalk.red(`Error: File not found: ${filePath}`));
        process.exit(1);
      }

      const ext = path.extname(filePath).toLowerCase().slice(1);
      const mimeType = options.mimeType ?? EXT_TO_MIME[ext] ?? 'application/octet-stream';

      const { config } = getConfigOrFail();
      const client = await getClient(config);

      // Notes have no slug system (bare IDs only); tasks do, and need resolving
      // the same way `task show` resolves a short slug to a real task ID first.
      let itemId = itemIdArg;
      if (itemType === 'task') {
        const projectSlug = getProjectSlug(config, options.project, itemIdArg);
        itemId = await resolveSlugOrExit(client, itemIdArg, projectSlug);
      }

      let result: Awaited<ReturnType<typeof client.uploadNoteAttachment>>;
      try {
        result =
          itemType === 'note'
            ? await client.uploadNoteAttachment(itemId, filePath, mimeType)
            : await client.uploadTaskAttachment(itemId, filePath, mimeType);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        console.error(chalk.red(`Error: ${msg}`));
        process.exit(1);
      }

      const markdownRef = buildMarkdownRef(result.filename, result.mimeType, result.attachmentId);

      if (options.json) {
        printJson(AttachmentAddResultSchema, {
          attachmentId: result.attachmentId,
          filename: result.filename,
          mimeType: result.mimeType,
          size: result.size,
          sdId: result.sdId,
          markdownRef,
        });
      } else {
        console.log(markdownRef);
      }
    }
  );
}
