import chalk from 'chalk';
import { getConfigOrFail, getClient } from './index.js';
import type { APIClient } from '../client/api-client.js';

/**
 * Runs the invariant tail shared by every `channel` CLI mutation subcommand
 * (create/post/edit-message/delete-message/delete/restore/purge/react/reply):
 * config/client setup, the try/catch with consistent error formatting, and
 * the success/failure console output. Each command still builds its own
 * `Command` (arguments/options) and still makes its own literal
 * `printJsonSchema(...)` / `printJson(...)` calls against its own result
 * schema - those stay in each command file because
 * `json-schema-coverage.test.ts` (gh#123 Phase 13) statically greps each
 * file's source for them to guarantee every --json command is wired to
 * --json-schema. Only the config/client/try-catch/success-failure envelope
 * was duplicated 7+ times verbatim (gh#131 code review Finding #10).
 *
 * `printResult` runs unconditionally when `json` is true, success or
 * failure, matching every command's pre-refactor behavior of printing the
 * raw result and returning (exit code 0) before the success/failure check.
 */
export async function runChannelMutationCommand<TResult extends { success: boolean }>(opts: {
  json?: boolean;
  /** Used as both the failure line ("Failed to X") and its catch-block prefix ("Failed to X:"). */
  failureMessage: string;
  call: (client: APIClient) => Promise<TResult>;
  printResult: (result: TResult) => void;
  onSuccess: (result: TResult) => void;
}): Promise<void> {
  const { config } = getConfigOrFail();
  const client = await getClient(config);

  try {
    const result = await opts.call(client);

    if (opts.json) {
      opts.printResult(result);
      return;
    }

    if (result.success) {
      opts.onSuccess(result);
    } else {
      console.error(chalk.red(opts.failureMessage));
      process.exit(1);
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error(chalk.red(`${opts.failureMessage}:`), message);
    process.exit(1);
  }
}
