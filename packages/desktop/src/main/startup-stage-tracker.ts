/**
 * Startup Stage Tracker
 *
 * Tracks startup progress through defined stages, emitting updates
 * for the splash window. Each stage transitions through:
 * pending → active → done
 *
 * Supports skipping stages (advancing past them marks them done)
 * and detail text (e.g., "847 found" or "422 / 1110").
 */

export interface StartupStage {
  id: string;
  label: string;
  status: 'pending' | 'active' | 'done';
  detail?: string;
}

export interface StartupState {
  stages: StartupStage[];
  complete: boolean;
  appVersion?: string;
}

export interface StartupTimingStage {
  id: string;
  label: string;
  startedAtMs: number;
  endedAtMs: number;
  durationMs: number;
}

export interface StartupTimingMark {
  label: string;
  atMs: number;
  data?: Record<string, unknown>;
}

export interface StartupTimings {
  stages: StartupTimingStage[];
  marks: StartupTimingMark[];
  totalMs: number;
}

interface StartupStageTrackerOptions {
  appVersion?: string;
  onChange?: (state: StartupState) => void;
}

export class StartupStageTracker {
  private stages: StartupStage[];
  private isComplete = false;
  private readonly startTime: number;
  private readonly onChange: ((state: StartupState) => void) | null;
  private readonly appVersion: string | undefined;

  // Per-stage timing: keyed by stage id
  private readonly stageStartMs = new Map<string, number>();
  private readonly stageEndMs = new Map<string, number>();

  // Point-in-time marks
  private readonly marks: StartupTimingMark[] = [];

  constructor(stages: StartupStage[], options?: StartupStageTrackerOptions) {
    // Deep copy to avoid mutation of input
    this.stages = stages.map((s) => ({ ...s, status: 'pending' as const }));
    this.startTime = Date.now();
    this.onChange = options?.onChange ?? null;
    this.appVersion = options?.appVersion;
  }

  /**
   * Advance to the given stage. All prior stages are marked done.
   * The target stage becomes active. If the target is at or before
   * the current active stage, this is a no-op.
   */
  advance(stageId: string): void {
    if (this.isComplete) return;

    const targetIndex = this.stages.findIndex((s) => s.id === stageId);
    if (targetIndex === -1) return;

    // Find current active index
    const currentActiveIndex = this.stages.findIndex((s) => s.status === 'active');

    // Don't regress
    if (currentActiveIndex >= targetIndex) return;

    const now = Date.now();

    // End the currently active stage
    if (currentActiveIndex !== -1) {
      const activeStage = this.stages[currentActiveIndex];
      if (activeStage && !this.stageEndMs.has(activeStage.id)) {
        this.stageEndMs.set(activeStage.id, now);
      }
    }

    // Mark all stages before target as done (skipped stages get zero-duration timing)
    for (let i = 0; i < targetIndex; i++) {
      const stage = this.stages[i];
      if (stage) {
        stage.status = 'done';
        if (!this.stageStartMs.has(stage.id)) this.stageStartMs.set(stage.id, now);
        if (!this.stageEndMs.has(stage.id)) this.stageEndMs.set(stage.id, now);
      }
    }

    // Mark target as active and record start time
    const target = this.stages[targetIndex];
    if (target) {
      target.status = 'active';
      if (!this.stageStartMs.has(target.id)) this.stageStartMs.set(target.id, now);
    }

    this.emitChange();
  }

  /**
   * Update the detail text for a stage (e.g., progress counts).
   */
  updateDetail(stageId: string, detail: string): void {
    if (this.isComplete) return;

    const stage = this.stages.find((s) => s.id === stageId);
    if (!stage) return;

    stage.detail = detail;
    this.emitChange();
  }

  /**
   * Mark startup as complete. All stages become done.
   */
  complete(): void {
    if (this.isComplete) return;

    const now = Date.now();
    for (const stage of this.stages) {
      stage.status = 'done';
      if (!this.stageStartMs.has(stage.id)) this.stageStartMs.set(stage.id, now);
      if (!this.stageEndMs.has(stage.id)) this.stageEndMs.set(stage.id, now);
    }
    this.isComplete = true;
    this.emitChange();
  }

  /**
   * Record a point-in-time event mark (e.g. 'db-opened', 'sds-loaded').
   * Marks are included in getTimings() and emitted with the startup timing line.
   */
  addMark(label: string, data?: Record<string, unknown>): void {
    const mark: StartupTimingMark = { label, atMs: Date.now() - this.startTime };
    if (data !== undefined) mark.data = data;
    this.marks.push(mark);
  }

  /**
   * Return structured timing data suitable for emitStartupTimings().
   * Calling this before complete() returns partial data.
   */
  getTimings(): StartupTimings {
    const now = Date.now();
    const timingStages: StartupTimingStage[] = this.stages.map((s) => {
      const startedAtMs = (this.stageStartMs.get(s.id) ?? now) - this.startTime;
      const endedAtMs = (this.stageEndMs.get(s.id) ?? now) - this.startTime;
      return {
        id: s.id,
        label: s.label,
        startedAtMs,
        endedAtMs,
        durationMs: endedAtMs - startedAtMs,
      };
    });
    return {
      stages: timingStages,
      marks: [...this.marks],
      totalMs: now - this.startTime,
    };
  }

  /**
   * Get a snapshot of the current state (immutable copy).
   */
  getState(): StartupState {
    return {
      stages: this.stages.map((s) => ({ ...s })),
      complete: this.isComplete,
      ...(this.appVersion !== undefined ? { appVersion: this.appVersion } : {}),
    };
  }

  /**
   * Get elapsed time since tracker creation in milliseconds.
   */
  getElapsedMs(): number {
    return Date.now() - this.startTime;
  }

  private emitChange(): void {
    this.onChange?.(this.getState());
  }
}
