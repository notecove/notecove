import { Command } from 'commander';
import { getConfigOrFail, getClient } from '../../utils/index.js';
import chalk from 'chalk';

/**
 * Factory: creates a fresh Command instance each call.
 * Commander Command objects are stateful — option values persist across
 * parseAsync calls on the same instance. Using a factory ensures test
 * isolation when tests share the module.
 */
export function createNoteHistoryCommand(): Command {
  const historyCommand = new Command('history').description('View and manage note edit history');

  // ---------------------------------------------------------------------------
  // list
  // ---------------------------------------------------------------------------

  historyCommand
    .command('list')
    .description('List editing sessions for a note')
    .argument('<note-id>', 'Note ID')
    .option('--json', 'Output as JSON')
    .action(async (noteId: string, options: { json?: boolean }) => {
      const { config } = getConfigOrFail();
      const client = await getClient(config);

      const sessions = await client.getNoteHistorySessions(noteId);

      if (options.json) {
        console.log(JSON.stringify(sessions, null, 2));
        return;
      }

      if (sessions.length === 0) {
        console.log(chalk.yellow('No history found for this note'));
        return;
      }

      console.log(
        chalk.bold(`\nHistory for note ${chalk.cyan(noteId)} (${sessions.length} sessions):\n`)
      );

      for (const session of sessions) {
        const start = new Date(session.startTime).toLocaleString();
        const end = new Date(session.endTime).toLocaleString();
        const tagNames = session.tags.map((t: { name: string }) => t.name).join(', ');

        console.log(chalk.gray(`Session: ${session.id}`));
        console.log(`  ${start} – ${end}`);
        console.log(`  ${session.updateCount} updates · ${session.instanceIds.join(', ')}`);
        if (tagNames) {
          console.log(`  ${chalk.cyan('Tags: ' + tagNames)}`);
        }
        console.log();
      }
    });

  // ---------------------------------------------------------------------------
  // diff
  // ---------------------------------------------------------------------------

  historyCommand
    .command('diff')
    .description('Show diff between two history points')
    .argument('<note-id>', 'Note ID')
    .requiredOption('--from <timestamp>', 'Starting timestamp (ms since epoch)', (val: string) =>
      parseInt(val, 10)
    )
    .requiredOption('--to <timestamp>', 'Ending timestamp (ms since epoch)', (val: string) =>
      parseInt(val, 10)
    )
    .option('--json', 'Output as JSON')
    .action(async (noteId: string, options: { from: number; to: number; json?: boolean }) => {
      const { config } = getConfigOrFail();
      const client = await getClient(config);

      const diff = await client.getNoteHistoryDiff(noteId, options.from, options.to);

      if (options.json) {
        console.log(JSON.stringify(diff, null, 2));
        return;
      }

      console.log(chalk.bold(`\nDiff for note ${chalk.cyan(noteId)}:\n`));

      for (const hunk of diff.hunks) {
        if (hunk.type === 'insert') {
          console.log(chalk.green(hunk.text));
        } else if (hunk.type === 'delete') {
          console.log(chalk.red(hunk.text));
        } else {
          console.log(hunk.text);
        }
      }
    });

  // ---------------------------------------------------------------------------
  // tag
  // ---------------------------------------------------------------------------

  const tagCommand = new Command('tag').description('Manage revision tags on a note');
  historyCommand.addCommand(tagCommand);

  // tag list
  tagCommand
    .command('list')
    .description('List revision tags on a note')
    .argument('<note-id>', 'Note ID')
    .option('--json', 'Output as JSON')
    .action(async (noteId: string, options: { json?: boolean }) => {
      const { config } = getConfigOrFail();
      const client = await getClient(config);

      const tags = await client.getNoteHistoryTags(noteId);

      if (options.json) {
        console.log(JSON.stringify(tags, null, 2));
        return;
      }

      if (tags.length === 0) {
        console.log(chalk.yellow('No tags found for this note'));
        return;
      }

      console.log(chalk.bold(`\nTags for note ${chalk.cyan(noteId)}:\n`));
      for (const tag of tags) {
        const date = new Date(tag.createdAt).toLocaleString();
        console.log(`  ${chalk.cyan(tag.id)}  ${chalk.bold(tag.name)}  ${chalk.gray(date)}`);
      }
    });

  // tag create
  tagCommand
    .command('create')
    .description('Create a revision tag')
    .argument('<note-id>', 'Note ID')
    .argument('<name>', 'Tag name')
    .option('--at <timestamp>', 'Timestamp to tag (defaults to current state)', (val: string) =>
      parseInt(val, 10)
    )
    .action(async (noteId: string, name: string, options: { at?: number }) => {
      const { config } = getConfigOrFail();
      const client = await getClient(config);

      const tag =
        options.at !== undefined
          ? await client.createNoteHistoryTag(noteId, name, options.at)
          : await client.createNoteHistoryTag(noteId, name);
      console.log(chalk.green(`Created tag: ${tag.id}  "${tag.name}"`));
    });

  // tag delete
  tagCommand
    .command('delete')
    .description('Delete a revision tag')
    .argument('<note-id>', 'Note ID')
    .argument('<tag-id>', 'Tag ID')
    .action(async (noteId: string, tagId: string) => {
      const { config } = getConfigOrFail();
      const client = await getClient(config);

      await client.deleteNoteHistoryTag(noteId, tagId);
      console.log(chalk.green(`Deleted tag ${tagId}`));
    });

  // ---------------------------------------------------------------------------
  // restore
  // ---------------------------------------------------------------------------

  historyCommand
    .command('restore')
    .description('Restore note to a historical state')
    .argument('<note-id>', 'Note ID')
    .requiredOption('--at <timestamp>', 'Timestamp to restore to (ms since epoch)', (val: string) =>
      parseInt(val, 10)
    )
    .option('--force', 'Skip confirmation prompt')
    .action(async (noteId: string, options: { at: number; force?: boolean }) => {
      const { config } = getConfigOrFail();
      const client = await getClient(config);

      if (!options.force) {
        const date = new Date(options.at).toLocaleString();
        // In non-interactive mode, just warn; TTY check for real confirmation would go here
        console.log(
          chalk.yellow(
            `Warning: This will restore note ${noteId} to state at ${date}. Use --force to confirm.`
          )
        );
        process.exit(1);
      }

      await client.restoreNoteAtTimestamp(noteId, options.at);
      console.log(
        chalk.green(`Restored note ${noteId} to state at ${new Date(options.at).toLocaleString()}`)
      );
    });

  // ---------------------------------------------------------------------------
  // duplicate
  // ---------------------------------------------------------------------------

  historyCommand
    .command('duplicate')
    .description('Duplicate a note at a historical state')
    .argument('<note-id>', 'Note ID')
    .requiredOption(
      '--at <timestamp>',
      'Timestamp to duplicate from (ms since epoch)',
      (val: string) => parseInt(val, 10)
    )
    .option('--suffix <str>', 'Title suffix for the duplicate', ' (copy)')
    .action(async (noteId: string, options: { at: number; suffix: string }) => {
      const { config } = getConfigOrFail();
      const client = await getClient(config);

      const result = await client.duplicateNoteAtTimestamp(noteId, options.at, options.suffix);
      console.log(chalk.green(`Created duplicate: ${result.id}`));
    });

  return historyCommand;
}

export const noteHistoryCommand = createNoteHistoryCommand();
