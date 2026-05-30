/**
 * Plays a short two-tone chime using the Web Audio API when a Pomodoro phase completes.
 * No-ops gracefully if AudioContext is unavailable.
 */
export function playCompletionSound(): void {
  const AudioContextCtor = (window as unknown as { AudioContext?: typeof AudioContext })
    .AudioContext;
  if (!AudioContextCtor) return;

  const ctx = new AudioContextCtor();
  const gainNode = ctx.createGain();
  gainNode.connect(ctx.destination);

  // Ramp gain: fade in then fade out for a gentle envelope
  gainNode.gain.setValueAtTime(0, ctx.currentTime);
  gainNode.gain.linearRampToValueAtTime(0.3, ctx.currentTime + 0.05);
  gainNode.gain.linearRampToValueAtTime(0, ctx.currentTime + 0.6);

  const osc = ctx.createOscillator();
  osc.type = 'sine';
  osc.frequency.value = 880;
  osc.connect(gainNode);
  osc.start(ctx.currentTime);
  osc.stop(ctx.currentTime + 0.6);
}
