import { Command } from 'commander';
import { getConfigOrFail, getClient } from '../../utils/index.js';
import chalk from 'chalk';

interface ChangeProjectOptions {
  json?: boolean;
  // State operations
  addState?: boolean;
  updateState?: string;
  removeState?: string;
  stateId?: string;
  stateName?: string;
  stateColor?: string;
  terminal?: boolean;
  // Type operations
  addType?: boolean;
  updateType?: string;
  removeType?: string;
  typeId?: string;
  typeName?: string;
  icon?: string;
  // Shared
  order?: number;
}

export function createChangeCommand() {
  return (
    new Command('change')
      .description('Change project configuration (states and types)')
      .argument('<slug-prefix>', 'Project slug prefix (e.g., PLAI)')
      // State operations
      .option('--add-state', 'Add a new state')
      .option('--update-state <state-id>', 'Update an existing state by ID')
      .option('--remove-state <state-id>', 'Remove a state by ID')
      .option('--state-id <id>', 'State ID (for --add-state)')
      .option('--state-name <name>', 'State name')
      .option('--state-color <color>', 'State color (e.g., #8B5CF6)')
      .option('--terminal', 'Mark state as terminal (completed tasks)')
      .option('--no-terminal', 'Unmark state as terminal')
      .option('--order <n>', 'Display order position (integer)', parseInt)
      // Type operations
      .option('--add-type', 'Add a new task type')
      .option('--update-type <type-id>', 'Update an existing type by ID')
      .option('--remove-type <type-id>', 'Remove a type by ID')
      .option('--type-id <id>', 'Type ID (for --add-type)')
      .option('--type-name <name>', 'Type name')
      .option('--icon <icon>', 'Type icon (emoji)')
      // Output
      .option('--json', 'Output as JSON')
      .action(async (slugPrefix: string, options: ChangeProjectOptions) => {
        const { config } = getConfigOrFail();
        const client = await getClient(config);

        try {
          let body: Record<string, unknown>;

          if (options.addState) {
            if (!options.stateId || !options.stateName || !options.stateColor) {
              console.error(
                chalk.red('--add-state requires --state-id, --state-name, and --state-color')
              );
              process.exit(1);
            }
            body = {
              operation: 'addState',
              state: {
                id: options.stateId,
                name: options.stateName,
                color: options.stateColor,
                isTerminal: options.terminal ?? false,
                ...(options.order !== undefined ? { order: options.order } : {}),
              },
            };
          } else if (options.updateState) {
            const updates: Record<string, unknown> = {};
            if (options.stateName !== undefined) updates['name'] = options.stateName;
            if (options.stateColor !== undefined) updates['color'] = options.stateColor;
            if (options.terminal !== undefined) updates['isTerminal'] = options.terminal;
            if (options.order !== undefined) updates['order'] = options.order;
            if (Object.keys(updates).length === 0) {
              console.error(
                chalk.red(
                  '--update-state requires at least one of: --state-name, --state-color, --terminal/--no-terminal, --order'
                )
              );
              process.exit(1);
            }
            body = { operation: 'updateState', stateId: options.updateState, updates };
          } else if (options.removeState) {
            body = { operation: 'removeState', stateId: options.removeState };
          } else if (options.addType) {
            if (!options.typeId || !options.typeName) {
              console.error(chalk.red('--add-type requires --type-id and --type-name'));
              process.exit(1);
            }
            body = {
              operation: 'addType',
              type: {
                id: options.typeId,
                name: options.typeName,
                ...(options.icon ? { icon: options.icon } : {}),
                ...(options.order !== undefined ? { order: options.order } : {}),
              },
            };
          } else if (options.updateType) {
            const updates: Record<string, unknown> = {};
            if (options.typeName !== undefined) updates['name'] = options.typeName;
            if (options.icon !== undefined) updates['icon'] = options.icon;
            if (options.order !== undefined) updates['order'] = options.order;
            if (Object.keys(updates).length === 0) {
              console.error(
                chalk.red('--update-type requires at least one of: --type-name, --icon, --order')
              );
              process.exit(1);
            }
            body = { operation: 'updateType', typeId: options.updateType, updates };
          } else if (options.removeType) {
            body = { operation: 'removeType', typeId: options.removeType };
          } else {
            console.error(
              chalk.red(
                'Specify an operation: --add-state, --update-state, --remove-state, --add-type, --update-type, or --remove-type'
              )
            );
            process.exit(1);
          }

          const result = await client.changeProject(slugPrefix, body);

          if (options.json) {
            console.log(JSON.stringify(result, null, 2));
            return;
          }

          console.log(chalk.green(`✓ Project ${slugPrefix} updated`));
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);
          console.error(chalk.red('Failed to change project:'), message);
          process.exit(1);
        }
      })
  );
}

export const changeCommand = createChangeCommand();
