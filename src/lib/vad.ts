// Speech detection for the lesson: is somebody talking right now?
//
// The rule is loudness over time, never pitch. A child, a girl, a boy with a
// cracking voice and a grown man all cross the same level threshold; a voice
// tuned to one of them is a voice that ignores the others. Sustained level is
// what counts as speech, so a door slam or a keyboard click never stops the
// lesson.
//
// This module is deliberately free of browser APIs: it is fed a level and a
// clock, so the same code that runs in the browser can be run against recorded
// audio in a test.

// What the microphone is asked for. Echo cancellation is the first line of
// defence against the lesson hearing itself; the page's pause-on-speech is the
// second.
export const VOICE_CONSTRAINTS: MediaStreamConstraints = {
  audio: {
    echoCancellation: true,
    noiseSuppression: true,
    autoGainControl: true,
    channelCount: 1,
  },
};

export type VadConfig = {
  // RMS of a frame, 0..1. Room noise sits under it; speech is far above it.
  levelThreshold: number;
  // How long speech must last before it counts as somebody talking.
  sustainMs: number;
  // How long a silence ends the utterance.
  silenceMs: number;
  // Longest single utterance before it is cut and sent anyway.
  maxUtteranceMs: number;
  // Shorter than this is a cough, not a question.
  minUtteranceMs: number;
  // Audio kept from before speech started, so the first syllable is not lost.
  prerollMs: number;
};

export const DEFAULT_VAD: VadConfig = {
  levelThreshold: 0.012,
  // A quick word — «لأ», «استنى» said fast — is about 400-550ms of speech.
  // 320ms of sustain missed it in a real recording; 200ms catches it and a
  // 100ms click still does not count.
  sustainMs: 200,
  silenceMs: 1100,
  maxUtteranceMs: 15000,
  minUtteranceMs: 300,
  prerollMs: 800,
};

export type VadEvent = 'none' | 'start' | 'end';

export function frameLevel(frame: Float32Array): number {
  if (frame.length === 0) return 0;
  let sum = 0;
  for (let index = 0; index < frame.length; index += 1) {
    sum += frame[index] * frame[index];
  }
  return Math.sqrt(sum / frame.length);
}

export class SpeechDetector {
  private readonly config: VadConfig;
  private speaking = false;
  private candidateSince = 0;
  private speechStartedAt = 0;
  private lastVoiceAt = 0;
  private utteranceMs = 0;

  constructor(config: Partial<VadConfig> = {}) {
    this.config = { ...DEFAULT_VAD, ...config };
  }

  get isSpeaking(): boolean {
    return this.speaking;
  }

  // Length of the utterance that just ended, for the caller to decide whether
  // it was long enough to send.
  get lastUtteranceMs(): number {
    return this.utteranceMs;
  }

  get settings(): VadConfig {
    return this.config;
  }

  reset(): void {
    this.speaking = false;
    this.candidateSince = 0;
    this.speechStartedAt = 0;
    this.lastVoiceAt = 0;
    this.utteranceMs = 0;
  }

  // now is a millisecond clock the caller owns (performance.now() in the
  // browser, a synthetic clock in a test).
  push(level: number, now: number): VadEvent {
    const loud = level >= this.config.levelThreshold;

    if (!this.speaking) {
      if (!loud) {
        this.candidateSince = 0;
        return 'none';
      }

      if (this.candidateSince === 0) this.candidateSince = now;

      if (now - this.candidateSince >= this.config.sustainMs) {
        this.speaking = true;
        this.speechStartedAt = this.candidateSince;
        this.lastVoiceAt = now;
        return 'start';
      }

      return 'none';
    }

    if (loud) {
      this.lastVoiceAt = now;
      if (now - this.speechStartedAt >= this.config.maxUtteranceMs) {
        this.speaking = false;
        this.utteranceMs = now - this.speechStartedAt;
        return 'end';
      }
      return 'none';
    }

    if (now - this.lastVoiceAt >= this.config.silenceMs) {
      this.speaking = false;
      this.utteranceMs = this.lastVoiceAt - this.speechStartedAt;
      return 'end';
    }

    return 'none';
  }
}
