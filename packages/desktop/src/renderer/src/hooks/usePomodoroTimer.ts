/**
 * usePomodoroTimer Hook
 *
 * Manages Pomodoro timer state: countdown, phase transitions, live word count,
 * and session persistence.
 *
 * Phases: work → short_break → long_break (user controls transitions manually)
 * Word count: baseline captured at session start via note:getTotalWordCount,
 * increments tracked via note:updated events.
 */

import { useState, useEffect, useRef, useCallback } from 'react';
import type { PomodoroSession } from '@notecove/shared';
import { usePomodoroSettings } from '../contexts/PomodoroSettingsContext';
import { isElectron } from '../utils/platform';

export type PomodoroPhase = 'work' | 'short_break' | 'long_break';
export type PomodoroTimerState = 'idle' | 'running' | 'paused' | 'completed';

export interface PomodoroTimerStatus {
  /** Current phase of the timer */
  phase: PomodoroPhase;
  /** Current timer state */
  timerState: PomodoroTimerState;
  /** Seconds remaining in the current session */
  secondsRemaining: number;
  /** Total seconds for the current phase (for progress calculation) */
  totalSeconds: number;
  /** Words typed so far in the current work session */
  liveWordCount: number;
  /** Start the current phase, optionally with a custom duration in seconds */
  start: (options?: PomodoroStartOptions) => void;
  /** Pause a running timer */
  pause: () => void;
  /** Resume a paused timer */
  resume: () => void;
  /** Advance to the next phase (after completion or manually) */
  nextPhase: (phase: PomodoroPhase) => void;
  /** Reset back to idle for the current phase */
  reset: () => void;
}

/** Active SD ID to track word count for — must be provided by the parent */
interface UsePomodoroTimerOptions {
  sdId: string | null;
  /** Called when a phase completes naturally (timer hits 0) */
  onPhaseComplete?: (phase: PomodoroPhase, wordsTyped: number) => void;
}

export interface PomodoroStartOptions {
  /** Override the duration for this session in seconds */
  overrideSeconds?: number;
}

function phaseDurationSeconds(
  phase: PomodoroPhase,
  workDuration: number,
  shortBreakDuration: number,
  longBreakDuration: number
): number {
  switch (phase) {
    case 'work':
      return workDuration * 60;
    case 'short_break':
      return shortBreakDuration * 60;
    case 'long_break':
      return longBreakDuration * 60;
  }
}

export function usePomodoroTimer({
  sdId,
  onPhaseComplete,
}: UsePomodoroTimerOptions): PomodoroTimerStatus {
  const { workDuration, shortBreakDuration, longBreakDuration } = usePomodoroSettings();

  const [phase, setPhase] = useState<PomodoroPhase>('work');
  const [timerState, setTimerState] = useState<PomodoroTimerState>('idle');
  const [secondsRemaining, setSecondsRemaining] = useState<number>(workDuration * 60);
  const [liveWordCount, setLiveWordCount] = useState(0);

  // Refs for session tracking (not state — don't need to trigger re-renders)
  const sessionStartTimeRef = useRef<number>(0);
  const wordCountBaselineRef = useRef<number>(0);
  const currentWordTotalRef = useRef<number>(0);
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const phaseRef = useRef(phase);
  phaseRef.current = phase;
  const onPhaseCompleteRef = useRef(onPhaseComplete);
  onPhaseCompleteRef.current = onPhaseComplete;

  const totalSeconds = phaseDurationSeconds(
    phase,
    workDuration,
    shortBreakDuration,
    longBreakDuration
  );

  // Keep secondsRemaining in sync with duration settings when idle
  useEffect(() => {
    if (timerState === 'idle') {
      setSecondsRemaining(
        phaseDurationSeconds(phase, workDuration, shortBreakDuration, longBreakDuration)
      );
    }
  }, [phase, workDuration, shortBreakDuration, longBreakDuration, timerState]);

  // Subscribe to note:updated events to track live word count during a work session
  useEffect(() => {
    if (!isElectron() || !sdId || timerState === 'idle' || phase !== 'work') return;

    const handleNoteUpdated = (_noteId: string, _update: Uint8Array): void => {
      // Re-fetch total word count for the SD to get accurate running total
      void window.electronAPI.note.getTotalWordCount(sdId).then((total) => {
        currentWordTotalRef.current = total;
        const typed = Math.max(0, total - wordCountBaselineRef.current);
        setLiveWordCount(typed);
      });
    };

    const cleanup = window.electronAPI.note.onUpdated(handleNoteUpdated);
    return cleanup;
  }, [sdId, timerState, phase]);

  const clearInterval_ = useCallback(() => {
    if (intervalRef.current !== null) {
      clearInterval(intervalRef.current);
      intervalRef.current = null;
    }
  }, []);

  const saveSession = useCallback(
    async (endTime: number): Promise<void> => {
      if (!isElectron() || !sdId || phaseRef.current !== 'work') return;

      const wordsTyped = Math.max(0, currentWordTotalRef.current - wordCountBaselineRef.current);

      const session: PomodoroSession = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
        sdId,
        startTime: sessionStartTimeRef.current,
        endTime,
        wordCount: wordsTyped,
        sessionType: phaseRef.current,
      };

      try {
        await window.electronAPI.pomodoro.saveSession(session);
      } catch (err) {
        console.error('[Pomodoro] Failed to save session:', err);
      }
    },
    [sdId]
  );

  /** Shared tick handler used by both start() and resume() */
  const startInterval = useCallback(() => {
    intervalRef.current = setInterval(() => {
      setSecondsRemaining((prev) => {
        if (prev <= 1) {
          clearInterval_();
          const endTime = Date.now();
          setTimerState('completed');

          void saveSession(endTime).then(() => {
            const wordsTyped = Math.max(
              0,
              currentWordTotalRef.current - wordCountBaselineRef.current
            );
            onPhaseCompleteRef.current?.(phaseRef.current, wordsTyped);
          });

          return 0;
        }
        return prev - 1;
      });
    }, 1000);
  }, [clearInterval_, saveSession]);

  const start = useCallback(
    (options?: PomodoroStartOptions) => {
      if (timerState !== 'idle') return;

      if (options?.overrideSeconds !== undefined) {
        setSecondsRemaining(options.overrideSeconds);
      }

      sessionStartTimeRef.current = Date.now();
      setLiveWordCount(0);
      wordCountBaselineRef.current = 0;
      currentWordTotalRef.current = 0;

      if (isElectron() && sdId && phase === 'work') {
        void window.electronAPI.note.getTotalWordCount(sdId).then((total) => {
          wordCountBaselineRef.current = total;
          currentWordTotalRef.current = total;
        });
      }

      setTimerState('running');
      startInterval();
    },
    [timerState, phase, sdId, startInterval]
  );

  const pause = useCallback(() => {
    if (timerState !== 'running') return;
    clearInterval_();
    setTimerState('paused');
  }, [timerState, clearInterval_]);

  const resume = useCallback(() => {
    if (timerState !== 'paused') return;
    setTimerState('running');
    startInterval();
  }, [timerState, startInterval]);

  const nextPhase = useCallback(
    (newPhase: PomodoroPhase) => {
      clearInterval_();
      setPhase(newPhase);
      setTimerState('idle');
      setSecondsRemaining(
        phaseDurationSeconds(newPhase, workDuration, shortBreakDuration, longBreakDuration)
      );
      setLiveWordCount(0);
      wordCountBaselineRef.current = 0;
      currentWordTotalRef.current = 0;
    },
    [clearInterval_, workDuration, shortBreakDuration, longBreakDuration]
  );

  const reset = useCallback(() => {
    clearInterval_();
    setTimerState('idle');
    setSecondsRemaining(
      phaseDurationSeconds(phase, workDuration, shortBreakDuration, longBreakDuration)
    );
    setLiveWordCount(0);
    wordCountBaselineRef.current = 0;
    currentWordTotalRef.current = 0;
  }, [clearInterval_, phase, workDuration, shortBreakDuration, longBreakDuration]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      clearInterval_();
    };
  }, [clearInterval_]);

  return {
    phase,
    timerState,
    secondsRemaining,
    totalSeconds,
    liveWordCount,
    start,
    pause,
    resume,
    nextPhase,
    reset,
  };
}
