/**
 * iOS Bridge Project Operations
 *
 * Projects CRDT operations for the iOS bridge.
 */

import * as Y from 'yjs';
import * as lib0 from 'lib0';
import { ProjectsDoc } from '../crdt/index.js';
import type { ProjectsInfo } from './types.js';
import type { KanbanBoardConfig, KanbanColumnConfig } from '../types/project-types.js';
import { base64ToUint8Array, uint8ArrayToBase64, decodeVarintAt } from './utils.js';
import { parseLogFilenameHelper } from './file-utils.js';
import { openProjectsDocs, projectsVectorClocks } from './state.js';

/**
 * Write-ahead validation: check ProjectsDoc entry count integrity.
 * Throws if the entry count has dropped below its high-water mark.
 */
function assertNoEntryCountViolation(projectsDoc: ProjectsDoc, operation: string): void {
  if (projectsDoc.hasEntryCountViolation()) {
    throw new Error(
      `[CRDT-INTEGRITY] ProjectsDoc entry count violation after ${operation} ` +
        `(${projectsDoc.getEntryCount()} < ${projectsDoc.getEntryCountHighWaterMark()}). ` +
        `Refusing to persist to prevent data loss.`
    );
  }
}

/**
 * Create a new projects document.
 */
export function createProjectsDoc(sdId: string): void {
  console.log(`[createProjectsDoc] Called with sdId: ${sdId}`);
  try {
    // If already open, just return (idempotent)
    if (openProjectsDocs.has(sdId)) {
      console.log(`[createProjectsDoc] ProjectsDoc already open for sdId: ${sdId}`);
      return;
    }

    console.log(`[createProjectsDoc] Creating new ProjectsDoc for sdId: ${sdId}`);
    const projectsDoc = ProjectsDoc.create(sdId);
    console.log(`[createProjectsDoc] ProjectsDoc.create returned:`, projectsDoc);

    openProjectsDocs.set(sdId, projectsDoc);
    console.log(
      `[createProjectsDoc] ProjectsDoc created and added to map. Total docs: ${openProjectsDocs.size}`
    );
    console.log(`[createProjectsDoc] Verification - has(sdId): ${openProjectsDocs.has(sdId)}`);
  } catch (error) {
    console.error(`[createProjectsDoc] ERROR:`, error);
    throw error;
  }
}

/**
 * Create a projects document with a specific GUID.
 */
export function createProjectsDocWithGuid(sdId: string, guid: string): void {
  // If already open, just return (idempotent)
  if (openProjectsDocs.has(sdId)) {
    return;
  }

  console.log(`[ios-bridge] Creating ProjectsDoc with requested GUID: ${guid}`);
  const doc = new Y.Doc({ guid });
  console.log(`[ios-bridge] Doc created, actual doc.guid: ${doc.guid}`);
  const projectsDoc = new ProjectsDoc(sdId, doc);
  openProjectsDocs.set(sdId, projectsDoc);
}

/**
 * Load a projects document from state.
 */
export function loadProjectsDoc(sdId: string, stateBase64: string): void {
  if (openProjectsDocs.has(sdId)) {
    throw new Error(`ProjectsDoc for SD ${sdId} is already open`);
  }

  const stateBytes = base64ToUint8Array(stateBase64);
  const projectsDoc = ProjectsDoc.fromUpdate(sdId, stateBytes);
  openProjectsDocs.set(sdId, projectsDoc);
}

/**
 * Parse a projects log file and apply all records with vector clock tracking.
 * When filename is provided, tracks sequence numbers per instance for startup verification.
 */
export function applyProjectsLogFile(
  sdId: string,
  logFileBase64: string,
  filename?: string
): number {
  console.log(`[ios-bridge] applyProjectsLogFile called for SD: ${sdId}`);
  const projectsDoc = openProjectsDocs.get(sdId);
  if (!projectsDoc) {
    throw new Error(`ProjectsDoc for SD ${sdId} is not open`);
  }

  const logFileBytes = base64ToUint8Array(logFileBase64);
  console.log(`[ios-bridge] Parsing log file with ${logFileBytes.length} bytes`);

  // Validate we have at least header
  if (logFileBytes.length < 5) {
    throw new Error('Log file too short (need at least 5 bytes for header)');
  }

  // Parse log file header (5 bytes) - read bytes manually for big-endian
  const magic =
    (logFileBytes[0] << 24) | (logFileBytes[1] << 16) | (logFileBytes[2] << 8) | logFileBytes[3];
  const version = logFileBytes[4];

  console.log(`[ios-bridge] Log file magic: 0x${magic.toString(16)}, version: ${version}`);

  if (magic !== 0x4e434c47) {
    // "NCLG"
    throw new Error(`Invalid log file magic: 0x${magic.toString(16)}`);
  }

  if (version !== 1) {
    throw new Error(`Unsupported log file version: ${version}`);
  }

  // Set up vector clock tracking if filename provided
  let instanceId: string | null = null;
  let startSequence = 0;
  let clock: Record<string, { sequence: number; offset: number; file: string }> | undefined;

  if (filename) {
    const parsedFilename = parseLogFilenameHelper(filename);
    if (parsedFilename) {
      instanceId = parsedFilename.instanceId;
      clock = projectsVectorClocks.get(sdId);
      if (!clock) {
        clock = {};
        projectsVectorClocks.set(sdId, clock);
      }

      const existingEntry = clock[instanceId];
      if (existingEntry && existingEntry.file === filename) {
        startSequence = existingEntry.sequence;
      } else if (existingEntry && filename <= existingEntry.file) {
        return 0; // Older file, skip entirely
      }
    }
  }

  // Parse records starting after header (byte 5)
  let offset = 5;
  let recordCount = 0;
  let maxSequence = startSequence;

  while (offset < logFileBytes.length) {
    try {
      // Read length prefix (varint)
      const lengthResult = decodeVarintAt(logFileBytes, offset);
      const payloadLength = lengthResult.value;
      offset += lengthResult.bytesRead;

      // Check for termination sentinel (length = 0)
      if (payloadLength === 0) {
        console.log(`[ios-bridge] Found termination sentinel at offset ${offset}`);
        break;
      }

      // Verify we have enough bytes for payload
      if (offset + payloadLength > logFileBytes.length) {
        throw new Error(
          `Truncated record: need ${payloadLength} bytes, have ${logFileBytes.length - offset}`
        );
      }

      // Read timestamp (8 bytes, big-endian) - skip it, we don't need it
      offset += 8;

      // Read sequence (varint)
      const sequenceResult = decodeVarintAt(logFileBytes, offset);
      const sequence = sequenceResult.value;
      offset += sequenceResult.bytesRead;

      // Calculate data length (remaining bytes in payload)
      const dataLength = payloadLength - 8 - sequenceResult.bytesRead;
      const updateData = logFileBytes.slice(offset, offset + dataLength);
      offset += dataLength;

      // Skip records already tracked by vector clock
      if (instanceId && sequence <= startSequence) {
        continue;
      }

      console.log(`[ios-bridge] Record ${recordCount + 1}: seq=${sequence}, dataLen=${dataLength}`);

      // Apply the update
      projectsDoc.applyUpdate(updateData);
      recordCount++;

      if (sequence > maxSequence) {
        maxSequence = sequence;
      }
    } catch (error) {
      console.log('[ios-bridge] End of log file or error:', error);
      break;
    }
  }

  // Update vector clock
  if (instanceId && clock && maxSequence > startSequence) {
    clock[instanceId] = {
      sequence: maxSequence,
      offset: logFileBytes.length,
      file: filename!,
    };
  }

  console.log(`[ios-bridge] Applied ${recordCount} records from log file`);
  return recordCount;
}

/**
 * Get the vector clock for the projects document as JSON.
 */
export function getProjectsVectorClock(sdId: string): string {
  const clock = projectsVectorClocks.get(sdId);
  if (!clock) {
    return '{}';
  }
  return JSON.stringify(clock);
}

/**
 * Apply an update to a projects document.
 */
export function applyProjectsUpdate(sdId: string, updateBase64: string): void {
  console.log(`[ios-bridge] applyProjectsUpdate called for SD: ${sdId}`);
  const projectsDoc = openProjectsDocs.get(sdId);
  if (!projectsDoc) {
    throw new Error(`ProjectsDoc for SD ${sdId} is not open`);
  }

  console.log(`[ios-bridge] Current doc.guid: ${projectsDoc.doc.guid}`);

  const updateBytes = base64ToUint8Array(updateBase64);
  console.log(`[ios-bridge] Applying update with ${updateBytes.length} bytes`);

  // Decode the update to see what GUID it expects
  try {
    const decoder = new lib0.decoding.Decoder(updateBytes);
    const messageType = lib0.decoding.readVarUint(decoder);
    console.log(`[ios-bridge] Update message type: ${messageType}`);

    // Try to read the origin (this is a heuristic - may not always work)
    if (messageType === 0) {
      // Y.messageSync
      const syncMessageType = lib0.decoding.readVarUint(decoder);
      console.log(`[ios-bridge] Sync message type: ${syncMessageType}`);
    }
  } catch (e) {
    console.log('[ios-bridge] Could not decode update metadata:', e);
  }

  try {
    projectsDoc.applyUpdate(updateBytes);
    console.log(`[ios-bridge] Update applied successfully`);
    console.log(`[ios-bridge] Doc.guid after apply: ${projectsDoc.doc.guid}`);
  } catch (error) {
    console.log('[ios-bridge] ERROR applying update:', error);
    throw error;
  }

  // Log the state after applying update
  const projectsMap = projectsDoc.doc.getMap('projects');
  console.log(`[ios-bridge] After update, projects map has ${projectsMap.size} entries`);

  if (projectsMap.size > 0) {
    for (const [key] of projectsMap) {
      const projectData = projectsMap.get(key);
      console.log(`[ios-bridge]   Project key: ${key}, type: ${typeof projectData}`);
    }
  } else {
    console.log(`[ios-bridge]   WARNING: Projects map is empty!`);

    // Check all maps in the document
    const allMaps = projectsDoc.doc.share;
    console.log(`[ios-bridge]   Document has ${allMaps.size} top-level maps:`);
    for (const [mapName] of allMaps) {
      const item = allMaps.get(mapName);
      if (item instanceof Y.Map) {
        console.log(`[ios-bridge]     - ${mapName} (YMap, size: ${item.size})`);
      } else {
        console.log(`[ios-bridge]     - ${mapName} (type: ${item?.constructor.name})`);
      }
    }
  }
}

/**
 * Get projects document state as base64.
 */
export function getProjectsState(sdId: string): string {
  const projectsDoc = openProjectsDocs.get(sdId);
  if (!projectsDoc) {
    throw new Error(`ProjectsDoc for SD ${sdId} is not open`);
  }

  const stateBytes = projectsDoc.encodeStateAsUpdate();
  return uint8ArrayToBase64(stateBytes);
}

/**
 * Extract all projects with their configurations.
 */
export function extractProjects(sdId: string): ProjectsInfo {
  console.log(`[ios-bridge] extractProjects called for SD: ${sdId}`);
  const projectsDoc = openProjectsDocs.get(sdId);
  if (!projectsDoc) {
    throw new Error(`ProjectsDoc for SD ${sdId} is not open`);
  }

  console.log(`[ios-bridge] ProjectsDoc found for SD: ${sdId}`);
  const allProjects = projectsDoc.extractAllProjects();
  console.log(`[ios-bridge] extractAllProjects returned ${allProjects.length} projects`);

  // Extract full project data with nested configs
  const projects = allProjects.map((project) => {
    const states = projectsDoc.extractStates(project.id);
    const types = projectsDoc.extractTypes(project.id);
    const boards = projectsDoc.extractBoards(project.id);

    return {
      id: project.id,
      name: project.name,
      slugPrefix: project.slugPrefix,
      sdId: project.sdId,
      description: project.description,
      defaultFolderId: project.defaultFolderId,
      deleted: project.deleted,
      purged: project.purged,
      created: project.created,
      modified: project.modified,
      states: states.map((s) => ({
        id: s.id,
        name: s.name,
        color: s.color,
        isTerminal: s.isTerminal,
        order: s.order,
      })),
      types: types.map((t) => ({
        id: t.id,
        name: t.name,
        icon: t.icon,
        order: t.order,
      })),
      boards: boards.map((b) => ({
        id: b.id,
        name: b.name,
        boardType: b.boardType,
        columns: b.columns.map((c) => ({
          id: c.id,
          name: c.name,
          stateId: c.stateId,
          filter: c.filter,
          color: c.color,
          order: c.order,
        })),
      })),
    };
  });

  return { projects };
}

/**
 * Create a new project with states, types, and boards.
 */
export function createProject(
  sdId: string,
  projectId: string,
  name: string,
  slugPrefix: string,
  description: string | null,
  defaultFolderId: string | null,
  states: Array<{ id: string; name: string; color: string; isTerminal: boolean; order: number }>,
  types: Array<{ id: string; name: string; icon: string | null; order: number }>,
  boards: Array<{
    id: string;
    name: string;
    boardType: 'state-based' | 'custom';
    columns: Array<{
      id: string;
      name: string;
      stateId: string;
      filter: string | null;
      color: string | null;
      order: number;
    }>;
  }>
): string {
  try {
    console.log(`[createProject] Called with sdId: ${sdId}, projectId: ${projectId}`);
    console.log(`[createProject] openProjectsDocs.size: ${openProjectsDocs.size}`);
    console.log(`[createProject] openProjectsDocs.has(sdId): ${openProjectsDocs.has(sdId)}`);

    // Debug: log all keys in the map
    console.log(
      `[createProject] All keys in openProjectsDocs:`,
      Array.from(openProjectsDocs.keys())
    );

    const projectsDoc = openProjectsDocs.get(sdId);
    if (!projectsDoc) {
      const errorMsg = `ProjectsDoc for SD ${sdId} is not open. Available: ${Array.from(openProjectsDocs.keys()).join(', ')}`;
      console.error(`[createProject] ERROR: ${errorMsg}`);
      return `ERROR:${errorMsg}`;
    }
    console.log(`[createProject] Found ProjectsDoc for sdId: ${sdId}`);

    const now = Date.now();

    // Create project data
    const projectData = {
      id: projectId,
      name,
      slugPrefix,
      sdId,
      description,
      defaultFolderId,
      deleted: false,
      purged: false,
      created: now,
      modified: now,
      states,
      types,
      boards,
    };

    // Create project in CRDT
    projectsDoc.createProjectFromData(projectData);

    assertNoEntryCountViolation(projectsDoc, 'createProject');

    // Return update as base64
    const update = projectsDoc.encodeStateAsUpdate();
    return uint8ArrayToBase64(update);
  } catch (error) {
    console.error(`[createProject] Caught error:`, error);
    return `ERROR:${error instanceof Error ? error.message : String(error)}`;
  }
}

/**
 * Update project metadata.
 */
export function updateProject(
  sdId: string,
  projectId: string,
  name?: string,
  slugPrefix?: string,
  description?: string | null,
  defaultFolderId?: string | null
): string {
  const projectsDoc = openProjectsDocs.get(sdId);
  if (!projectsDoc) {
    throw new Error(`ProjectsDoc for SD ${sdId} is not open`);
  }

  const projectsMap = projectsDoc.doc.getMap('projects');
  const projectMap = projectsMap.get(projectId) as Y.Map<unknown> | undefined;

  if (!projectMap) {
    throw new Error(`Project ${projectId} not found`);
  }

  const metadataMap = projectMap.get('metadata') as Y.Map<unknown>;
  if (!metadataMap) {
    throw new Error(`Project ${projectId} has no metadata`);
  }

  projectsDoc.doc.transact(() => {
    if (name != null) {
      metadataMap.set('name', name);
    }
    if (slugPrefix != null) {
      metadataMap.set('slugPrefix', slugPrefix);
    }
    if (description != null) {
      // Empty string clears the description (sets to null in CRDT)
      metadataMap.set('description', description || null);
    }
    if (defaultFolderId !== undefined) {
      metadataMap.set('defaultFolderId', defaultFolderId);
    }
    metadataMap.set('modified', Date.now());
  }, 'user');

  assertNoEntryCountViolation(projectsDoc, 'updateProject');

  const update = projectsDoc.encodeStateAsUpdate();
  return uint8ArrayToBase64(update);
}

/**
 * Add a state to a project.
 */
export function addProjectState(
  sdId: string,
  projectId: string,
  stateId: string,
  name: string,
  color: string,
  isTerminal: boolean,
  order: number
): string {
  const projectsDoc = openProjectsDocs.get(sdId);
  if (!projectsDoc) {
    throw new Error(`ProjectsDoc for SD ${sdId} is not open`);
  }

  const projectsMap = projectsDoc.doc.getMap('projects');
  const projectMap = projectsMap.get(projectId) as Y.Map<unknown> | undefined;

  if (!projectMap) {
    throw new Error(`Project ${projectId} not found`);
  }

  const statesArray = projectMap.get('states') as Y.Array<Y.Map<unknown>>;
  if (!statesArray) {
    throw new Error(`Project ${projectId} has no states array`);
  }

  projectsDoc.doc.transact(() => {
    const stateMap = new Y.Map<unknown>();
    stateMap.set('id', stateId);
    stateMap.set('name', name);
    stateMap.set('color', color);
    stateMap.set('isTerminal', isTerminal);
    stateMap.set('order', order);
    statesArray.push([stateMap]);

    // Update modified timestamp
    const metadataMap = projectMap.get('metadata') as Y.Map<unknown>;
    metadataMap.set('modified', Date.now());
  }, 'user');

  assertNoEntryCountViolation(projectsDoc, 'projectMutation');

  const update = projectsDoc.encodeStateAsUpdate();
  return uint8ArrayToBase64(update);
}

/**
 * Add a type to a project.
 */
export function addProjectType(
  sdId: string,
  projectId: string,
  typeId: string,
  name: string,
  icon: string | null,
  order: number
): string {
  const projectsDoc = openProjectsDocs.get(sdId);
  if (!projectsDoc) {
    throw new Error(`ProjectsDoc for SD ${sdId} is not open`);
  }

  const projectsMap = projectsDoc.doc.getMap('projects');
  const projectMap = projectsMap.get(projectId) as Y.Map<unknown> | undefined;

  if (!projectMap) {
    throw new Error(`Project ${projectId} not found`);
  }

  const typesArray = projectMap.get('types') as Y.Array<Y.Map<unknown>>;
  if (!typesArray) {
    throw new Error(`Project ${projectId} has no types array`);
  }

  projectsDoc.doc.transact(() => {
    const typeMap = new Y.Map<unknown>();
    typeMap.set('id', typeId);
    typeMap.set('name', name);
    if (icon !== null) {
      typeMap.set('icon', icon);
    }
    typeMap.set('order', order);
    typesArray.push([typeMap]);

    // Update modified timestamp
    const metadataMap = projectMap.get('metadata') as Y.Map<unknown>;
    metadataMap.set('modified', Date.now());
  }, 'user');

  assertNoEntryCountViolation(projectsDoc, 'projectMutation');

  const update = projectsDoc.encodeStateAsUpdate();
  return uint8ArrayToBase64(update);
}

/**
 * Delete a project (soft delete).
 */
export function deleteProject(sdId: string, projectId: string): string {
  const projectsDoc = openProjectsDocs.get(sdId);
  if (!projectsDoc) {
    throw new Error(`ProjectsDoc for SD ${sdId} is not open`);
  }

  const projectsMap = projectsDoc.doc.getMap('projects');
  const projectMap = projectsMap.get(projectId) as Y.Map<unknown> | undefined;

  if (!projectMap) {
    throw new Error(`Project ${projectId} not found`);
  }

  const metadataMap = projectMap.get('metadata') as Y.Map<unknown>;
  if (!metadataMap) {
    throw new Error(`Project ${projectId} has no metadata`);
  }

  projectsDoc.doc.transact(() => {
    metadataMap.set('deleted', true);
    metadataMap.set('modified', Date.now());
  }, 'user');

  assertNoEntryCountViolation(projectsDoc, 'projectMutation');

  const update = projectsDoc.encodeStateAsUpdate();
  return uint8ArrayToBase64(update);
}

/**
 * Update a state in a project.
 */
export function updateProjectState(
  sdId: string,
  projectId: string,
  stateId: string,
  name?: string,
  color?: string,
  isTerminal?: boolean,
  order?: number
): string {
  const projectsDoc = openProjectsDocs.get(sdId);
  if (!projectsDoc) {
    throw new Error(`ProjectsDoc for SD ${sdId} is not open`);
  }

  const projectsMap = projectsDoc.doc.getMap('projects');
  const projectMap = projectsMap.get(projectId) as Y.Map<unknown> | undefined;

  if (!projectMap) {
    throw new Error(`Project ${projectId} not found`);
  }

  const statesArray = projectMap.get('states') as Y.Array<Y.Map<unknown>>;
  if (!statesArray) {
    throw new Error(`Project ${projectId} has no states array`);
  }

  projectsDoc.doc.transact(() => {
    // Find the state by ID
    for (let i = 0; i < statesArray.length; i++) {
      const stateMap = statesArray.get(i);
      if (stateMap.get('id') === stateId) {
        if (name !== undefined) stateMap.set('name', name);
        if (color !== undefined) stateMap.set('color', color);
        if (isTerminal !== undefined) stateMap.set('isTerminal', isTerminal);
        if (order !== undefined) stateMap.set('order', order);
        break;
      }
    }

    // Update modified timestamp
    const metadataMap = projectMap.get('metadata') as Y.Map<unknown>;
    metadataMap.set('modified', Date.now());
  }, 'user');

  assertNoEntryCountViolation(projectsDoc, 'projectMutation');

  const update = projectsDoc.encodeStateAsUpdate();
  return uint8ArrayToBase64(update);
}

/**
 * Remove a state from a project.
 */
export function removeProjectState(sdId: string, projectId: string, stateId: string): string {
  const projectsDoc = openProjectsDocs.get(sdId);
  if (!projectsDoc) {
    throw new Error(`ProjectsDoc for SD ${sdId} is not open`);
  }

  const projectsMap = projectsDoc.doc.getMap('projects');
  const projectMap = projectsMap.get(projectId) as Y.Map<unknown> | undefined;

  if (!projectMap) {
    throw new Error(`Project ${projectId} not found`);
  }

  const statesArray = projectMap.get('states') as Y.Array<Y.Map<unknown>>;
  if (!statesArray) {
    throw new Error(`Project ${projectId} has no states array`);
  }

  projectsDoc.doc.transact(() => {
    // Find and remove the state by ID
    for (let i = 0; i < statesArray.length; i++) {
      const stateMap = statesArray.get(i);
      if (stateMap.get('id') === stateId) {
        statesArray.delete(i, 1);
        break;
      }
    }

    // Update modified timestamp
    const metadataMap = projectMap.get('metadata') as Y.Map<unknown>;
    metadataMap.set('modified', Date.now());
  }, 'user');

  assertNoEntryCountViolation(projectsDoc, 'projectMutation');

  const update = projectsDoc.encodeStateAsUpdate();
  return uint8ArrayToBase64(update);
}

/**
 * Update a type in a project.
 */
export function updateProjectType(
  sdId: string,
  projectId: string,
  typeId: string,
  name?: string,
  icon?: string | null,
  order?: number
): string {
  const projectsDoc = openProjectsDocs.get(sdId);
  if (!projectsDoc) {
    throw new Error(`ProjectsDoc for SD ${sdId} is not open`);
  }

  const projectsMap = projectsDoc.doc.getMap('projects');
  const projectMap = projectsMap.get(projectId) as Y.Map<unknown> | undefined;

  if (!projectMap) {
    throw new Error(`Project ${projectId} not found`);
  }

  const typesArray = projectMap.get('types') as Y.Array<Y.Map<unknown>>;
  if (!typesArray) {
    throw new Error(`Project ${projectId} has no types array`);
  }

  projectsDoc.doc.transact(() => {
    // Find the type by ID
    for (let i = 0; i < typesArray.length; i++) {
      const typeMap = typesArray.get(i);
      if (typeMap.get('id') === typeId) {
        if (name !== undefined) typeMap.set('name', name);
        if (icon !== undefined) {
          if (icon === null) {
            typeMap.delete('icon');
          } else {
            typeMap.set('icon', icon);
          }
        }
        if (order !== undefined) typeMap.set('order', order);
        break;
      }
    }

    // Update modified timestamp
    const metadataMap = projectMap.get('metadata') as Y.Map<unknown>;
    metadataMap.set('modified', Date.now());
  }, 'user');

  assertNoEntryCountViolation(projectsDoc, 'projectMutation');

  const update = projectsDoc.encodeStateAsUpdate();
  return uint8ArrayToBase64(update);
}

/**
 * Remove a type from a project.
 */
export function removeProjectType(sdId: string, projectId: string, typeId: string): string {
  const projectsDoc = openProjectsDocs.get(sdId);
  if (!projectsDoc) {
    throw new Error(`ProjectsDoc for SD ${sdId} is not open`);
  }

  const projectsMap = projectsDoc.doc.getMap('projects');
  const projectMap = projectsMap.get(projectId) as Y.Map<unknown> | undefined;

  if (!projectMap) {
    throw new Error(`Project ${projectId} not found`);
  }

  const typesArray = projectMap.get('types') as Y.Array<Y.Map<unknown>>;
  if (!typesArray) {
    throw new Error(`Project ${projectId} has no types array`);
  }

  projectsDoc.doc.transact(() => {
    // Find and remove the type by ID
    for (let i = 0; i < typesArray.length; i++) {
      const typeMap = typesArray.get(i);
      if (typeMap.get('id') === typeId) {
        typesArray.delete(i, 1);
        break;
      }
    }

    // Update modified timestamp
    const metadataMap = projectMap.get('metadata') as Y.Map<unknown>;
    metadataMap.set('modified', Date.now());
  }, 'user');

  assertNoEntryCountViolation(projectsDoc, 'projectMutation');

  const update = projectsDoc.encodeStateAsUpdate();
  return uint8ArrayToBase64(update);
}

/**
 * Restore a deleted project.
 */
export function restoreProject(sdId: string, projectId: string): string {
  const projectsDoc = openProjectsDocs.get(sdId);
  if (!projectsDoc) {
    throw new Error(`ProjectsDoc for SD ${sdId} is not open`);
  }

  const projectsMap = projectsDoc.doc.getMap('projects');
  const projectMap = projectsMap.get(projectId) as Y.Map<unknown> | undefined;

  if (!projectMap) {
    throw new Error(`Project ${projectId} not found`);
  }

  const metadataMap = projectMap.get('metadata') as Y.Map<unknown>;
  if (!metadataMap) {
    throw new Error(`Project ${projectId} has no metadata`);
  }

  projectsDoc.doc.transact(() => {
    metadataMap.set('deleted', false);
    metadataMap.set('modified', Date.now());
  }, 'user');

  assertNoEntryCountViolation(projectsDoc, 'projectMutation');

  const update = projectsDoc.encodeStateAsUpdate();
  return uint8ArrayToBase64(update);
}

/**
 * Purge a project (permanent delete — sets purged and deleted to true in CRDT).
 * Returns the updated state as base64.
 */
export function purgeProject(sdId: string, projectId: string): string {
  const projectsDoc = openProjectsDocs.get(sdId);
  if (!projectsDoc) {
    throw new Error(`ProjectsDoc for SD ${sdId} is not open`);
  }

  projectsDoc.purgeProject(projectId);

  assertNoEntryCountViolation(projectsDoc, 'projectMutation');

  const update = projectsDoc.encodeStateAsUpdate();
  return uint8ArrayToBase64(update);
}

// ==================== Board CRUD ====================

/**
 * Add a board to a project.
 */
export function addBoard(sdId: string, projectId: string, board: KanbanBoardConfig): string {
  const projectsDoc = openProjectsDocs.get(sdId);
  if (!projectsDoc) {
    throw new Error(`ProjectsDoc for SD ${sdId} is not open`);
  }

  projectsDoc.addBoard(projectId, board);

  assertNoEntryCountViolation(projectsDoc, 'projectMutation');

  const update = projectsDoc.encodeStateAsUpdate();
  return uint8ArrayToBase64(update);
}

/**
 * Update a board's metadata (name, boardType). Does not update columns.
 */
export function updateBoard(
  sdId: string,
  projectId: string,
  boardId: string,
  updates: { name?: string; boardType?: 'state-based' | 'custom' }
): string {
  const projectsDoc = openProjectsDocs.get(sdId);
  if (!projectsDoc) {
    throw new Error(`ProjectsDoc for SD ${sdId} is not open`);
  }

  projectsDoc.updateBoard(projectId, boardId, updates);

  assertNoEntryCountViolation(projectsDoc, 'projectMutation');

  const update = projectsDoc.encodeStateAsUpdate();
  return uint8ArrayToBase64(update);
}

/**
 * Remove a board from a project.
 */
export function removeBoard(sdId: string, projectId: string, boardId: string): string {
  const projectsDoc = openProjectsDocs.get(sdId);
  if (!projectsDoc) {
    throw new Error(`ProjectsDoc for SD ${sdId} is not open`);
  }

  projectsDoc.removeBoard(projectId, boardId);

  assertNoEntryCountViolation(projectsDoc, 'projectMutation');

  const update = projectsDoc.encodeStateAsUpdate();
  return uint8ArrayToBase64(update);
}

// ==================== Column CRUD ====================

/**
 * Add a column to a board.
 */
export function addBoardColumn(
  sdId: string,
  projectId: string,
  boardId: string,
  column: Omit<KanbanColumnConfig, 'stateId' | 'filter' | 'color'> & {
    stateId?: string;
    filter?: string;
    color?: string;
  }
): string {
  const projectsDoc = openProjectsDocs.get(sdId);
  if (!projectsDoc) {
    throw new Error(`ProjectsDoc for SD ${sdId} is not open`);
  }

  projectsDoc.addColumn(projectId, boardId, column as KanbanColumnConfig);

  assertNoEntryCountViolation(projectsDoc, 'projectMutation');

  const update = projectsDoc.encodeStateAsUpdate();
  return uint8ArrayToBase64(update);
}

/**
 * Update a column in a board.
 */
export function updateBoardColumn(
  sdId: string,
  projectId: string,
  boardId: string,
  columnId: string,
  updates: { name?: string; stateId?: string; filter?: string; color?: string; order?: number }
): string {
  const projectsDoc = openProjectsDocs.get(sdId);
  if (!projectsDoc) {
    throw new Error(`ProjectsDoc for SD ${sdId} is not open`);
  }

  projectsDoc.updateColumn(projectId, boardId, columnId, updates);

  assertNoEntryCountViolation(projectsDoc, 'projectMutation');

  const update = projectsDoc.encodeStateAsUpdate();
  return uint8ArrayToBase64(update);
}

/**
 * Remove a column from a board.
 */
export function removeBoardColumn(
  sdId: string,
  projectId: string,
  boardId: string,
  columnId: string
): string {
  const projectsDoc = openProjectsDocs.get(sdId);
  if (!projectsDoc) {
    throw new Error(`ProjectsDoc for SD ${sdId} is not open`);
  }

  projectsDoc.removeColumn(projectId, boardId, columnId);

  assertNoEntryCountViolation(projectsDoc, 'projectMutation');

  const update = projectsDoc.encodeStateAsUpdate();
  return uint8ArrayToBase64(update);
}

/**
 * Reorder columns in a board by providing the new column ID order.
 */
export function reorderBoardColumns(
  sdId: string,
  projectId: string,
  boardId: string,
  columnIds: string[]
): string {
  const projectsDoc = openProjectsDocs.get(sdId);
  if (!projectsDoc) {
    throw new Error(`ProjectsDoc for SD ${sdId} is not open`);
  }

  projectsDoc.reorderColumns(projectId, boardId, columnIds);

  assertNoEntryCountViolation(projectsDoc, 'projectMutation');

  const update = projectsDoc.encodeStateAsUpdate();
  return uint8ArrayToBase64(update);
}

/**
 * Close a projects document.
 */
export function closeProjectsDoc(sdId: string): void {
  const projectsDoc = openProjectsDocs.get(sdId);
  if (!projectsDoc) {
    return; // Already closed
  }

  projectsDoc.destroy();
  openProjectsDocs.delete(sdId);
  projectsVectorClocks.delete(sdId);
}
