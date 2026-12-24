/**
 * StartupStageTracker Tests
 *
 * Tests for the startup progress tracking module that manages
 * stage transitions and emits updates for the splash window.
 */

import { StartupStageTracker } from '../startup-stage-tracker';
import type { StartupStage } from '../startup-stage-tracker';

describe('StartupStageTracker', () => {
  const defaultStages: StartupStage[] = [
    { id: 'profile', label: 'Profile loaded', status: 'pending' },
    { id: 'storage', label: 'Storage ready', status: 'pending' },
    { id: 'scanning', label: 'Scanning for items', status: 'pending' },
    { id: 'loading', label: 'Loading items', status: 'pending' },
  ];

  it('should initialize with all stages pending', () => {
    const tracker = new StartupStageTracker(defaultStages);
    const state = tracker.getState();
    expect(state.complete).toBe(false);
    expect(state.stages).toHaveLength(4);
    expect(state.stages.every((s) => s.status === 'pending')).toBe(true);
  });

  it('should advance first stage to active on first advance()', () => {
    const tracker = new StartupStageTracker(defaultStages);
    tracker.advance('profile');
    const state = tracker.getState();
    expect(state.stages[0]!.status).toBe('active');
    expect(state.stages[1]!.status).toBe('pending');
  });

  it('should mark previous stage done when advancing to next', () => {
    const tracker = new StartupStageTracker(defaultStages);
    tracker.advance('profile');
    tracker.advance('storage');
    const state = tracker.getState();
    expect(state.stages[0]!.status).toBe('done');
    expect(state.stages[1]!.status).toBe('active');
    expect(state.stages[2]!.status).toBe('pending');
  });

  it('should complete when last stage is marked done', () => {
    const tracker = new StartupStageTracker(defaultStages);
    tracker.advance('profile');
    tracker.advance('storage');
    tracker.advance('scanning');
    tracker.advance('loading');
    tracker.complete();
    const state = tracker.getState();
    expect(state.complete).toBe(true);
    expect(state.stages.every((s) => s.status === 'done')).toBe(true);
  });

  it('should support detail text on stages', () => {
    const tracker = new StartupStageTracker(defaultStages);
    tracker.advance('scanning');
    tracker.updateDetail('scanning', '847 found');
    const state = tracker.getState();
    const scanning = state.stages.find((s) => s.id === 'scanning');
    expect(scanning?.detail).toBe('847 found');
  });

  it('should call onChange callback on advance', () => {
    const onChange = jest.fn();
    const tracker = new StartupStageTracker(defaultStages, { onChange });
    tracker.advance('profile');
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ complete: false }));
  });

  it('should call onChange callback on complete', () => {
    const onChange = jest.fn();
    const tracker = new StartupStageTracker(defaultStages, { onChange });
    tracker.advance('profile');
    tracker.complete();
    // advance + complete = 2 calls
    expect(onChange).toHaveBeenCalledTimes(2);
    const lastCall = onChange.mock.calls[1]![0];
    expect(lastCall.complete).toBe(true);
  });

  it('should call onChange callback on detail update', () => {
    const onChange = jest.fn();
    const tracker = new StartupStageTracker(defaultStages, { onChange });
    tracker.advance('scanning');
    onChange.mockClear();
    tracker.updateDetail('scanning', '100 found');
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it('should skip stages when advancing past them', () => {
    const tracker = new StartupStageTracker(defaultStages);
    // Jump straight to scanning, skipping profile and storage
    tracker.advance('scanning');
    const state = tracker.getState();
    expect(state.stages[0]!.status).toBe('done');
    expect(state.stages[1]!.status).toBe('done');
    expect(state.stages[2]!.status).toBe('active');
    expect(state.stages[3]!.status).toBe('pending');
  });

  it('should not regress to an earlier stage', () => {
    const tracker = new StartupStageTracker(defaultStages);
    tracker.advance('scanning');
    tracker.advance('profile'); // should be ignored
    const state = tracker.getState();
    expect(state.stages[2]!.status).toBe('active');
  });

  it('should track elapsed time', () => {
    const tracker = new StartupStageTracker(defaultStages);
    const elapsed = tracker.getElapsedMs();
    expect(elapsed).toBeGreaterThanOrEqual(0);
    expect(elapsed).toBeLessThan(1000); // should be near-instant in test
  });

  it('should return immutable copies of state', () => {
    const tracker = new StartupStageTracker(defaultStages);
    const state1 = tracker.getState();
    tracker.advance('profile');
    const state2 = tracker.getState();
    // state1 should not have been mutated
    expect(state1.stages[0]!.status).toBe('pending');
    expect(state2.stages[0]!.status).toBe('active');
  });

  it('should include appVersion in state when provided', () => {
    const tracker = new StartupStageTracker(defaultStages, { appVersion: 'v0.3.12' });
    const state = tracker.getState();
    expect(state.appVersion).toBe('v0.3.12');
  });

  it('should include appVersion with nightly info', () => {
    const tracker = new StartupStageTracker(defaultStages, {
      appVersion: 'v0.3.12-nightly (abc1234)',
    });
    const state = tracker.getState();
    expect(state.appVersion).toBe('v0.3.12-nightly (abc1234)');
  });

  it('should omit appVersion from state when not provided', () => {
    const tracker = new StartupStageTracker(defaultStages);
    const state = tracker.getState();
    expect(state.appVersion).toBeUndefined();
  });

  it('should include appVersion in onChange callback state', () => {
    const onChange = jest.fn();
    const tracker = new StartupStageTracker(defaultStages, {
      appVersion: 'v1.0.0',
      onChange,
    });
    tracker.advance('profile');
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ appVersion: 'v1.0.0' }));
  });

  it('should not call onChange after complete', () => {
    const onChange = jest.fn();
    const tracker = new StartupStageTracker(defaultStages, { onChange });
    tracker.advance('loading');
    tracker.complete();
    onChange.mockClear();
    tracker.advance('profile'); // should be ignored
    tracker.updateDetail('loading', 'test');
    expect(onChange).not.toHaveBeenCalled();
  });

  // ── Timing / marks enrichment (Phase 1) ──────────────────────────────────

  it('getTimings: returns StartupTimings with four stages and correct ids', () => {
    const tracker = new StartupStageTracker(defaultStages);
    tracker.advance('profile');
    tracker.advance('storage');
    tracker.advance('scanning');
    tracker.advance('loading');
    tracker.complete();
    const t = tracker.getTimings();
    expect(t.stages.map((s) => s.id)).toEqual(['profile', 'storage', 'scanning', 'loading']);
    expect(typeof t.totalMs).toBe('number');
    expect(t.totalMs).toBeGreaterThanOrEqual(0);
  });

  it('getTimings: each stage has startedAtMs, endedAtMs, durationMs', () => {
    const tracker = new StartupStageTracker(defaultStages);
    tracker.advance('profile');
    tracker.advance('storage');
    tracker.complete();
    const t = tracker.getTimings();
    for (const s of t.stages) {
      expect(typeof s.startedAtMs).toBe('number');
      expect(typeof s.endedAtMs).toBe('number');
      expect(typeof s.durationMs).toBe('number');
      expect(s.durationMs).toBeGreaterThanOrEqual(0);
    }
  });

  it('getTimings: stage durationMs equals endedAtMs - startedAtMs', () => {
    const tracker = new StartupStageTracker(defaultStages);
    tracker.advance('profile');
    tracker.advance('storage');
    tracker.complete();
    const t = tracker.getTimings();
    for (const s of t.stages) {
      expect(s.durationMs).toBeCloseTo(s.endedAtMs - s.startedAtMs, 0);
    }
  });

  it('getTimings: stages appear in declaration order', () => {
    const tracker = new StartupStageTracker(defaultStages);
    tracker.advance('loading'); // skip to last
    tracker.complete();
    const t = tracker.getTimings();
    expect(t.stages[0]!.id).toBe('profile');
    expect(t.stages[3]!.id).toBe('loading');
  });

  it('addMark: recorded marks appear in getTimings().marks', () => {
    const tracker = new StartupStageTracker(defaultStages);
    tracker.advance('profile');
    tracker.addMark('db-opened');
    tracker.addMark('sds-loaded', { count: 3 });
    tracker.complete();
    const t = tracker.getTimings();
    const labels = t.marks.map((m) => m.label);
    expect(labels).toContain('db-opened');
    expect(labels).toContain('sds-loaded');
  });

  it('addMark: mark data payload is preserved', () => {
    const tracker = new StartupStageTracker(defaultStages);
    tracker.advance('profile');
    tracker.addMark('sds-loaded', { count: 5 });
    tracker.complete();
    const t = tracker.getTimings();
    const mark = t.marks.find((m) => m.label === 'sds-loaded');
    expect(mark?.data).toEqual({ count: 5 });
  });

  it('addMark: mark without data has no data field', () => {
    const tracker = new StartupStageTracker(defaultStages);
    tracker.addMark('db-opened');
    tracker.complete();
    const t = tracker.getTimings();
    const mark = t.marks.find((m) => m.label === 'db-opened');
    expect(mark?.data).toBeUndefined();
  });

  it('addMark: mark atMs is a number >= 0', () => {
    const tracker = new StartupStageTracker(defaultStages);
    tracker.addMark('db-opened');
    tracker.complete();
    const t = tracker.getTimings();
    const mark = t.marks.find((m) => m.label === 'db-opened');
    expect(typeof mark?.atMs).toBe('number');
    expect(mark!.atMs).toBeGreaterThanOrEqual(0);
  });

  it('addMark: marks appear in insertion order', () => {
    const tracker = new StartupStageTracker(defaultStages);
    tracker.addMark('first');
    tracker.addMark('second');
    tracker.addMark('third');
    tracker.complete();
    const t = tracker.getTimings();
    const labels = t.marks.map((m) => m.label);
    expect(labels.indexOf('first')).toBeLessThan(labels.indexOf('second'));
    expect(labels.indexOf('second')).toBeLessThan(labels.indexOf('third'));
  });

  it('getTimings: totalMs equals elapsed time from construction to complete()', () => {
    const tracker = new StartupStageTracker(defaultStages);
    tracker.advance('profile');
    tracker.complete();
    const t = tracker.getTimings();
    expect(t.totalMs).toBeGreaterThanOrEqual(0);
    expect(t.totalMs).toBeLessThan(5000); // sanity check
  });
});
