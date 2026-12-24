/**
 * VideoPlayer Component
 *
 * Renders a local video file with custom HTML5 controls.
 * Used for displaying video attachments in notes and tasks.
 *
 * Features:
 * - Play/pause controls
 * - Progress bar with seeking
 * - Volume control
 * - Fullscreen toggle
 * - Duration display (current / total)
 * - Loading states and error handling
 *
 * @see plans/task-attachments/PLAN.md Phase 3.4
 */

import React, { useState, useRef, useEffect, useCallback } from 'react';
import { Box, IconButton, Slider, Tooltip, Typography, CircularProgress } from '@mui/material';
import PlayArrowIcon from '@mui/icons-material/PlayArrow';
import PauseIcon from '@mui/icons-material/Pause';
import VolumeUpIcon from '@mui/icons-material/VolumeUp';
import VolumeOffIcon from '@mui/icons-material/VolumeOff';
import FullscreenIcon from '@mui/icons-material/Fullscreen';
import FullscreenExitIcon from '@mui/icons-material/FullscreenExit';
import ErrorOutlineIcon from '@mui/icons-material/ErrorOutlined';

/**
 * Props for the VideoPlayer component
 */
interface VideoPlayerProps {
  /** Path to the video file (from IPC handler) */
  videoPath: string;
  /** Video filename */
  filename?: string;
  /** Width in pixels (optional, will fit container) */
  width?: number;
  /** Height in pixels (optional, will maintain aspect ratio) */
  height?: number;
  /** Whether the video should autoplay */
  autoPlay?: boolean;
  /** Whether the video should loop */
  loop?: boolean;
  /** Whether the node is selected in the editor */
  selected?: boolean;
  /** Callback when video fails to load */
  onError?: (error: Error) => void;
}

/**
 * Format time in seconds as MM:SS or HH:MM:SS
 */
function formatTime(seconds: number): string {
  if (isNaN(seconds) || !isFinite(seconds)) {
    return '0:00';
  }

  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const secs = Math.floor(seconds % 60);

  if (hours > 0) {
    return `${hours}:${minutes.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  }
  return `${minutes}:${secs.toString().padStart(2, '0')}`;
}

/**
 * VideoPlayer - Renders a local video file with custom controls
 */
export const VideoPlayer: React.FC<VideoPlayerProps> = ({
  videoPath,
  filename,
  width,
  height,
  autoPlay = false,
  loop = false,
  selected = false,
  onError,
}) => {
  const videoRef = useRef<HTMLVideoElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(1);
  const [isMuted, setIsMuted] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [hasError, setHasError] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string>('');
  const [showControls, setShowControls] = useState(true);
  const hideControlsTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  // Handle play/pause
  const togglePlay = useCallback(() => {
    if (!videoRef.current) return;

    if (isPlaying) {
      videoRef.current.pause();
    } else {
      void videoRef.current.play();
    }
  }, [isPlaying]);

  // Handle volume change
  const handleVolumeChange = useCallback((_event: Event, value: number | number[]) => {
    const newVolume = Array.isArray(value) ? value[0] : value;
    if (newVolume !== undefined && videoRef.current) {
      videoRef.current.volume = newVolume;
      setVolume(newVolume);
      setIsMuted(newVolume === 0);
    }
  }, []);

  // Handle mute toggle
  const toggleMute = useCallback(() => {
    if (!videoRef.current) return;

    if (isMuted) {
      videoRef.current.muted = false;
      setIsMuted(false);
      if (volume === 0) {
        videoRef.current.volume = 0.5;
        setVolume(0.5);
      }
    } else {
      videoRef.current.muted = true;
      setIsMuted(true);
    }
  }, [isMuted, volume]);

  // Handle seek
  const handleSeek = useCallback((_event: Event, value: number | number[]) => {
    const newTime = Array.isArray(value) ? value[0] : value;
    if (newTime !== undefined && videoRef.current) {
      videoRef.current.currentTime = newTime;
      setCurrentTime(newTime);
    }
  }, []);

  // Handle fullscreen toggle
  const toggleFullscreen = useCallback(() => {
    if (!containerRef.current) return;

    // Check if fullscreen API is available
    if (!containerRef.current.requestFullscreen) return;

    if (!document.fullscreenElement) {
      void containerRef.current.requestFullscreen();
    } else {
      void document.exitFullscreen();
    }
  }, []);

  // Video event handlers
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;

    const handlePlay = () => {
      setIsPlaying(true);
    };

    const handlePause = () => {
      setIsPlaying(false);
    };

    const handleTimeUpdate = () => {
      setCurrentTime(video.currentTime);
    };

    const handleDurationChange = () => {
      setDuration(video.duration);
    };

    const handleLoadedMetadata = () => {
      setIsLoading(false);
      setDuration(video.duration);
    };

    const handleWaiting = () => {
      setIsLoading(true);
    };

    const handleCanPlay = () => {
      setIsLoading(false);
    };

    const handleError = () => {
      setHasError(true);
      setIsLoading(false);
      const errorMsg = video.error ? `Video error: ${video.error.message}` : 'Failed to load video';
      setErrorMessage(errorMsg);
      if (onError) {
        onError(new Error(errorMsg));
      }
    };

    video.addEventListener('play', handlePlay);
    video.addEventListener('pause', handlePause);
    video.addEventListener('timeupdate', handleTimeUpdate);
    video.addEventListener('durationchange', handleDurationChange);
    video.addEventListener('loadedmetadata', handleLoadedMetadata);
    video.addEventListener('waiting', handleWaiting);
    video.addEventListener('canplay', handleCanPlay);
    video.addEventListener('error', handleError);

    return () => {
      video.removeEventListener('play', handlePlay);
      video.removeEventListener('pause', handlePause);
      video.removeEventListener('timeupdate', handleTimeUpdate);
      video.removeEventListener('durationchange', handleDurationChange);
      video.removeEventListener('loadedmetadata', handleLoadedMetadata);
      video.removeEventListener('waiting', handleWaiting);
      video.removeEventListener('canplay', handleCanPlay);
      video.removeEventListener('error', handleError);
    };
  }, [onError]);

  // Handle fullscreen change
  useEffect(() => {
    const handleFullscreenChange = () => {
      setIsFullscreen(!!document.fullscreenElement);
    };

    document.addEventListener('fullscreenchange', handleFullscreenChange);
    return () => {
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
    };
  }, []);

  // Auto-hide controls after 3 seconds of inactivity
  const resetHideControlsTimeout = useCallback(() => {
    setShowControls(true);

    if (hideControlsTimeoutRef.current) {
      clearTimeout(hideControlsTimeoutRef.current);
    }

    if (isPlaying) {
      hideControlsTimeoutRef.current = setTimeout(() => {
        setShowControls(false);
      }, 3000);
    }
  }, [isPlaying]);

  // Handle mouse movement to show controls
  const handleMouseMove = useCallback(() => {
    resetHideControlsTimeout();
  }, [resetHideControlsTimeout]);

  // Keyboard shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (!containerRef.current?.contains(document.activeElement)) return;

      switch (e.key) {
        case ' ':
        case 'k':
          e.preventDefault();
          togglePlay();
          break;
        case 'f':
          e.preventDefault();
          toggleFullscreen();
          break;
        case 'm':
          e.preventDefault();
          toggleMute();
          break;
        case 'ArrowLeft':
          e.preventDefault();
          if (videoRef.current) {
            videoRef.current.currentTime = Math.max(0, videoRef.current.currentTime - 5);
          }
          break;
        case 'ArrowRight':
          e.preventDefault();
          if (videoRef.current) {
            videoRef.current.currentTime = Math.min(duration, videoRef.current.currentTime + 5);
          }
          break;
        case 'ArrowUp':
          e.preventDefault();
          if (videoRef.current) {
            videoRef.current.volume = Math.min(1, videoRef.current.volume + 0.1);
          }
          break;
        case 'ArrowDown':
          e.preventDefault();
          if (videoRef.current) {
            videoRef.current.volume = Math.max(0, videoRef.current.volume - 0.1);
          }
          break;
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [togglePlay, toggleFullscreen, toggleMute, duration]);

  // Cleanup timeout on unmount
  useEffect(() => {
    return () => {
      if (hideControlsTimeoutRef.current) {
        clearTimeout(hideControlsTimeoutRef.current);
      }
    };
  }, []);

  return (
    <Box
      ref={containerRef}
      onMouseMove={handleMouseMove}
      onMouseEnter={() => {
        setShowControls(true);
      }}
      sx={{
        position: 'relative',
        display: 'inline-flex',
        flexDirection: 'column',
        maxWidth: '100%',
        width: width ?? 640,
        my: 1,
        border: 1,
        borderColor: selected ? 'primary.main' : 'divider',
        borderRadius: 2,
        overflow: 'hidden',
        backgroundColor: 'black',
        transition: 'border-color 0.2s, box-shadow 0.2s',
        '&:hover': {
          borderColor: selected ? 'primary.main' : 'action.hover',
        },
        ...(selected && {
          boxShadow: (theme) => `0 0 0 2px ${theme.palette.primary.main}25`,
        }),
      }}
    >
      {/* Video element */}
      <Box
        sx={{
          position: 'relative',
          width: '100%',
          height: height ?? 'auto',
          backgroundColor: 'black',
        }}
      >
        {/* User-uploaded video: no caption track exists to reference */}
        {/* eslint-disable-next-line jsx-a11y/media-has-caption -- user-supplied attachment, no caption track available */}
        <video
          ref={videoRef}
          src={`nc-video://${videoPath}`}
          autoPlay={autoPlay}
          loop={loop}
          style={{
            width: '100%',
            height: '100%',
            display: 'block',
          }}
          onClick={togglePlay}
        />

        {/* Loading spinner */}
        {isLoading && !hasError && (
          <Box
            sx={{
              position: 'absolute',
              top: '50%',
              left: '50%',
              transform: 'translate(-50%, -50%)',
            }}
          >
            <CircularProgress sx={{ color: 'white' }} />
          </Box>
        )}

        {/* Error state */}
        {hasError && (
          <Box
            sx={{
              position: 'absolute',
              top: '50%',
              left: '50%',
              transform: 'translate(-50%, -50%)',
              textAlign: 'center',
              color: 'white',
            }}
          >
            <ErrorOutlineIcon sx={{ fontSize: 48, mb: 1 }} />
            <Typography variant="body2">{errorMessage}</Typography>
          </Box>
        )}

        {/* Controls overlay */}
        {!hasError && (showControls || !isPlaying) && (
          <Box
            sx={{
              position: 'absolute',
              bottom: 0,
              left: 0,
              right: 0,
              background: 'linear-gradient(to top, rgba(0,0,0,0.8) 0%, rgba(0,0,0,0) 100%)',
              padding: 2,
              transition: 'opacity 0.3s',
            }}
          >
            {/* Progress bar */}
            <Slider
              value={currentTime}
              min={0}
              max={duration || 0}
              onChange={handleSeek}
              sx={{
                mb: 1,
                color: 'primary.main',
                '& .MuiSlider-thumb': {
                  width: 12,
                  height: 12,
                },
              }}
            />

            {/* Control buttons */}
            <Box
              sx={{
                display: 'flex',
                alignItems: 'center',
                gap: 1,
              }}
            >
              {/* Play/Pause */}
              <Tooltip title={isPlaying ? 'Pause (Space)' : 'Play (Space)'}>
                <IconButton
                  onClick={togglePlay}
                  size="small"
                  sx={{ color: 'white' }}
                  aria-label={isPlaying ? 'Pause' : 'Play'}
                >
                  {isPlaying ? <PauseIcon /> : <PlayArrowIcon />}
                </IconButton>
              </Tooltip>

              {/* Volume */}
              <Tooltip title={isMuted ? 'Unmute (M)' : 'Mute (M)'}>
                <IconButton
                  onClick={toggleMute}
                  size="small"
                  sx={{ color: 'white' }}
                  aria-label={isMuted ? 'Unmute' : 'Mute'}
                >
                  {isMuted || volume === 0 ? <VolumeOffIcon /> : <VolumeUpIcon />}
                </IconButton>
              </Tooltip>

              <Slider
                value={isMuted ? 0 : volume}
                min={0}
                max={1}
                step={0.01}
                onChange={handleVolumeChange}
                sx={{
                  width: 80,
                  color: 'white',
                  '& .MuiSlider-thumb': {
                    width: 12,
                    height: 12,
                  },
                }}
              />

              {/* Time display */}
              <Typography
                variant="body2"
                sx={{
                  color: 'white',
                  ml: 'auto',
                  fontVariantNumeric: 'tabular-nums',
                }}
              >
                {formatTime(currentTime)} / {formatTime(duration)}
              </Typography>

              {/* Fullscreen */}
              <Tooltip title={isFullscreen ? 'Exit fullscreen (F)' : 'Fullscreen (F)'}>
                <IconButton
                  onClick={toggleFullscreen}
                  size="small"
                  sx={{ color: 'white' }}
                  aria-label={isFullscreen ? 'Exit fullscreen' : 'Fullscreen'}
                >
                  {isFullscreen ? <FullscreenExitIcon /> : <FullscreenIcon />}
                </IconButton>
              </Tooltip>
            </Box>
          </Box>
        )}
      </Box>

      {/* Filename caption */}
      {filename && (
        <Box
          sx={{
            px: 1.5,
            py: 1,
            borderTop: 1,
            borderColor: 'divider',
            backgroundColor: 'background.paper',
          }}
        >
          <Typography
            variant="caption"
            sx={{
              display: 'block',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
          >
            {filename}
          </Typography>
        </Box>
      )}
    </Box>
  );
};
