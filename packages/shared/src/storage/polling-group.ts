/**
 * Polling Group
 *
 * Tier 2 of the two-tier sync polling system. Provides persistent, rate-limited
 * polling for items (notes, tasks) that didn't sync via the fast path, plus other
 * sources like open items, recently edited items, and periodic full repolls.
 *
 * Key features:
 * - Priority-based polling (open items first, then FIFO)
 * - Rate limiting with hit acceleration (faster when finding data)
 * - Different exit criteria based on why the item was added
 * - Multi-window support for tracking open items
 * - Support for multiple item types (note, task)
 */

/**
 * Item types that can be polled (high-cardinality items with individual CRDT logs)
 */
export type PollingItemType = 'note' | 'task';

/**
 * Reason why an item was added to the polling group
 */
export type PollingGroupReason =
  | 'fast-path-handoff' // Fast path timed out, handed off for persistent polling
  | 'open-item' // Item is currently open in editor
  | 'items-list' // Item is visible in a list
  | 'recent-edit' // Item was recently edited
  | 'full-repoll' // Added during periodic full repoll
  | 'startup-verification'; // Added during startup activity log verification

/**
 * Priority level for polling
 */
export type PollingPriority = 'high' | 'normal';

/**
 * Entry in the polling group
 */
export interface PollingGroupEntry {
  itemId: string;
  itemType: PollingItemType;
  sdId: string;
  /** Expected sequences per source instance (for fast-path-handoff) */
  expectedSequences: Map<string, number>;
  /** Sequences that have been caught up */
  caughtUpSequences?: Set<string>;
  addedAt: number;
  lastPolledAt: number;
  reason: PollingGroupReason;
  priority: PollingPriority;
  /** Whether this entry has been polled at least once (for full-repoll exit) */
  hasBeenPolled: boolean;
}

/**
 * Serializable entry for IPC transport (Maps/Sets converted to plain objects/arrays)
 */
export interface PollingGroupEntrySerialized {
  itemId: string;
  itemType: PollingItemType;
  sdId: string;
  /** Expected sequences as object {instanceId: sequence} */
  expectedSequences: Record<string, number>;
  /** Instance IDs that have caught up */
  caughtUpSequences: string[];
  addedAt: number;
  lastPolledAt: number;
  reason: PollingGroupReason;
  priority: PollingPriority;
  hasBeenPolled: boolean;
}

/**
 * Settings for the polling group
 */
export interface PollingGroupSettings {
  /** Base polling rate for misses (default 120/min) */
  pollRatePerMinute: number;
  /** Multiplier for hits - lower = faster (default 0.25, so hits are 4x faster) */
  hitRateMultiplier: number;
  /** Maximum polls per second even with many hits (default 10) */
  maxBurstPerSecond: number;
  /** Reserve capacity for normal priority (default 0.2 = 20%) */
  normalPriorityReserve: number;
  /** Time window for recent edits in ms (default 5 min) */
  recentEditWindowMs: number;
  /** Interval for full repoll in ms (default 30 min, 0 = disabled) */
  fullRepollIntervalMs: number;
  /** Max delay for fast path before handoff in ms (default 60s) */
  fastPathMaxDelayMs: number;
}

/**
 * Default settings values
 */
export const DEFAULT_POLLING_GROUP_SETTINGS: PollingGroupSettings = {
  pollRatePerMinute: 120,
  hitRateMultiplier: 0.25,
  maxBurstPerSecond: 10,
  normalPriorityReserve: 0.2,
  recentEditWindowMs: 5 * 60 * 1000, // 5 minutes
  fullRepollIntervalMs: 30 * 60 * 1000, // 30 minutes
  fastPathMaxDelayMs: 60 * 1000, // 60 seconds
};

/**
 * Per-SD settings overrides (all fields optional)
 */
export type PollingGroupSettingsOverride = Partial<PollingGroupSettings>;

/**
 * Settings stored in app state (uses minutes/seconds instead of ms for readability)
 */
export interface PollingGroupStoredSettings {
  pollRatePerMinute?: number;
  hitRateMultiplier?: number;
  maxBurstPerSecond?: number;
  normalPriorityReserve?: number;
  recentEditWindowMinutes?: number;
  fullRepollIntervalMinutes?: number;
  fastPathMaxDelaySeconds?: number;
}

/**
 * Convert stored settings (minutes/seconds) to runtime settings (milliseconds)
 */
export function storedToRuntimeSettings(
  stored: PollingGroupStoredSettings
): Partial<PollingGroupSettings> {
  const result: Partial<PollingGroupSettings> = {};

  if (stored.pollRatePerMinute !== undefined) {
    result.pollRatePerMinute = stored.pollRatePerMinute;
  }
  if (stored.hitRateMultiplier !== undefined) {
    result.hitRateMultiplier = stored.hitRateMultiplier;
  }
  if (stored.maxBurstPerSecond !== undefined) {
    result.maxBurstPerSecond = stored.maxBurstPerSecond;
  }
  if (stored.normalPriorityReserve !== undefined) {
    result.normalPriorityReserve = stored.normalPriorityReserve;
  }
  if (stored.recentEditWindowMinutes !== undefined) {
    result.recentEditWindowMs = stored.recentEditWindowMinutes * 60 * 1000;
  }
  if (stored.fullRepollIntervalMinutes !== undefined) {
    result.fullRepollIntervalMs = stored.fullRepollIntervalMinutes * 60 * 1000;
  }
  if (stored.fastPathMaxDelaySeconds !== undefined) {
    result.fastPathMaxDelayMs = stored.fastPathMaxDelaySeconds * 1000;
  }

  return result;
}

/**
 * Merge settings with defaults, applying overrides
 */
export function mergePollingSettings(
  base: Partial<PollingGroupSettings>,
  override?: Partial<PollingGroupSettings>
): PollingGroupSettings {
  return {
    ...DEFAULT_POLLING_GROUP_SETTINGS,
    ...base,
    ...override,
  };
}

/**
 * Input for adding an entry (subset of full entry)
 */
export interface PollingGroupAddInput {
  itemId: string;
  itemType: PollingItemType;
  sdId: string;
  expectedSequences: Map<string, number>;
  reason: PollingGroupReason;
}

/**
 * Status returned by getStatus() - uses serializable entries for IPC transport
 */
export interface PollingGroupStatus {
  totalEntries: number;
  highPriorityCount: number;
  normalPriorityCount: number;
  entries: PollingGroupEntrySerialized[];
  currentRatePerMinute: number;
  recentHits: number;
  recentMisses: number;
  /** Time until next full repoll in ms, or null if disabled */
  nextFullRepollIn: number | null;
}

/**
 * Generate a unique key for an item/SD combination
 */
function entryKey(itemId: string, itemType: PollingItemType, sdId: string): string {
  return `${sdId}:${itemType}:${itemId}`;
}

/**
 * Determine priority based on reason
 */
function priorityForReason(reason: PollingGroupReason): PollingPriority {
  switch (reason) {
    case 'open-item':
    case 'items-list':
    case 'recent-edit':
      return 'high';
    case 'fast-path-handoff':
    case 'full-repoll':
    case 'startup-verification':
      return 'normal';
  }
}

/**
 * Polling Group - manages Tier 2 persistent polling
 */
export class PollingGroup {
  private entries = new Map<string, PollingGroupEntry>();
  private settings: PollingGroupSettings;

  // Track open items per SD and type (union of all windows)
  // Structure: sdId -> itemType -> Set<itemId>
  private openItems = new Map<string, Map<PollingItemType, Set<string>>>();
  private itemsInLists = new Map<string, Map<PollingItemType, Set<string>>>();

  // Track open items per window for multi-window support
  // Structure: windowId -> sdId -> itemType -> Set<itemId>
  private openItemsPerWindow = new Map<string, Map<string, Map<PollingItemType, Set<string>>>>();
  private itemsInListsPerWindow = new Map<string, Map<string, Map<PollingItemType, Set<string>>>>();

  // Rate limiting state
  private recentPolls: { timestamp: number; wasHit: boolean }[] = [];
  private readonly RATE_WINDOW_MS = 60000; // 1 minute window for rate calculation

  // FIFO queue for ordering within priority levels
  private highPriorityQueue: string[] = []; // entry keys
  private normalPriorityQueue: string[] = []; // entry keys

  constructor(settings: PollingGroupSettings) {
    this.settings = settings;
  }

  /**
   * Update settings (e.g., when user changes preferences)
   */
  updateSettings(settings: Partial<PollingGroupSettings>): void {
    this.settings = { ...this.settings, ...settings };
  }

  /**
   * Get current settings
   */
  getSettings(): Readonly<PollingGroupSettings> {
    return this.settings;
  }

  /**
   * Add an item to the polling group
   */
  add(input: PollingGroupAddInput): void {
    const key = entryKey(input.itemId, input.itemType, input.sdId);
    const existing = this.entries.get(key);

    if (existing) {
      // Merge expected sequences (keep highest)
      for (const [instanceId, seq] of input.expectedSequences) {
        const existingSeq = existing.expectedSequences.get(instanceId) ?? 0;
        if (seq > existingSeq) {
          existing.expectedSequences.set(instanceId, seq);
        }
      }
      // Update reason if new reason has higher priority
      if (priorityForReason(input.reason) === 'high' && existing.priority === 'normal') {
        existing.reason = input.reason;
        existing.priority = 'high';
        // Move to high priority queue
        this.normalPriorityQueue = this.normalPriorityQueue.filter((k) => k !== key);
        if (!this.highPriorityQueue.includes(key)) {
          this.highPriorityQueue.push(key);
        }
      }
      return;
    }

    const now = Date.now();
    const priority = this.calculatePriority(input.itemId, input.itemType, input.sdId, input.reason);

    const entry: PollingGroupEntry = {
      itemId: input.itemId,
      itemType: input.itemType,
      sdId: input.sdId,
      expectedSequences: new Map(input.expectedSequences),
      caughtUpSequences: new Set(),
      addedAt: now,
      lastPolledAt: 0,
      reason: input.reason,
      priority,
      hasBeenPolled: false,
    };

    this.entries.set(key, entry);

    // Add to appropriate queue
    if (priority === 'high') {
      this.highPriorityQueue.push(key);
    } else {
      this.normalPriorityQueue.push(key);
    }
  }

  /**
   * Remove an item from the polling group
   */
  remove(itemId: string, itemType: PollingItemType, sdId: string): void {
    const key = entryKey(itemId, itemType, sdId);
    this.entries.delete(key);
    this.highPriorityQueue = this.highPriorityQueue.filter((k) => k !== key);
    this.normalPriorityQueue = this.normalPriorityQueue.filter((k) => k !== key);
  }

  /**
   * Remove all entries belonging to a specific SD.
   * Called when an SD is deleted to stop polling its items.
   */
  removeBySd(sdId: string): void {
    const prefix = `${sdId}:`;
    for (const key of this.entries.keys()) {
      if (key.startsWith(prefix)) {
        this.entries.delete(key);
      }
    }
    this.highPriorityQueue = this.highPriorityQueue.filter((k) => !k.startsWith(prefix));
    this.normalPriorityQueue = this.normalPriorityQueue.filter((k) => !k.startsWith(prefix));

    // Clear open items / items-in-lists tracking for this SD
    this.openItems.delete(sdId);
    this.itemsInLists.delete(sdId);

    // Clear per-window tracking for this SD
    for (const windowMap of this.openItemsPerWindow.values()) {
      windowMap.delete(sdId);
    }
    for (const windowMap of this.itemsInListsPerWindow.values()) {
      windowMap.delete(sdId);
    }
  }

  /**
   * Get an entry by itemId, itemType, and sdId
   */
  getEntry(itemId: string, itemType: PollingItemType, sdId: string): PollingGroupEntry | undefined {
    return this.entries.get(entryKey(itemId, itemType, sdId));
  }

  /**
   * Calculate priority based on reason and current state
   */
  private calculatePriority(
    itemId: string,
    itemType: PollingItemType,
    sdId: string,
    reason: PollingGroupReason
  ): PollingPriority {
    // Check if item is open or in lists
    const openItemsForSd = this.openItems.get(sdId)?.get(itemType);
    if (openItemsForSd?.has(itemId)) {
      return 'high';
    }
    const itemsInListsForSd = this.itemsInLists.get(sdId)?.get(itemType);
    if (itemsInListsForSd?.has(itemId)) {
      return 'high';
    }
    return priorityForReason(reason);
  }

  /**
   * Get the next batch of notes to poll, respecting rate limits and priorities
   */
  getNextBatch(maxCount: number): PollingGroupEntry[] {
    // Calculate available capacity based on rate limit and recent activity
    const availableCapacity = this.calculateAvailableCapacity();
    const batchSize = Math.min(maxCount, availableCapacity);

    if (batchSize <= 0) {
      return [];
    }

    const result: PollingGroupEntry[] = [];

    // Calculate how many of each priority we have
    const highAvailable = this.highPriorityQueue.length;
    const normalAvailable = this.normalPriorityQueue.length;

    // Reserve capacity for normal priority, but only if there are normal items
    // and only take reserve from what's available
    let highCapacity: number;

    if (normalAvailable === 0) {
      // No normal priority items - all capacity goes to high
      highCapacity = batchSize;
    } else if (highAvailable === 0) {
      // No high priority items - all capacity goes to normal
      highCapacity = 0;
    } else {
      // Both available - use reserve calculation
      // High priority gets first pick, then reserve kicks in
      // Reserve only applies when high priority could use more than (1-reserve) of capacity
      const reserveRatio = this.settings.normalPriorityReserve;
      const maxHighCapacity = Math.ceil(batchSize * (1 - reserveRatio));

      if (highAvailable >= maxHighCapacity) {
        // High priority can fill its allocation - apply reserve
        highCapacity = maxHighCapacity;
      } else {
        // High priority can't fill its allocation - give it all it needs
        highCapacity = Math.min(highAvailable, batchSize);
      }
    }

    // First, fill high priority slots
    let highCount = 0;
    const highToRemove: number[] = [];
    for (let i = 0; i < this.highPriorityQueue.length && highCount < highCapacity; i++) {
      const key = this.highPriorityQueue[i];
      const entry = key ? this.entries.get(key) : undefined;
      if (entry) {
        result.push(entry);
        highCount++;
        highToRemove.push(i);
      }
    }

    // Move polled entries to end of queue (FIFO)
    for (let i = highToRemove.length - 1; i >= 0; i--) {
      const idx = highToRemove[i];
      if (idx !== undefined) {
        const [removed] = this.highPriorityQueue.splice(idx, 1);
        if (removed) {
          this.highPriorityQueue.push(removed);
        }
      }
    }

    // Then fill normal priority slots (use remaining capacity + reserve)
    const normalCapacity = batchSize - result.length;
    let normalCount = 0;
    const normalToRemove: number[] = [];
    for (let i = 0; i < this.normalPriorityQueue.length && normalCount < normalCapacity; i++) {
      const key = this.normalPriorityQueue[i];
      const entry = key ? this.entries.get(key) : undefined;
      if (entry) {
        result.push(entry);
        normalCount++;
        normalToRemove.push(i);
      }
    }

    // Move polled entries to end of queue (FIFO)
    for (let i = normalToRemove.length - 1; i >= 0; i--) {
      const idx = normalToRemove[i];
      if (idx !== undefined) {
        const [removed] = this.normalPriorityQueue.splice(idx, 1);
        if (removed) {
          this.normalPriorityQueue.push(removed);
        }
      }
    }

    return result;
  }

  /**
   * Calculate available polling capacity based on rate limit and recent hits
   */
  private calculateAvailableCapacity(): number {
    // Clean up old polls
    const now = Date.now();
    this.recentPolls = this.recentPolls.filter((p) => now - p.timestamp < this.RATE_WINDOW_MS);

    // Calculate effective rate based on hits
    let effectivePolls = 0;
    for (const poll of this.recentPolls) {
      if (poll.wasHit) {
        effectivePolls += this.settings.hitRateMultiplier;
      } else {
        effectivePolls += 1;
      }
    }

    // Calculate remaining capacity
    const remaining = this.settings.pollRatePerMinute - effectivePolls;

    // Apply burst cap (convert to per-call basis)
    return Math.min(Math.max(0, Math.floor(remaining)), this.settings.maxBurstPerSecond);
  }

  /**
   * Mark an item as polled
   */
  markPolled(itemId: string, itemType: PollingItemType, sdId: string, wasHit: boolean): void {
    const key = entryKey(itemId, itemType, sdId);
    const entry = this.entries.get(key);

    if (entry) {
      entry.lastPolledAt = Date.now();
      entry.hasBeenPolled = true;
    }

    // Track for rate limiting
    this.recentPolls.push({
      timestamp: Date.now(),
      wasHit,
    });
  }

  /**
   * Update the actual sequence we received for an instance.
   * If the actual sequence >= expected, marks the instance as caught up.
   *
   * @param itemId Item ID
   * @param itemType Item type
   * @param sdId Storage directory ID
   * @param instanceId Source instance ID
   * @param actualSequence The sequence we actually received from CRDT log
   */
  updateSequence(
    itemId: string,
    itemType: PollingItemType,
    sdId: string,
    instanceId: string,
    actualSequence: number
  ): void {
    const entry = this.entries.get(entryKey(itemId, itemType, sdId));
    if (entry) {
      const expectedSeq = entry.expectedSequences.get(instanceId);
      if (expectedSeq !== undefined && actualSequence >= expectedSeq) {
        // Mark as caught up
        if (!entry.caughtUpSequences) {
          entry.caughtUpSequences = new Set();
        }
        entry.caughtUpSequences.add(instanceId);
      }
    }
  }

  /**
   * Add or update expected sequence for an instance
   */
  addExpectedSequence(
    itemId: string,
    itemType: PollingItemType,
    sdId: string,
    instanceId: string,
    sequence: number
  ): void {
    const entry = this.entries.get(entryKey(itemId, itemType, sdId));
    if (entry) {
      const existing = entry.expectedSequences.get(instanceId) ?? 0;
      if (sequence > existing) {
        entry.expectedSequences.set(instanceId, sequence);
      }
    }
  }

  /**
   * Mark a sequence as caught up (CRDT log has expected sequence)
   */
  markSequenceCaughtUp(
    itemId: string,
    itemType: PollingItemType,
    sdId: string,
    instanceId: string
  ): void {
    const entry = this.entries.get(entryKey(itemId, itemType, sdId));
    if (entry) {
      if (!entry.caughtUpSequences) {
        entry.caughtUpSequences = new Set();
      }
      entry.caughtUpSequences.add(instanceId);
    }
  }

  /**
   * Check if an item should exit the polling group based on its reason
   */
  checkExitCriteria(itemId: string, itemType: PollingItemType, sdId: string): boolean {
    const entry = this.entries.get(entryKey(itemId, itemType, sdId));
    if (!entry) {
      return true; // Not in group, consider "exited"
    }

    switch (entry.reason) {
      case 'fast-path-handoff': {
        // Exit when all expected sequences are caught up
        if (entry.expectedSequences.size === 0) {
          return true;
        }
        for (const instanceId of entry.expectedSequences.keys()) {
          if (!entry.caughtUpSequences?.has(instanceId)) {
            return false;
          }
        }
        return true;
      }

      case 'full-repoll': {
        // Exit after one poll
        return entry.hasBeenPolled;
      }

      case 'open-item': {
        // Exit when item is no longer open
        const openItemsForSd = this.openItems.get(sdId)?.get(itemType);
        return !openItemsForSd?.has(itemId);
      }

      case 'items-list': {
        // Exit when item is no longer in any list
        const itemsInListsForSd = this.itemsInLists.get(sdId)?.get(itemType);
        return !itemsInListsForSd?.has(itemId);
      }

      case 'recent-edit': {
        // Exit when outside the recent edit window
        const elapsed = Date.now() - entry.addedAt;
        return elapsed > this.settings.recentEditWindowMs;
      }

      case 'startup-verification': {
        // Same as fast-path-handoff: exit when all expected sequences are caught up
        if (entry.expectedSequences.size === 0) {
          return true;
        }
        for (const instanceId of entry.expectedSequences.keys()) {
          if (!entry.caughtUpSequences?.has(instanceId)) {
            return false;
          }
        }
        return true;
      }
    }
  }

  /**
   * Set open items for an SD and item type (union of all windows)
   */
  setOpenItems(sdId: string, itemType: PollingItemType, itemIds: Set<string>): void {
    let sdMap = this.openItems.get(sdId);
    if (!sdMap) {
      sdMap = new Map();
      this.openItems.set(sdId, sdMap);
    }
    sdMap.set(itemType, itemIds);
    this.updatePriorities(sdId, itemType);
  }

  /**
   * Set items in lists for an SD and item type (union of all windows)
   */
  setItemsInLists(sdId: string, itemType: PollingItemType, itemIds: Set<string>): void {
    let sdMap = this.itemsInLists.get(sdId);
    if (!sdMap) {
      sdMap = new Map();
      this.itemsInLists.set(sdId, sdMap);
    }
    sdMap.set(itemType, itemIds);
    this.updatePriorities(sdId, itemType);
  }

  /**
   * Set open items for a specific window
   */
  setOpenItemsForWindow(
    windowId: string,
    sdId: string,
    itemType: PollingItemType,
    itemIds: Set<string>
  ): void {
    let windowMap = this.openItemsPerWindow.get(windowId);
    if (!windowMap) {
      windowMap = new Map();
      this.openItemsPerWindow.set(windowId, windowMap);
    }
    let sdMap = windowMap.get(sdId);
    if (!sdMap) {
      sdMap = new Map();
      windowMap.set(sdId, sdMap);
    }
    sdMap.set(itemType, itemIds);
    this.rebuildOpenItemsUnion(sdId, itemType);
  }

  /**
   * Set items in lists for a specific window
   */
  setItemsInListsForWindow(
    windowId: string,
    sdId: string,
    itemType: PollingItemType,
    itemIds: Set<string>
  ): void {
    let windowMap = this.itemsInListsPerWindow.get(windowId);
    if (!windowMap) {
      windowMap = new Map();
      this.itemsInListsPerWindow.set(windowId, windowMap);
    }
    let sdMap = windowMap.get(sdId);
    if (!sdMap) {
      sdMap = new Map();
      windowMap.set(sdId, sdMap);
    }
    sdMap.set(itemType, itemIds);
    this.rebuildItemsInListsUnion(sdId, itemType);
  }

  /**
   * Remove a window (when it closes)
   */
  removeWindow(windowId: string): void {
    const openItemsForWindow = this.openItemsPerWindow.get(windowId);
    const itemsInListsForWindow = this.itemsInListsPerWindow.get(windowId);

    // Track affected SDs and item types
    const affectedCombinations = new Map<string, Set<PollingItemType>>();

    if (openItemsForWindow) {
      for (const [sdId, typeMap] of openItemsForWindow.entries()) {
        let affectedTypes = affectedCombinations.get(sdId);
        if (!affectedTypes) {
          affectedTypes = new Set();
          affectedCombinations.set(sdId, affectedTypes);
        }
        for (const itemType of typeMap.keys()) {
          affectedTypes.add(itemType);
        }
      }
    }

    if (itemsInListsForWindow) {
      for (const [sdId, typeMap] of itemsInListsForWindow.entries()) {
        let affectedTypes = affectedCombinations.get(sdId);
        if (!affectedTypes) {
          affectedTypes = new Set();
          affectedCombinations.set(sdId, affectedTypes);
        }
        for (const itemType of typeMap.keys()) {
          affectedTypes.add(itemType);
        }
      }
    }

    // Remove window
    this.openItemsPerWindow.delete(windowId);
    this.itemsInListsPerWindow.delete(windowId);

    // Rebuild unions for affected SDs and item types
    for (const [sdId, itemTypes] of affectedCombinations.entries()) {
      for (const itemType of itemTypes) {
        this.rebuildOpenItemsUnion(sdId, itemType);
        this.rebuildItemsInListsUnion(sdId, itemType);
      }
    }
  }

  /**
   * Rebuild the open items union for an SD and item type from all windows
   */
  private rebuildOpenItemsUnion(sdId: string, itemType: PollingItemType): void {
    const union = new Set<string>();

    for (const windowItems of this.openItemsPerWindow.values()) {
      const itemsForSd = windowItems.get(sdId)?.get(itemType);
      if (itemsForSd) {
        for (const itemId of itemsForSd) {
          union.add(itemId);
        }
      }
    }

    let sdMap = this.openItems.get(sdId);
    if (!sdMap) {
      sdMap = new Map();
      this.openItems.set(sdId, sdMap);
    }
    sdMap.set(itemType, union);
    this.updatePriorities(sdId, itemType);
  }

  /**
   * Rebuild the items-in-lists union for an SD and item type from all windows
   */
  private rebuildItemsInListsUnion(sdId: string, itemType: PollingItemType): void {
    const union = new Set<string>();

    for (const windowItems of this.itemsInListsPerWindow.values()) {
      const itemsForSd = windowItems.get(sdId)?.get(itemType);
      if (itemsForSd) {
        for (const itemId of itemsForSd) {
          union.add(itemId);
        }
      }
    }

    let sdMap = this.itemsInLists.get(sdId);
    if (!sdMap) {
      sdMap = new Map();
      this.itemsInLists.set(sdId, sdMap);
    }
    sdMap.set(itemType, union);
    this.updatePriorities(sdId, itemType);
  }

  /**
   * Update priorities for entries in an SD and item type based on open items / items-in-lists
   */
  private updatePriorities(sdId: string, itemType: PollingItemType): void {
    const openItemsForSd = this.openItems.get(sdId)?.get(itemType) ?? new Set<string>();
    const itemsInListsForSd = this.itemsInLists.get(sdId)?.get(itemType) ?? new Set<string>();

    for (const [key, entry] of this.entries) {
      if (entry.sdId !== sdId || entry.itemType !== itemType) continue;

      const shouldBeHigh = openItemsForSd.has(entry.itemId) || itemsInListsForSd.has(entry.itemId);

      if (shouldBeHigh && entry.priority === 'normal') {
        // Upgrade to high priority
        entry.priority = 'high';
        this.normalPriorityQueue = this.normalPriorityQueue.filter((k) => k !== key);
        if (!this.highPriorityQueue.includes(key)) {
          this.highPriorityQueue.push(key);
        }
      } else if (!shouldBeHigh && entry.priority === 'high') {
        // Downgrade to normal priority (unless reason dictates high)
        const reasonPriority = priorityForReason(entry.reason);
        if (reasonPriority === 'normal') {
          entry.priority = 'normal';
          this.highPriorityQueue = this.highPriorityQueue.filter((k) => k !== key);
          if (!this.normalPriorityQueue.includes(key)) {
            this.normalPriorityQueue.push(key);
          }
        }
      }
    }
  }

  /**
   * Get status for UI display (with serializable entries for IPC transport)
   */
  getStatus(nextFullRepollIn: number | null = null): PollingGroupStatus {
    const entries = Array.from(this.entries.values());
    const highPriorityCount = entries.filter((e) => e.priority === 'high').length;
    const normalPriorityCount = entries.filter((e) => e.priority === 'normal').length;

    // Calculate current effective rate
    const now = Date.now();
    const recentPollsInWindow = this.recentPolls.filter(
      (p) => now - p.timestamp < this.RATE_WINDOW_MS
    );
    const recentHits = recentPollsInWindow.filter((p) => p.wasHit).length;
    const recentMisses = recentPollsInWindow.filter((p) => !p.wasHit).length;

    // Calculate effective rate (accounting for hit multiplier)
    let effectivePolls = 0;
    for (const poll of recentPollsInWindow) {
      effectivePolls += poll.wasHit ? this.settings.hitRateMultiplier : 1;
    }

    // Convert entries to serializable form
    const serializedEntries: PollingGroupEntrySerialized[] = entries.map((entry) => ({
      itemId: entry.itemId,
      itemType: entry.itemType,
      sdId: entry.sdId,
      expectedSequences: Object.fromEntries(entry.expectedSequences),
      caughtUpSequences: entry.caughtUpSequences ? Array.from(entry.caughtUpSequences) : [],
      addedAt: entry.addedAt,
      lastPolledAt: entry.lastPolledAt,
      reason: entry.reason,
      priority: entry.priority,
      hasBeenPolled: entry.hasBeenPolled,
    }));

    return {
      totalEntries: entries.length,
      highPriorityCount,
      normalPriorityCount,
      entries: serializedEntries,
      currentRatePerMinute: effectivePolls,
      recentHits,
      recentMisses,
      nextFullRepollIn,
    };
  }

  /**
   * Clear all entries (for testing or reset)
   */
  clear(): void {
    this.entries.clear();
    this.highPriorityQueue = [];
    this.normalPriorityQueue = [];
    this.recentPolls = [];
    this.openItems.clear();
    this.itemsInLists.clear();
    this.openItemsPerWindow.clear();
    this.itemsInListsPerWindow.clear();
  }
}
