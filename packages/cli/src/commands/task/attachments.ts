import { Command } from 'commander';
import {
  getConfigOrFail,
  getClient,
  getProjectSlug,
  resolveSlugOrExit,
} from '../../utils/index.js';
import fs from 'fs';
import path from 'path';
import { createAttachmentAddCommand, buildMarkdownRef } from '../note/attachment-add.js';
import { jsonSchemaOption } from '../../utils/json-schema-option.js';
import { printJson, printJsonSchema } from '../../utils/json-schema-runtime.js';
import { AttachmentListResponseSchema } from '@notecove/shared/schemas';

interface TaskAttachmentsOptions {
  json?: boolean;
  jsonSchema?: boolean;
  project?: string;
}

export const taskAttachmentsCommand = jsonSchemaOption(
  new Command('attachments')
    .description('List attachments on a task')
    .argument('<id>', 'Task slug (e.g., ABC-123) or ID')
    .option('--json', 'Output as JSON')
    .option('--project <slug>', 'Project slug prefix')
).action(async (id: string, options: TaskAttachmentsOptions) => {
  if (options.jsonSchema) {
    printJsonSchema(AttachmentListResponseSchema);
    return;
  }

  const { config } = getConfigOrFail();
  const projectSlug = getProjectSlug(config, options.project, id);
  const client = await getClient(config);
  const taskId = await resolveSlugOrExit(client, id, projectSlug);

  const result = await client.getTaskAttachments(taskId);

  if (options.json) {
    printJson(AttachmentListResponseSchema, result);
    return;
  }

  if (result.attachments.length === 0) {
    console.log('No attachments');
    return;
  }

  for (const att of result.attachments) {
    const filename = att.filename ?? att.alt ?? att.attachmentId;
    const mimeType = att.mimeType ?? 'application/octet-stream';
    const ref = att.markdownRef ?? buildMarkdownRef(filename, mimeType, att.attachmentId);
    const anchorStatus = att.anchored === false ? 'unanchored' : 'anchored';
    console.log(`${att.type}\t${att.attachmentId}\t${filename}\t${ref}\t${anchorStatus}`);
  }
});

interface TaskAttachmentGetOptions {
  output?: string;
  project?: string;
}

const taskAttachmentGetCommand = new Command('get')
  .description('Download an attachment from a task')
  .argument('<taskId>', 'Task slug (e.g., ABC-123) or ID')
  .argument('<attachmentId>', 'Attachment ID')
  .option(
    '--output <path>',
    'Write to this file path (default: attachment filename in current directory)'
  )
  .option('--project <slug>', 'Project slug prefix')
  .action(async (taskIdArg: string, attachmentId: string, options: TaskAttachmentGetOptions) => {
    const { config } = getConfigOrFail();
    const projectSlug = getProjectSlug(config, options.project, taskIdArg);
    const client = await getClient(config);
    const taskId = await resolveSlugOrExit(client, taskIdArg, projectSlug);

    const { data, contentType } = await client.downloadTaskAttachment(taskId, attachmentId);

    let outputPath: string;
    if (options.output) {
      outputPath = options.output;
    } else {
      let filename: string | undefined;
      try {
        const list = await client.getTaskAttachments(taskId);
        const att = list.attachments.find((a) => a.attachmentId === attachmentId);
        filename = att?.filename;
      } catch {
        // ignore — fall back to deriving from Content-Type
      }

      if (!filename) {
        const mimeToExt: Record<string, string> = {
          'image/png': 'png',
          'image/jpeg': 'jpg',
          'image/gif': 'gif',
          'image/webp': 'webp',
          'image/heic': 'heic',
          'application/pdf': 'pdf',
          'video/mp4': 'mp4',
          'video/quicktime': 'mov',
          'video/webm': 'webm',
        };
        const baseMime = contentType.split(';')[0].trim();
        const ext = mimeToExt[baseMime] ?? 'bin';
        filename = `${attachmentId}.${ext}`;
      }

      outputPath = path.join(process.cwd(), filename);
    }

    fs.writeFileSync(outputPath, data);
    console.log(outputPath);
  });

export const taskAttachmentCommand = new Command('attachment')
  .description('Task attachment operations')
  .addCommand(taskAttachmentGetCommand)
  .addCommand(createAttachmentAddCommand('task'));
