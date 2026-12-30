// The lesson player: one explanation, played once, that a student can stop in
// the middle of.
//
// The old player was a for-loop that could only be stopped by throwing the
// whole thing away: stopping reset the board and the next play started the part
// again from its first sentence. This player keeps its place. A pause freezes
// the clock mid-sentence, the board keeps exactly the strokes that were already
// drawn, and play continues from the word the student stopped on.
//
// It knows nothing about React: the page hands it the lesson and a few
// callbacks, and asks it to play, pause, resume or start over.

export type PlayerSegment = { say: string; shapes: { delayMs?: number }[] };

export type PlayerState = 'idle' | 'playing' | 'paused' | 'done';

export type PlayerPosition = { segment: number; elapsedMs: number };

export type PlayerCallbacks = {
  onState: (state: PlayerState) => void;
  onSegment: (index: number) => void;
  onCaption: (text: string) => void;
  // The board index of a stroke that should now be visible.
  onReveal: (index: number) => void;
};

function decodeAudio(base64: string, sampleRate: number, context: AudioContext) {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  const samples = new Float32Array(Math.floor(bytes.length / 2));
  const view = new DataView(bytes.buffer);
  for (let index = 0; index < samples.length; index += 1) {
    samples[index] = view.getInt16(index * 2, true) / 32768;
  }
  const buffer = context.createBuffer(1, samples.length, sampleRate);
  buffer.copyToChannel(samples, 0);
  return buffer;
}

// A line that was never voiced still has to take time on the board, or the
// lesson would race past it. The estimate matches the one the pages used.
export function spokenSeconds(text: string) {
  const words = text.trim().split(/\s+/).filter(Boolean).length;
  return Math.max(words / 2.4, 1.2);
}

export class LessonPlayer {
  private readonly segments: PlayerSegment[];
  private readonly audio: (string | null)[];
  private readonly sampleRate: number;
  private readonly callbacks: PlayerCallbacks;
  private readonly offsets: number[];

  private context: AudioContext | null = null;
  private buffers: (AudioBuffer | null | undefined)[] = [];
  private source: AudioBufferSourceNode | null = null;
  private timers: number[] = [];
  private generation = 0;
  private state: PlayerState = 'idle';
  private segmentIndex = 0;
  private elapsedMs = 0;
  private startedAt = 0;

  constructor(
    segments: PlayerSegment[],
    audio: (string | null)[] | undefined,
    sampleRate: number,
    callbacks: PlayerCallbacks
  ) {
    this.segments = segments;
    this.audio = audio ?? [];
    this.sampleRate = sampleRate;
    this.callbacks = callbacks;
    this.offsets = [];
    let running = 0;
    this.segments.forEach(segment => {
      this.offsets.push(running);
      running += segment.shapes.length;
    });
  }

  get position(): PlayerPosition {
    return { segment: this.segmentIndex, elapsedMs: this.elapsedMs };
  }

  get currentState(): PlayerState {
    return this.state;
  }

  get totalStrokes(): number {
    return this.offsets.length === 0
      ? 0
      : this.offsets[this.offsets.length - 1] + this.segments[this.segments.length - 1].shapes.length;
  }

  private setState(state: PlayerState) {
    if (this.state === state) return;
    this.state = state;
    this.callbacks.onState(state);
  }

  private ensureContext(): AudioContext {
    if (!this.context) {
      this.context = new AudioContext({ sampleRate: this.sampleRate });
    }
    return this.context;
  }

  private bufferFor(index: number): AudioBuffer | null {
    const cached = this.buffers[index];
    if (cached !== undefined) return cached;
    const encoded = this.audio[index];
    let buffer: AudioBuffer | null = null;
    if (encoded) {
      try {
        buffer = decodeAudio(encoded, this.sampleRate, this.ensureContext());
      } catch {
        buffer = null;
      }
    }
    this.buffers[index] = buffer;
    return buffer;
  }

  private durationOf(index: number): number {
    const buffer = this.bufferFor(index);
    if (buffer) return buffer.duration * 1000;
    return spokenSeconds(this.segments[index]?.say ?? '') * 1000;
  }

  private clearTimers() {
    this.timers.forEach(timer => window.clearTimeout(timer));
    this.timers = [];
  }

  private stopSource() {
    if (!this.source) return;
    const source = this.source;
    this.source = null;
    source.onended = null;
    try {
      source.stop();
    } catch {
      // Already stopped: nothing to do.
    }
  }

  // Where a stroke lands inside its own segment.
  private strokeTime(index: number, step: number, durationMs: number): number {
    const stroke = this.segments[index].shapes[step];
    if (typeof stroke.delayMs === 'number') {
      return Math.min(stroke.delayMs, Math.max(durationMs - 220, 0));
    }
    const count = Math.max(this.segments[index].shapes.length, 1);
    return (durationMs * step) / count;
  }

  private revealFrom(index: number, fromMs: number, durationMs: number) {
    const base = this.offsets[index] ?? 0;
    const count = this.segments[index].shapes.length;

    for (let step = 0; step < count; step += 1) {
      const at = this.strokeTime(index, step, durationMs);
      const globalIndex = base + step;

      if (at <= fromMs) {
        this.callbacks.onReveal(globalIndex);
        continue;
      }

      const timer = window.setTimeout(
        () => this.callbacks.onReveal(globalIndex),
        Math.max(at - fromMs, 0)
      );
      this.timers.push(timer);
    }
  }

  private playSegment(index: number, generation: number): Promise<void> {
    return new Promise<void>(resolve => {
      const segment = this.segments[index];
      const durationMs = this.durationOf(index);
      const from = Math.min(this.elapsedMs, Math.max(durationMs - 60, 0));

      this.callbacks.onSegment(index);
      this.callbacks.onCaption(segment.say);
      this.revealFrom(index, from, durationMs);

      this.startedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
      this.elapsedMs = from;

      let settled = false;
      const finish = () => {
        if (settled) return;
        settled = true;
        this.clearTimers();
        resolve();
      };

      const buffer = this.bufferFor(index);

      if (!buffer) {
        const timer = window.setTimeout(finish, Math.max(durationMs - from, 0));
        this.timers.push(timer);
        // A pause during a silent line has no audio event to wait for, so the
        // timer is the whole wait and is cleared by pause().
        this.pendingFinish = finish;
        return;
      }

      const context = this.ensureContext();
      const source = context.createBufferSource();
      source.buffer = buffer;
      source.connect(context.destination);
      source.onended = () => {
        if (generation !== this.generation) {
          finish();
          return;
        }
        this.elapsedMs = durationMs;
        finish();
      };
      this.source = source;
      this.pendingFinish = finish;
      try {
        source.start(0, from / 1000);
      } catch {
        finish();
      }
    });
  }

  private pendingFinish: (() => void) | null = null;
  private clipSource: AudioBufferSourceNode | null = null;

  async play(): Promise<void> {
    if (this.state === 'playing') return;
    if (this.segments.length === 0) {
      this.setState('done');
      return;
    }

    this.generation += 1;
    const generation = this.generation;
    this.setState('playing');

    const context = this.ensureContext();
    if (context.state === 'suspended') {
      try {
        await context.resume();
      } catch {
        // A browser that refuses audio still gets the board and the caption.
      }
    }

    while (this.segmentIndex < this.segments.length && generation === this.generation) {
      await this.playSegment(this.segmentIndex, generation);

      if (generation !== this.generation) return;

      this.segmentIndex += 1;
      this.elapsedMs = 0;
    }

    if (generation !== this.generation) return;

    this.segmentIndex = Math.max(this.segments.length - 1, 0);
    this.elapsedMs = this.durationOf(this.segmentIndex);
    this.setState('done');
  }

  pause(): PlayerPosition {
    if (this.state !== 'playing') return this.position;

    // The clock is read before the audio stops, so the pause point is the word
    // the student actually heard, not the one after it.
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    this.elapsedMs = this.elapsedMs + Math.max(now - this.startedAt, 0);
    this.generation += 1;
    this.clearTimers();
    this.stopSource();
    this.pendingFinish?.();
    this.pendingFinish = null;
    this.setState('paused');
    return this.position;
  }

  stop(): void {
    this.generation += 1;
    this.clearTimers();
    this.stopSource();
    this.pendingFinish?.();
    this.pendingFinish = null;
    this.segmentIndex = 0;
    this.elapsedMs = 0;
    this.setState('idle');
  }

  // Jump to the start of a segment: used when a part is prepared again.
  reset(): void {
    this.generation += 1;
    this.clearTimers();
    this.stopSource();
    this.pendingFinish?.();
    this.pendingFinish = null;
    this.segmentIndex = 0;
    this.elapsedMs = 0;
    this.buffers = [];
    this.setState('idle');
  }

  // The answer to a question is played by the same player, so it uses the
  // same audio session and stops when the lesson stops.
  async playClip(base64: string): Promise<number> {
    const context = this.ensureContext();
    if (context.state === 'suspended') {
      try {
        await context.resume();
      } catch {
        return 0;
      }
    }

    let buffer: AudioBuffer;
    try {
      buffer = decodeAudio(base64, this.sampleRate, context);
    } catch {
      return 0;
    }

    this.stopClip();
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.connect(context.destination);
    this.clipSource = source;
    source.start();
    return buffer.duration * 1000;
  }

  stopClip(): void {
    if (!this.clipSource) return;
    const source = this.clipSource;
    this.clipSource = null;
    try {
      source.stop();
    } catch {
      // Already finished.
    }
  }

  destroy(): void {
    this.generation += 1;
    this.clearTimers();
    this.stopSource();
    this.pendingFinish = null;
    this.stopClip();
    this.context?.close().catch(() => undefined);
    this.context = null;
  }
}
