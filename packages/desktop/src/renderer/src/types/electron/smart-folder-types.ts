/**
 * Smart Folder Type Definitions for Renderer
 */

import type { FilterConfig, SortConfig } from '@notecove/shared';

/** Smart folder SQLite cache data (used for list/get operations) */
export interface SmartFolderCacheData {
  id: string;
  sdId: string;
  name: string;
  icon: string;
  filterJson: string;
  sortJson: string;
  created: number;
  modified: number;
  deleted: boolean;
  order: number;
}

/** Smart folder full data (returned from create/duplicate) */
export interface SmartFolderData {
  id: string;
  name: string;
  icon: string;
  filter: FilterConfig;
  sort: SortConfig;
  sdId: string;
  created: number;
  modified: number;
  deleted: boolean;
  order: number;
}

// Re-export filter/sort types for use in electron.d.ts
export type { FilterConfig, SortConfig };
