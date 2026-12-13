/**
 * Projects a SQLite `SmartFolderCache` row (filter/sort stored as JSON
 * strings — see packages/desktop/src/main/database/smart-folder-repository.ts)
 * to the public `SmartFolderResponse` shape (see
 * packages/shared/src/schemas/smart-folder.ts), parsing filterJson/sortJson
 * into filter/sort objects so GET /cli/smart-folders and GET
 * /cli/smart-folders/:id match the shape POST /cli/smart-folders already
 * returns from the CRDT layer (gh#123 Phase 9 finding: these endpoints used
 * to return two incompatible "smart folder" shapes).
 */
import type { SmartFolderCache } from '../database/smart-folder-repository.js';
import type { SmartFolderResponse } from '@notecove/shared/schemas';

export function toSmartFolderResponse(cache: SmartFolderCache): SmartFolderResponse {
  return {
    id: cache.id,
    name: cache.name,
    icon: cache.icon as SmartFolderResponse['icon'],
    filter: JSON.parse(cache.filterJson) as SmartFolderResponse['filter'],
    sort: JSON.parse(cache.sortJson) as SmartFolderResponse['sort'],
    sdId: cache.sdId,
    created: cache.created,
    modified: cache.modified,
    deleted: cache.deleted,
    order: cache.order,
  };
}
