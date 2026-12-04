/**
 * Singleton Web Audio Feedback Helper for Continuous OMR Scanning
 *
 * Reuses a single browser AudioContext instance across unlimited sheet scans
 * so Safari/Chrome never hit the hardware AudioContext cap (~6 active contexts).
 */

export type OmrFeedbackTone = 'success' | 'warn' | 'error';

let sharedAudioCtx: AudioContext | null = null;

function getSharedAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (sharedAudioCtx && sharedAudioCtx.state !== 'closed') {
    return sharedAudioCtx;
  }
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;
  sharedAudioCtx = new AudioCtx();
  return sharedAudioCtx;
}

export function playOmrFeedbackBeep(kind: OmrFeedbackTone): void {
  try {
    const ctx = getSharedAudioContext();
    if (!ctx) return;

    if (ctx.state === 'suspended' && typeof ctx.resume === 'function') {
      void ctx.resume().catch(() => {});
    }

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.type = 'sine';
    osc.frequency.value = kind === 'success' ? 880 : kind === 'warn' ? 560 : 320;
    const now = ctx.currentTime;
    gain.gain.setValueAtTime(0.14, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + (kind === 'success' ? 0.14 : 0.22));
    osc.start();
    osc.stop(now + (kind === 'success' ? 0.15 : 0.23));
  } catch {
    // Ignore autoplay policy or missing audio device safely
  }
}

export function resetOmrAudioContextForTests(): void {
  sharedAudioCtx = null;
}
