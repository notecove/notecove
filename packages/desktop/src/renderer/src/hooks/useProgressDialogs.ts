/**
 * Hook for tracking async operation progress dialogs.
 *
 * Manages SD initialization, shutdown snapshot, and search reindex progress.
 * Each dialog auto-dismisses on completion and auto-closes on error after 3s.
 */

import { useState, useEffect } from 'react';

export interface SDInitProgress {
  open: boolean;
  step: number;
  total: number;
  message: string;
  error?: string;
  itemCurrent?: number;
  itemTotal?: number;
}

export interface ShutdownProgress {
  open: boolean;
  current: number;
  total: number;
}

export interface ReindexProgress {
  open: boolean;
  current: number;
  total: number;
  error?: string;
}

export interface ProgressDialogs {
  sdInitProgress: SDInitProgress;
  shutdownProgress: ShutdownProgress;
  reindexProgress: ReindexProgress;
}

export function useProgressDialogs(): ProgressDialogs {
  const [sdInitProgress, setSDInitProgress] = useState<SDInitProgress>({
    open: false,
    step: 0,
    total: 8,
    message: '',
  });

  const [shutdownProgress, setShutdownProgress] = useState<ShutdownProgress>({
    open: false,
    current: 0,
    total: 0,
  });

  const [reindexProgress, setReindexProgress] = useState<ReindexProgress>({
    open: false,
    current: 0,
    total: 0,
  });

  // Listen for SD init progress
  useEffect(() => {
    const unsubscribeProgress = window.electronAPI.sd.onInitProgress((data) => {
      setSDInitProgress({
        open: true,
        step: data.step,
        total: data.total,
        message: data.message,
        ...(data.itemCurrent != null ? { itemCurrent: data.itemCurrent } : {}),
        ...(data.itemTotal != null ? { itemTotal: data.itemTotal } : {}),
      });
    });

    const unsubscribeComplete = window.electronAPI.sd.onInitComplete(() => {
      setSDInitProgress({ open: false, step: 0, total: 8, message: '' });
    });

    const unsubscribeError = window.electronAPI.sd.onInitError((data) => {
      setSDInitProgress((prev) => ({
        ...prev,
        error: data.error,
      }));
      setTimeout(() => {
        setSDInitProgress({ open: false, step: 0, total: 8, message: '' });
      }, 3000);
    });

    return () => {
      unsubscribeProgress();
      unsubscribeComplete();
      unsubscribeError();
    };
  }, []);

  // Listen for shutdown progress
  useEffect(() => {
    const unsubscribeProgress = window.electronAPI.shutdown.onProgress((data) => {
      setShutdownProgress({
        open: true,
        current: data.current,
        total: data.total,
      });
    });

    const unsubscribeComplete = window.electronAPI.shutdown.onComplete(() => {
      setShutdownProgress({ open: false, current: 0, total: 0 });
    });

    return () => {
      unsubscribeProgress();
      unsubscribeComplete();
    };
  }, []);

  // Listen for reindex progress
  useEffect(() => {
    const unsubscribeProgress = window.electronAPI.tools.onReindexProgress((data) => {
      setReindexProgress({
        open: true,
        current: data.current,
        total: data.total,
      });
    });

    const unsubscribeComplete = window.electronAPI.tools.onReindexComplete(() => {
      setReindexProgress({ open: false, current: 0, total: 0 });
    });

    const unsubscribeError = window.electronAPI.tools.onReindexError((data) => {
      setReindexProgress((prev) => ({
        ...prev,
        error: data.error,
      }));
      setTimeout(() => {
        setReindexProgress({ open: false, current: 0, total: 0 });
      }, 3000);
    });

    return () => {
      unsubscribeProgress();
      unsubscribeComplete();
      unsubscribeError();
    };
  }, []);

  return { sdInitProgress, shutdownProgress, reindexProgress };
}
