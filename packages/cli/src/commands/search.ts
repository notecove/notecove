import { Command } from 'commander';
import chalk from 'chalk';
import { getConfigOrFail, getClient } from '../utils/index.js';
import { SEARCH_FORMAT } from '../utils/json-format.js';

interface SearchOptions {
  type?: 'all' | 'notes' | 'tasks';
  folder?: string;
  limit?: number;
  offset?: number;
  json?: boolean;
  jsonFormat?: boolean;
}

/**
 * Factory function to create a fresh search command instance.
 * Prevents Commander.js state leakage between tests.
 */
export function createSearchCommand(): Command {
  return new Command('search')
    .description('Search notes and tasks (default limit: 50; use --limit / --offset to paginate)')
    .argument('[query]', 'Search query')
    .option('--type <type>', 'Type to search (all|notes|tasks)', 'all')
    .option('--folder <id>', 'Filter by folder ID')
    .option('--limit <n>', 'Limit number of results', (val) => parseInt(val, 10), 50)
    .option(
      '--offset <n>',
      'Number of records to skip (for pagination; e.g. --offset 50 --limit 50 gets records 51-100)',
      (val) => parseInt(val, 10),
      0
    )
    .option('--json', 'Output as JSON')
    .option('--json-format', 'Describe the --json output schema and exit')
    .action(async (query: string | undefined, options: SearchOptions) => {
      if (options.jsonFormat) {
        console.log(SEARCH_FORMAT);
        return;
      }
      if (!query) {
        console.error("error: missing required argument 'query'");
        process.exit(1);
      }
      const { config } = getConfigOrFail();
      const client = await getClient(config);

      try {
        const results = await client.search(query, {
          type: options.type,
          folderId: options.folder,
          limit: options.limit,
          offset: options.offset,
        });

        if (options.json) {
          console.log(JSON.stringify(results, null, 2));
          return;
        }

        // Human-readable output
        if (results.length === 0) {
          console.log(chalk.dim(`No results found for "${query}"`));
          return;
        }

        console.log(chalk.bold(`\nSearch results for "${query}":\n`));

        for (const result of results) {
          // Type indicator
          const typeLabel = result.type === 'note' ? chalk.blue('[Note]') : chalk.green('[Task]');

          // Truncate ID for display
          const shortId = result.id.substring(0, 8);

          // Title line
          console.log(`${typeLabel} ${chalk.cyan(shortId)}  ${chalk.bold(result.title)}`);

          // Snippet (indented, dimmed)
          if (result.snippet) {
            const snippetLines = result.snippet.split('\n');
            for (const line of snippetLines) {
              if (line.trim()) {
                console.log(chalk.dim(`  ${line.trim()}`));
              }
            }
          }

          console.log(''); // Empty line between results
        }

        // Summary
        console.log(chalk.dim(`\nShowing ${results.length} result(s)`));

        if (results.length >= (options.limit ?? 50)) {
          const nextOffset = (options.offset ?? 0) + results.length;
          console.log(
            chalk.yellow(
              `⚠  Showing ${results.length} results (limit reached). Use --offset ${nextOffset} --limit ${options.limit ?? 50} to get the next page, or increase --limit.`
            )
          );
        }
      } catch (error: unknown) {
        console.error(
          chalk.red('Failed to search:'),
          error instanceof Error ? error.message : String(error)
        );
        process.exit(1);
      }
    });
}

export const searchCommand = createSearchCommand();
