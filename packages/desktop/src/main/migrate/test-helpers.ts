/**
 * Test Helpers for Migration Tests
 *
 * Shared utilities for migration test files
 */

import * as fs from 'fs/promises';
import * as path from 'path';
import type { MediaHashMapping } from './types';

/**
 * Save media hash mapping to file (for tests)
 */
export async function saveMediaHashMapping(
  sdPath: string,
  mapping: MediaHashMapping[]
): Promise<void> {
  const mappingPath = path.join(sdPath, '.media-migration-map.json');
  await fs.writeFile(mappingPath, JSON.stringify(mapping, null, 2), 'utf8');
}
