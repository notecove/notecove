import { Command } from 'commander';
import { getConfigOrFail, getClient } from '../../utils/index.js';
import chalk from 'chalk';
import { PROJECT_SHOW_FORMAT } from '../../utils/json-format.js';
import { summarizeFilter } from './board/filter-flags.js';
import { ProjectShowResponseSchema } from '@notecove/shared/schemas';
import { jsonSchemaOption } from '../../utils/json-schema-option.js';
import { printJson, printJsonSchema } from '../../utils/json-schema-runtime.js';

interface ShowProjectOptions {
  json?: boolean;
  jsonFormat?: boolean;
  jsonSchema?: boolean;
}

export const showCommand = jsonSchemaOption(new Command('show'))
  .description('Show project details')
  .argument('[slug-prefix]', 'Project slug prefix (e.g., PLAI)')
  .option('--json', 'Output as JSON')
  .option('--json-format', 'Describe the --json output schema and exit')
  .action(async (slugPrefix: string | undefined, options: ShowProjectOptions) => {
    if (options.jsonFormat) {
      console.log(PROJECT_SHOW_FORMAT);
      return;
    }
    if (options.jsonSchema) {
      printJsonSchema(ProjectShowResponseSchema);
      return;
    }
    if (!slugPrefix) {
      console.error("error: missing required argument 'slug-prefix'");
      process.exit(1);
    }
    const { config } = getConfigOrFail();
    const client = await getClient(config);

    try {
      const project = await client.getProject(slugPrefix);

      if (options.json) {
        printJson(ProjectShowResponseSchema, project);
        return;
      }

      console.log();
      console.log(chalk.bold(project.name));
      console.log(chalk.cyan(project.slugPrefix));
      if (project.description) {
        console.log(chalk.gray(project.description));
      }
      console.log();

      console.log(chalk.bold('Task Statistics:'));
      console.log(`  Active: ${chalk.green(project.activeTaskCount)}`);
      console.log(`  Total: ${chalk.gray(project.taskCount)}`);
      console.log();

      console.log(chalk.bold('Configuration:'));

      // List states with IDs and colors
      if (project.states && project.states.length > 0) {
        console.log(`  States (${project.states.length}):`);
        for (const state of project.states) {
          const terminal = state.isTerminal ? chalk.dim(' [terminal]') : '';
          console.log(
            `    ${chalk.dim(state.id)}  ${state.name}  ${chalk.dim(`(${state.color})`)}${terminal}`
          );
        }
      } else {
        console.log(`  States: ${project.stateCount}`);
      }

      // List types with IDs
      if (project.types && project.types.length > 0) {
        console.log(`  Types (${project.types.length}):`);
        for (const type of project.types) {
          const icon = type.icon ? ` ${type.icon}` : '';
          console.log(`    ${chalk.dim(type.id)}  ${type.name}${icon}`);
        }
      } else {
        console.log(`  Types: ${project.typeCount}`);
      }

      if (project.boards && project.boards.length > 0) {
        console.log(`  Boards (${project.boards.length}):`);
        for (const board of project.boards) {
          console.log(`    ${chalk.dim(board.id)}  ${board.name}  [${board.boardType}]`);
          for (const col of [...board.columns].sort((a, b) => a.order - b.order)) {
            const detail =
              board.boardType === 'state-based'
                ? `state ${col.stateId ?? '?'}`
                : `filter: ${summarizeFilter(col.filter)}`;
            console.log(`      ${chalk.dim(col.id)}  ${col.name}  ${chalk.dim(detail)}`);
          }
        }
      }
      console.log();

      console.log(chalk.bold('Metadata:'));
      console.log(`  Created: ${new Date(project.created).toLocaleString()}`);
      console.log(`  Modified: ${new Date(project.modified).toLocaleString()}`);
      console.log();
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.error(chalk.red('Failed to get project:'), message);
      process.exit(1);
    }
  });
