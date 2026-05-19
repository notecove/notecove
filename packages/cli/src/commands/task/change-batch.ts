import * as fs from 'fs';
import type { APIClient } from '../../client/api-client.js';
import type { TaskResponse } from '../../types.js';
import { tryResolveSlug } from '../../utils/slug.js';

interface BatchOperation {
  slug: string;
  state?: string;
  parent?: string | null;
  title?: string;
  priority?: number;
  type?: string | null;
  block?: string[];
  unblock?: string[];
  discoveredFrom?: string;
}

interface BatchResult {
  slug: string;
  success: boolean;
  task?: TaskResponse;
  error?: string;
  warnings?: string[];
}

/**
 * Read and validate a batch operations file.
 * Returns the parsed array of operations or throws on invalid input.
 */
export function validateBatchFile(filePath: string): BatchOperation[] {
  const raw = fs.readFileSync(filePath, 'utf-8');

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    throw new Error(
      `Invalid JSON in batch file: ${err instanceof Error ? err.message : String(err)}`,
      { cause: err }
    );
  }

  if (!Array.isArray(parsed)) {
    throw new Error('Batch file must contain a JSON array of operations');
  }

  for (let i = 0; i < parsed.length; i++) {
    const item: unknown = parsed[i];
    if (typeof item !== 'object' || item === null || !('slug' in item)) {
      throw new Error(`Batch operation at index ${i} is missing required field "slug"`);
    }
  }

  return parsed as BatchOperation[];
}

/**
 * Execute a batch of task change operations.
 * Continues on failure (partial-apply semantics) — caller checks results for failures.
 */
export async function executeBatch(
  client: APIClient,
  operations: BatchOperation[]
): Promise<BatchResult[]> {
  const results: BatchResult[] = [];

  for (const op of operations) {
    const result = await executeOne(client, op);
    results.push(result);
  }

  return results;
}

async function executeOne(client: APIClient, op: BatchOperation): Promise<BatchResult> {
  const warnings: string[] = [];

  // Resolve the primary slug
  const resolved = await tryResolveSlug(client, op.slug);
  if ('error' in resolved) {
    return { slug: op.slug, success: false, error: resolved.error };
  }
  const taskId = resolved.taskId;

  try {
    // Build field updates
    const updates: {
      title?: string;
      stateId?: string;
      priority?: number;
      typeId?: string | null;
      parentTaskId?: string | null;
    } = {};
    let hasFieldUpdates = false;

    if (op.title !== undefined) {
      updates.title = op.title;
      hasFieldUpdates = true;
    }
    if (op.state !== undefined) {
      updates.stateId = op.state;
      hasFieldUpdates = true;
    }
    if (op.priority !== undefined) {
      updates.priority = op.priority;
      hasFieldUpdates = true;
    }
    if (op.type !== undefined) {
      updates.typeId = op.type;
      hasFieldUpdates = true;
    }
    if (op.parent === null) {
      updates.parentTaskId = null;
      hasFieldUpdates = true;
    } else if (op.parent !== undefined) {
      const parentResolved = await tryResolveSlug(client, op.parent);
      if ('error' in parentResolved) {
        return { slug: op.slug, success: false, error: `parent: ${parentResolved.error}` };
      }
      updates.parentTaskId = parentResolved.taskId;
      hasFieldUpdates = true;
    }

    if (hasFieldUpdates) {
      await client.updateTask(taskId, updates);
    }

    // Handle blocking relationships
    if (op.block && op.block.length > 0) {
      for (const blockerSlug of op.block) {
        const blockerResolved = await tryResolveSlug(client, blockerSlug);
        if ('error' in blockerResolved) {
          return { slug: op.slug, success: false, error: `block: ${blockerResolved.error}` };
        }
        const result = await client.addBlockingTask(taskId, blockerResolved.taskId);
        if (result.warning) {
          warnings.push(result.warning);
        }
      }
    }

    if (op.unblock && op.unblock.length > 0) {
      for (const blockerSlug of op.unblock) {
        const blockerResolved = await tryResolveSlug(client, blockerSlug);
        if ('error' in blockerResolved) {
          return { slug: op.slug, success: false, error: `unblock: ${blockerResolved.error}` };
        }
        await client.removeBlockingTask(taskId, blockerResolved.taskId);
      }
    }

    // Handle discovered-from
    if (op.discoveredFrom !== undefined) {
      const sourceResolved = await tryResolveSlug(client, op.discoveredFrom);
      if ('error' in sourceResolved) {
        return { slug: op.slug, success: false, error: `discoveredFrom: ${sourceResolved.error}` };
      }
      await client.addDiscoveredFrom(taskId, sourceResolved.taskId);
    }

    // Fetch the updated task for the result
    const task = await client.getTask(taskId);

    return {
      slug: op.slug,
      success: true,
      task,
      ...(warnings.length > 0 ? { warnings } : {}),
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return { slug: op.slug, success: false, error: message };
  }
}
