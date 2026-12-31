/**
 * Headless daemon entry point (GH #33, ADR/architecture/headless-disconnected-mode.md).
 *
 * Run as plain Node (the Electron binary reused via `ELECTRON_RUN_AS_NODE=1` — see
 * headless.ts's `isHeadlessDaemon`), this wires together the same storage/CRDT/cli-server
 * stack `index.ts` builds for the desktop app, but skips every window/menu/renderer step:
 * there is no BrowserWindow, no app menu, no IPC to a renderer. `dataDir` replaces
 * `app.getPath('userData')` everywhere a path would otherwise come from Electron.
 *
 * Deliberately out of scope for this first cut (flagged for follow-up, not silently
 * dropped — see the A6 Notecove task completion note):
 *  - SD-problem resolution (missing/broken/replaced folders): a problematic SD is skipped
 *    and logged, never prompted for interactively — "fail fast, no GUI fallback" per
 *    HeadlessProfileSelectionError's own philosophy. Locked (encrypted, unresolvable)
 *    SDs are skipped the same way; there is no lock/unlock IPC wiring in HandlerContext yet
 *    (sdKeyService is intentionally omitted — see below).
 *  - `sdKeyService` is NOT plumbed into HandlerContext: `HeadlessSdKeyService` resolves each
 *    encrypted SD's key once at startup (restore-only, see createHeadlessSdKeyService), but
 *    `HandlerContext.sdKeyService` is nominally typed to the `SdKeyService` class, which
 *    `HeadlessSdKeyService` cannot satisfy without an interface-extraction refactor of that
 *    class. Since the field is optional, CLI-driven lock/unlock of SDs simply isn't wired up
 *    yet; existing already-unlocked SDs work normally.
 *  - `discoverImageAcrossSDs` is stubbed (always returns null, logs once) rather than
 *    duplicating IPCHandlers' private cross-SD image search — not named in A6's scope.
 *  - No embeddingIndexer / semanticSearchService / ocrQueue — all optional in
 *    HandlerDependencies, and all heavier subsystems not named in A6's scope.
 *  - No SD-TYPE marker bookkeeping, no Finder/Shortcuts.app integration (GUI-adjacent,
 *    `launchMacShortcutsCompanion` is desktop-only), no folder-tree health auto-repair or
 *    smart-folder tag-name migration (robustness/migration niceties, not core wiring).
 *  - `createWindow` throws if ever called (only reachable via `/instance/open-file`'s
 *    cross-instance routing fallback, which doesn't apply to a windowless process);
 *    `createWindowFn` is left unset so cli-server's own `if (createWindowFn)` guards skip it.
 */

import { join } from 'path';
import { access } from 'fs/promises';
import { getSocketPath, getHeadlessCliAuthTokenPath } from '@notecove/shared/constants/paths';
import { AppendLogManager, SyncDirectoryStructure } from '@notecove/shared';
import { BetterSqliteAdapter, SqliteDatabase } from './database';
import { PeerPendingUpdatesRepository } from './database/peer-pending-updates-repository';
import { EventLogRepository } from './database/event-log-repository';
import { OEmbedRepository } from './database/oembed-repository';
import { ConfigManager } from './config/manager';
import { getProfileStorage } from './profile-picker';
import {
  selectHeadlessProfile,
  type HeadlessProfileSelectionResult,
} from './headless-profile-selection';
import { promptForProfileOnTTY } from './headless-profile-prompt';
import { createHeadlessSdKeyService } from './storage/headless-sd-key-service-factory';
import { getSdFileSystem } from './storage/sd-file-system';
import { getLoadedSDs } from './sd-loading';
import { SDWatcherManager } from './sd-watcher-manager';
import { CRDTManagerImpl } from './crdt';
import { EventBus } from './events/event-bus';
import { EventLogSink } from './events/event-log-sink';
import { OpenedEventDebouncer } from './events/opened-event-debouncer';
import { OEmbedService } from './oembed';
import { BibTeXWatcherService } from './bibtex/bibtex-watcher-service';
import { DiagnosticsManager } from './diagnostics-manager';
import { InstanceRegistry } from './instance-registry';
import { mainLogger } from './logger';
import { ensureHeadlessAuthToken } from './cli-auth/cli-auth-handler';
import {
  createCLIServer,
  setCLIServerContext,
  setCLIServerHeadlessAuthToken,
} from './cli-server/cli-server';
import type { HandlerContext } from './ipc/handlers/types';

export interface HeadlessDaemonOptions {
  /** Replaces app.getPath('userData'); holds config.json, the profiles file, and per-profile DBs. */
  dataDir: string;
  version: string;
  instanceId: string;
  /** Selects a profile by name; omit to use the stored default (or prompt, if isTTY). */
  profileName?: string;
  /** Whether a TTY is attached (service-managed starts have none — see selectHeadlessProfile). */
  isTTY?: boolean;
  maxFileSizeMB?: number;
  /** Where the pre-shared CLI-auth token lives. Defaults to `<dataDir>/cli-auth-token`. */
  authTokenPath?: string;
}

export interface HeadlessDaemonHandle {
  socketPath: string;
  profileId: string;
  profileName: string;
  authToken: string;
  /** Resolved path of the pre-shared CLI-auth token file (see `authTokenPath` option). */
  authTokenPath: string;
  shutdown(): Promise<void>;
}

async function pathExists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

/**
 * The SDWatcherManager.setupSDWatchers() dependencies that are identical across every SD for
 * a given daemon instance (boot-time and runtime-registered alike) — only sdId/sdPath differ
 * per call. Bundled so the boot loop and registerNewSdForDaemon can't drift out of sync with
 * each other as setupSDWatchers' own parameter list evolves.
 */
interface SdWatcherDeps {
  fsAdapter: ReturnType<typeof getSdFileSystem>;
  profileId: string;
  instanceId: string;
  storageManager: AppendLogManager;
  crdtManager: CRDTManagerImpl;
  database: SqliteDatabase;
}

function wireSdWatchers(
  sdWatcherManager: SDWatcherManager,
  sdId: string,
  sdPath: string,
  deps: SdWatcherDeps
): Promise<{ runInitialSync: () => Promise<void> }> {
  return sdWatcherManager.setupSDWatchers(
    sdId,
    sdPath,
    deps.fsAdapter,
    deps.profileId,
    deps.instanceId,
    deps.storageManager,
    deps.crdtManager,
    deps.database
  );
}

export async function bootstrapHeadlessDaemon(
  options: HeadlessDaemonOptions
): Promise<HeadlessDaemonHandle> {
  const configManager = new ConfigManager(join(options.dataDir, 'config.json'));
  const profileStorage = getProfileStorage(options.dataDir);

  const profile: HeadlessProfileSelectionResult = await selectHeadlessProfile(options.profileName, {
    profileStorage,
    isTTY: options.isTTY ?? false,
    stderr: (line) => console.error(line),
    promptForProfile: (profiles) => promptForProfileOnTTY(profiles),
  });

  const dbPath = profileStorage.getProfileDatabasePath(profile.profileId);
  await profileStorage.ensureProfileDataDir(profile.profileId);
  const adapter = new BetterSqliteAdapter(dbPath);
  const database = new SqliteDatabase(adapter);
  await database.initialize();

  const fsAdapter = getSdFileSystem();
  const headlessSdKeyService = createHeadlessSdKeyService();
  // AppendLogManagerDb's sync-state methods aren't direct SqliteDatabase methods — most
  // live on per-domain repositories (see index.ts's equivalent construction of
  // AppendLogManager for the desktop app, which this mirrors).
  const storageManager = new AppendLogManager(
    fsAdapter,
    {
      getNoteSyncState: (noteId, sdId) => database.getNoteSyncState(noteId, sdId),
      upsertNoteSyncState: (state) => database.upsertNoteSyncState(state),
      getFolderSyncState: (sdId) => database.getFolderSyncState(sdId),
      upsertFolderSyncState: (state) => database.upsertFolderSyncState(state),
      getProjectsSyncState: (sdId) =>
        database.getProjectsSyncStateRepository().getProjectsSyncState(sdId),
      upsertProjectsSyncState: (state) =>
        database.getProjectsSyncStateRepository().upsertProjectsSyncState(state),
      getTaskSyncState: (taskId, sdId) =>
        database.getTaskSyncStateRepository().getTaskSyncState(taskId, sdId),
      upsertTaskSyncState: (state) =>
        database.getTaskSyncStateRepository().upsertTaskSyncState(state),
      getSmartFolderSyncState: (sdId) =>
        database.getSmartFolderSyncStateRepository().getSmartFolderSyncState(sdId),
      upsertSmartFolderSyncState: (state) =>
        database.getSmartFolderSyncStateRepository().upsertSmartFolderSyncState(state),
      getReferenceSyncState: (referenceId, sdId) =>
        database.getReferenceSyncStateRepository().getReferenceSyncState(referenceId, sdId),
      upsertReferenceSyncState: (state) =>
        database.getReferenceSyncStateRepository().upsertReferenceSyncState(state),
      getChatChannelSyncState: (channelId, sdId) =>
        database.getChatChannelSyncStateRepository().getChatChannelSyncState(channelId, sdId),
      upsertChatChannelSyncState: (state) =>
        database.getChatChannelSyncStateRepository().upsertChatChannelSyncState(state),
    },
    profile.profileId,
    options.instanceId
  );

  const allStorageDirs = await database.getAllStorageDirs();

  // Resolve encrypted SDs' keys once at startup (restore-only, no lock/unlock UI loop).
  // Anything that can't be resolved stays locked and is excluded below — no GUI fallback.
  const lockedSdIds = new Set<string>();
  for (const sd of allStorageDirs) {
    if (!sd.encrypted) continue;
    try {
      const result = await headlessSdKeyService.restore(sd);
      if (result.state === 'locked') {
        console.error(`[Headless] SD ${sd.name} (${sd.id}) is locked; skipping`);
        lockedSdIds.add(sd.id);
      }
    } catch (err) {
      console.error(`[Headless] SD key restore failed for ${sd.id}; leaving it locked:`, err);
      lockedSdIds.add(sd.id);
    }
  }

  // A missing/moved SD folder needs interactive resolution on desktop (chooseReplacementSdFolder);
  // headless mode has nowhere to show that, so it's skipped and logged instead — fail fast,
  // never fall through to a GUI prompt.
  const skippedSdIds = new Set<string>();
  for (const sd of allStorageDirs) {
    if (lockedSdIds.has(sd.id)) continue;
    if (!(await pathExists(sd.path))) {
      console.error(`[Headless] SD ${sd.name} (${sd.id}) path is missing: ${sd.path}; skipping`);
      skippedSdIds.add(sd.id);
    }
  }

  const loadedSDs = getLoadedSDs(allStorageDirs, skippedSdIds, lockedSdIds);

  for (const sd of loadedSDs) {
    const sdStructure = new SyncDirectoryStructure(fsAdapter, {
      id: sd.id,
      path: sd.path,
      label: sd.name,
    });
    await sdStructure.initialize();
    await fsAdapter.mkdir(join(sd.path, 'folders', 'logs'));
    storageManager.registerSD(sd.id, sd.path);
    console.error(`[Headless] Registered SD: ${sd.name} (${sd.id}) at ${sd.path}`);
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const crdtManager = new CRDTManagerImpl(storageManager as any, database);
  crdtManager.setPeerPendingUpdatesRepository(
    new PeerPendingUpdatesRepository(database.getAdapter())
  );

  for (const sd of loadedSDs) {
    try {
      await crdtManager.loadFolderTree(sd.id);
      await crdtManager.loadProjectsDoc(sd.id);
      await crdtManager.loadSmartFolderDoc(sd.id);
    } catch (err) {
      console.error(`[Headless] Failed to load CRDT docs for SD ${sd.id}:`, err);
    }
  }
  try {
    await crdtManager.runStartupSweep();
  } catch (err) {
    console.error('[Headless] Startup peer_pending_updates sweep failed (non-fatal):', err);
  }

  const diagnosticsManager = new DiagnosticsManager(database);
  const oembedService = new OEmbedService(new OEmbedRepository(database.getAdapter()));
  const eventBus = new EventBus();
  new EventLogSink(new EventLogRepository(database.getAdapter())).subscribe(eventBus);
  const openedEventDebouncer = new OpenedEventDebouncer();
  const bibTeXWatcher = new BibTeXWatcherService(database, crdtManager);
  void bibTeXWatcher.startAll();

  // Wires file watchers + activity/deletion syncs for every SD loaded at boot, mirroring
  // index.ts's GUI setup (sdWatcherManager.setupSDWatchers + runInitialSync per SD). Unlike
  // the GUI, which runs runInitialSync in the background after window creation, the daemon
  // has no window to show while sync catches up — so this blocks boot on the initial sync of
  // every SD, ensuring any `notecove` CLI command run right after startup sees synced state
  // rather than a half-caught-up store.
  const sdWatcherManager = new SDWatcherManager();
  sdWatcherManager.setEventBus(eventBus);
  const sdWatcherDeps: SdWatcherDeps = {
    fsAdapter,
    profileId: profile.profileId,
    instanceId: options.instanceId,
    storageManager,
    crdtManager,
    database,
  };
  const initialSyncFunctions: (() => Promise<void>)[] = [];
  for (const sd of loadedSDs) {
    const sdResult = await wireSdWatchers(sdWatcherManager, sd.id, sd.path, sdWatcherDeps);
    initialSyncFunctions.push(sdResult.runInitialSync);
  }
  try {
    await Promise.all(initialSyncFunctions.map((fn) => fn()));
  } catch (err) {
    console.error(
      '[Headless] Initial sync failed for one or more SDs at boot; tearing down watchers:',
      err
    );
    // bootstrapHeadlessDaemon never returns a handle on this path, so there's no
    // handle.shutdown() to destroy crdtManager/bibTeXWatcher/database — without this, the
    // CRDTManagerImpl constructed above (and the SnapshotManager setInterval it starts) leaks
    // forever, keeping the daemon process alive indefinitely after any boot-time sync failure.
    await sdWatcherManager.cleanupAllWatchers().catch(() => undefined);
    try {
      bibTeXWatcher.stopAll();
    } catch (stopAllErr) {
      console.error('[Headless] bibTeXWatcher.stopAll() failed during boot teardown:', stopAllErr);
    }
    try {
      crdtManager.destroy();
    } catch (destroyErr) {
      console.error('[Headless] crdtManager.destroy() failed during boot teardown:', destroyErr);
    }
    await database.close().catch(() => undefined);
    throw err;
  }

  // Mirrors index.ts's GUI boot path: once every SD's initial sync has resolved, start the
  // tier-2 persistent polling group, kick off a one-time full repoll to catch anything missed
  // while the daemon was down, and start the periodic full-repoll timer. These are daemon-lifetime
  // (not per-SD) — an SD attached later via registerNewSdForDaemon joins the already-running
  // shared polling group through setupSDWatchers itself, so no extra call is needed there.
  sdWatcherManager.startPollingGroup();
  void sdWatcherManager.runFullRepoll().catch((err) => {
    console.error('[Headless] Initial full repoll failed (next timer tick will retry):', err);
  });
  sdWatcherManager.startFullRepollTimer();

  // Registers an SD created at runtime (via `notecove sd create`) with StorageManager/CRDTManager
  // — the same subset of steps the `loadedSDs` loop above runs at boot for SDs that already
  // existed. Without this, cli-server's `POST /cli/storage-dirs` only wrote the DB row: the CRDT
  // layer never learned the SD existed, so any note/task create against it failed looking up its
  // own just-written data. Deliberately skips the GUI-only parts of index.ts's full
  // createSDInitHandler (file watchers, profile presence, cloud-sync warnings, progress
  // broadcasts) — same "fail fast, no GUI fallback" scoping as the rest of this file.
  // Tracks registerNewSdForDaemon() calls that are still in flight, so shutdown() can wait for
  // them to finish before tearing down the very watchers/CRDT state they're wiring up — without
  // this, a `notecove sd create` racing a daemon shutdown could have setupSDWatchers() running
  // against resources cleanupAllWatchers()/database.close() just tore down.
  let shuttingDown = false;
  const inFlightRegistrations = new Set<Promise<void>>();

  const doRegisterNewSdForDaemon = async (sdId: string, sdPath: string): Promise<void> => {
    const allSds = await database.getAllStorageDirs();
    const sd = allSds.find((s) => s.id === sdId);
    const sdStructure = new SyncDirectoryStructure(fsAdapter, {
      id: sdId,
      path: sdPath,
      label: sd?.name ?? '',
    });
    await sdStructure.initialize();
    await fsAdapter.mkdir(join(sdPath, 'folders', 'logs'));
    storageManager.registerSD(sdId, sdPath);
    await crdtManager.loadFolderTree(sdId);
    await crdtManager.loadProjectsDoc(sdId);
    await crdtManager.loadSmartFolderDoc(sdId);

    // Same watcher/sync wiring the boot loop runs for pre-existing SDs (see above) — without
    // this, an SD attached/created at runtime via `notecove sd attach`/`notecove sd create`
    // never ingests peer changes (cloud sync or `notecove link`), since nothing ever called
    // setupSDWatchers for it.
    const sdResult = await wireSdWatchers(sdWatcherManager, sdId, sdPath, sdWatcherDeps);
    await sdResult.runInitialSync();

    console.error(`[Headless] Registered new SD created at runtime: ${sdId} at ${sdPath}`);
  };

  const registerNewSdForDaemon = (sdId: string, sdPath: string): Promise<void> => {
    if (shuttingDown) {
      return Promise.reject(
        new Error('[Headless] Cannot register a new SD while the daemon is shutting down')
      );
    }
    const task = doRegisterNewSdForDaemon(sdId, sdPath);
    inFlightRegistrations.add(task);
    const untrack = (): void => {
      inFlightRegistrations.delete(task);
    };
    // .then(fn, fn) rather than .finally(fn): .finally() returns a new promise that re-rejects
    // with the same reason, which would be an unhandled rejection since nothing reads it here —
    // the original `task` (returned below) is what the caller handles.
    task.then(untrack, untrack);
    return task;
  };

  const handlerContext: HandlerContext = {
    crdtManager,
    database,
    configManager,
    storageManager,
    diagnosticsManager,
    logger: mainLogger,
    profileId: profile.profileId,
    createWindow: () => {
      throw new Error('[Headless] window creation is not supported in the headless daemon');
    },
    broadcastToAll: () => {
      // No renderer windows to broadcast to in the headless daemon — intentional no-op.
    },
    discoverImageAcrossSDs: () => {
      mainLogger.warn(
        '[Headless] discoverImageAcrossSDs is not yet implemented for the headless daemon'
      );
      return Promise.resolve(null);
    },
    onStorageDirCreated: registerNewSdForDaemon,
    oembedService,
    eventBus,
    bibTeXWatcher,
    openedEventDebouncer,
  };

  const socketPath = getSocketPath(options.instanceId);
  const cliServer = await createCLIServer(
    options.maxFileSizeMB === undefined
      ? { socketPath }
      : { socketPath, maxFileSizeMB: options.maxFileSizeMB }
  );
  setCLIServerContext(handlerContext);

  const authTokenPath = options.authTokenPath ?? getHeadlessCliAuthTokenPath(options.dataDir);
  const authToken = await ensureHeadlessAuthToken(authTokenPath);
  setCLIServerHeadlessAuthToken(authToken);

  const instanceRegistry = new InstanceRegistry(
    options.instanceId,
    profile.profileId,
    profile.profileName,
    options.version
  );
  await instanceRegistry.register(socketPath);

  return {
    socketPath,
    profileId: profile.profileId,
    profileName: profile.profileName,
    authToken,
    authTokenPath,
    async shutdown() {
      // Each step is isolated: a step that throws is logged and skipped rather than aborting
      // the remaining teardown, so e.g. a crdtManager.flush() failure can't leak the database
      // handle or leave timers/watchers running forever.
      const runStep = async (label: string, fn: () => Promise<void> | void): Promise<void> => {
        try {
          await fn();
        } catch (err) {
          console.error(`[Headless] shutdown step "${label}" failed; continuing teardown:`, err);
        }
      };

      // Mirrors app-lifecycle.ts's handleWillQuit ordering: flush/stop CRDT state and
      // watchers before closing the database, then stop the socket server and finally
      // unregister so a concurrent `notecove instance list` never sees a half-torn-down
      // daemon as live.
      await runStep('crdtManager.flush', () => crdtManager.flush());
      await runStep('crdtManager.destroy', () => crdtManager.destroy());
      await runStep('bibTeXWatcher.stopAll', () => bibTeXWatcher.stopAll());

      // Reject any new registerNewSdForDaemon calls and wait for ones already in flight to
      // finish before tearing down the watchers/CRDT state they depend on (see
      // inFlightRegistrations above).
      shuttingDown = true;
      await runStep('await in-flight SD registrations', async () => {
        await Promise.allSettled([...inFlightRegistrations]);
      });

      // Tear down SDWatcherManager-owned resources (file watchers, the full-repoll timer, and
      // the per-SD poll-backup intervals), mirroring app-lifecycle.ts's handleWillQuit ordering
      // exactly — stop the polling group timer first, wait for any in-flight syncs, then unwatch
      // everything. Without this the daemon process never exits cleanly (lingering timers/watchers
      // keep the event loop alive).
      await runStep('sdWatcherManager.stopPollingGroup', () => sdWatcherManager.stopPollingGroup());
      await runStep('sdWatcherManager.waitForPendingSyncs', () =>
        sdWatcherManager.waitForPendingSyncs()
      );
      await runStep('sdWatcherManager.cleanupAllWatchers', () =>
        sdWatcherManager.cleanupAllWatchers()
      );

      await runStep('database.close', () => database.close());
      await runStep('cliServer.close', () => cliServer.close());
      await runStep('instanceRegistry.unregister', () => instanceRegistry.unregister());
    },
  };
}
