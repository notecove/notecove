/**
 * iOS Bridge Project Operations
 *
 * Projects CRDT operations for the iOS bridge.
 */

import * as Y from 'yjs';
import * as lib0 from 'lib0';
import { ProjectsDoc } from '../crdt/index.js';
import type { ProjectsInfo } from './types.js';
import { base64ToUint8Array, uint8ArrayToBase64, decodeVarintAt } from './utils.js';
import { openProjectsDocs } from './state.js';

/**
 * Create a new projects document.
 */
export function createProjectsDoc(sdId: string): void {
  // If already open, just return (idempotent)
  if (openProjectsDocs.has(sdId)) {
    return;
  }

  const projectsDoc = ProjectsDoc.create(sdId);
  openProjectsDocs.set(sdId, projectsDoc);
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
 * Parse a projects log file and apply all records.
 */
export function applyProjectsLogFile(sdId: string, logFileBase64: string): number {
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

  // Parse records starting after header (byte 5)
  let offset = 5;
  let recordCount = 0;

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

      console.log(`[ios-bridge] Record ${recordCount + 1}: seq=${sequence}, dataLen=${dataLength}`);

      // Apply the update
      projectsDoc.applyUpdate(updateData);
      recordCount++;
    } catch (error) {
      console.log('[ios-bridge] End of log file or error:', error);
      break;
    }
  }

  console.log(`[ios-bridge] Applied ${recordCount} records from log file`);
  return recordCount;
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
      defaultFolderId: project.defaultFolderId,
      deleted: project.deleted,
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
 * Close a projects document.
 */
export function closeProjectsDoc(sdId: string): void {
  const projectsDoc = openProjectsDocs.get(sdId);
  if (!projectsDoc) {
    return; // Already closed
  }

  projectsDoc.destroy();
  openProjectsDocs.delete(sdId);
}
