/**
 * Tests for playCompletionSound utility
 */

import { playCompletionSound } from '../pomodoroSound';

// Web Audio API mock
const mockStop = jest.fn();
const mockStart = jest.fn();
const mockConnect = jest.fn();
const mockDisconnect = jest.fn();
const mockSetValueAtTime = jest.fn();
const mockLinearRampToValueAtTime = jest.fn();

const mockGainNode = {
  gain: {
    setValueAtTime: mockSetValueAtTime,
    linearRampToValueAtTime: mockLinearRampToValueAtTime,
  },
  connect: mockConnect,
};

const mockOscillator = {
  type: 'sine' as OscillatorType,
  frequency: { value: 0 },
  connect: mockConnect,
  start: mockStart,
  stop: mockStop,
  disconnect: mockDisconnect,
};

const mockAudioContext = {
  createOscillator: jest.fn(() => mockOscillator),
  createGain: jest.fn(() => mockGainNode),
  destination: {},
  currentTime: 0,
  close: jest.fn().mockResolvedValue(undefined),
};

beforeEach(() => {
  jest.clearAllMocks();
  jest.useFakeTimers();
  (window as any).AudioContext = jest.fn(() => mockAudioContext);
});

afterEach(() => {
  jest.useRealTimers();
  delete (window as any).AudioContext;
});

describe('playCompletionSound', () => {
  it('creates an AudioContext', () => {
    playCompletionSound();
    expect((window as any).AudioContext).toHaveBeenCalled();
  });

  it('creates an oscillator', () => {
    playCompletionSound();
    expect(mockAudioContext.createOscillator).toHaveBeenCalled();
  });

  it('creates a gain node', () => {
    playCompletionSound();
    expect(mockAudioContext.createGain).toHaveBeenCalled();
  });

  it('starts the oscillator', () => {
    playCompletionSound();
    expect(mockStart).toHaveBeenCalled();
  });

  it('schedules oscillator stop', () => {
    playCompletionSound();
    expect(mockStop).toHaveBeenCalled();
  });

  it('connects oscillator to gain node and gain to destination', () => {
    playCompletionSound();
    expect(mockConnect).toHaveBeenCalled();
  });

  it('does nothing when AudioContext is unavailable', () => {
    delete (window as any).AudioContext;
    expect(() => playCompletionSound()).not.toThrow();
  });
});
