import { Command } from 'commander';
import { getConfigOrFail, getClient } from '../../utils/index.js';
import fs from 'fs';
import path from 'path';

interface AttachmentGetOptions {
  output?: string;
}

export const attachmentGetCommand = new Command('get')
  .description('Download an attachment from a note')
  .argument('<noteId>', 'Note ID')
  .argument('<attachmentId>', 'Attachment ID')
  .option(
    '--output <path>',
    'Write to this file path (default: attachment filename in current directory)'
  )
  .action(async (noteId: string, attachmentId: string, options: AttachmentGetOptions) => {
    const { config } = getConfigOrFail();
    const client = await getClient(config);

    const { data, contentType } = await client.downloadNoteAttachment(noteId, attachmentId);

    // Determine output path
    let outputPath: string;
    if (options.output) {
      outputPath = options.output;
    } else {
      // Try to get the filename from the list endpoint
      let filename: string | undefined;
      try {
        const list = await client.getNoteAttachments(noteId);
        const att = list.attachments.find((a) => a.attachmentId === attachmentId);
        filename = att?.filename;
      } catch {
        // ignore — fall back to deriving from Content-Type
      }

      if (!filename) {
        // Derive extension from Content-Type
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

import { createAttachmentAddCommand } from './attachment-add.js';

export const attachmentCommand = new Command('attachment')
  .description('Attachment operations')
  .addCommand(attachmentGetCommand)
  .addCommand(createAttachmentAddCommand('note'));
