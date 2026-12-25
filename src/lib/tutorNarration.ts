import { aiSessionHeaders } from '@/lib/studentAuth';

// Speaks a lesson step by step. Audio for a step is streamed and scheduled as
// it arrives, so the board moves on the exact moment that step's voice starts.
// A line that was spoken before is replayed from memory instead of being asked
// for again, which keeps a repeated lesson free. When the browser has not seen a
// gesture yet it cannot play audio, so the lesson asks for one instead of going
// silent. When the browser cannot play audio at all, the lesson still unfolds:
// each step is shown and read at a natural pace instead of waiting forever.

const SAMPLE_RATE = 24000;
const CLOCK_CHECK_MS = 1500;
const SEGMENT_TIMEOUT_MS = 8000;
const CACHE_BUDGET_BYTES = 24 * 1024 * 1024;

let playbackId = 0;
let currentContext: AudioContext | null = null;
let currentAbort: AbortController | null = null;
const activeSources = new Set<AudioBufferSourceNode>();

// Spoken lines kept for this page session, keyed by their exact text. A
// treatment switch, a re-render or a repeated lesson costs no speech request.
const spokenLines = new Map<string, Uint8Array>();
let spokenBytes = 0;

function cacheGet(text: string): Uint8Array | null {
  return spokenLines.get(text) ?? null;
}

function cacheSet(text: string, bytes: Uint8Array) {
  if (bytes.length === 0 || spokenLines.has(text)) return;

  spokenLines.set(text, bytes);
  spokenBytes += bytes.length;

  while (spokenBytes > CACHE_BUDGET_BYTES && spokenLines.size > 1) {
    const oldest = spokenLines.keys().next();
    if (oldest.done) break;
    const stored = spokenLines.get(oldest.value);
    if (stored) spokenBytes -= stored.length;
    spokenLines.delete(oldest.value);
  }
}

export interface NarrationOptions {
  // One answer, one speech request: the steps are cut out of that single
  // recording by their share of the words, so a six-step answer costs one
  // request instead of six. The paid plan turns this off and speaks each step.
  singleRequest?: boolean;
  // The page has no user gesture yet, so the browser will not let it play.
  onNeedsGesture?: () => void;
  // The gesture arrived and speech is about to start.
  onGestureReady?: () => void;
}

function sleep(ms: number) {
  return new Promise<void>((resolve) => setTimeout(resolve, ms));
}

// Reading pace used when a step has no audio (voice off, no sound device, or
// the speech service did not answer).
function estimatedSeconds(text: string) {
  const words = text.trim().split(/\s+/).filter(Boolean).length;
  return Math.max(words / 2.5, 1);
}

// Resolves when the student touches, clicks or types anywhere in the page.
function waitForGesture(signal: AbortSignal): Promise<boolean> {
  if (signal.aborted) return Promise.resolve(false);

  return new Promise<boolean>((resolve) => {
    let settled = false;
    const events = ['pointerdown', 'touchstart', 'mousedown', 'keydown'];

    const finish = (value: boolean) => {
      if (settled) return;
      settled = true;
      for (const name of events) window.removeEventListener(name, onGesture, true);
      resolve(value);
    };

    const onGesture = () => finish(true);

    for (const name of events) {
      window.addEventListener(name, onGesture, true);
    }

    signal.addEventListener('abort', () => finish(false), { once: true });
  });
}

// Whether this page is allowed to play sound. The audio context's own state is
// the browser's answer: a page that has not been touched yet keeps it suspended.
async function canPlay(context: AudioContext) {
  const state = () => context.state as AudioContextState;

  if (state() === 'running') return true;

  await Promise.race([context.resume().catch(() => undefined), sleep(CLOCK_CHECK_MS)]);

  return state() === 'running';
}

async function openSpeechStream(text: string, signal: AbortSignal) {
  try {
    const response = await fetch('/api/tts', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(await aiSessionHeaders()),
      },
      body: JSON.stringify({
        text,
        studentId:
          typeof localStorage !== 'undefined'
            ? localStorage.getItem('current_student_id')
            : null,
      }),
      signal,
    });

    if (!response.ok || !response.body) {
      return null;
    }

    return response.body.getReader();
  } catch (error) {
    if ((error as Error)?.name !== 'AbortError') {
      console.warn('Tutor narration audio failed:', error);
    }

    return null;
  }
}

export async function playTutorNarration(
  texts: string[],
  onSegmentStart: (index: number) => void,
  options: NarrationOptions = {}
): Promise<void> {
  const segments = texts
    .map((text, index) => ({ index, text: (text || '').trim() }))
    .filter((segment) => segment.text.length > 0);

  if (segments.length === 0) {
    return;
  }

  stopTutorNarration();

  const thisPlaybackId = playbackId;
  const abort = new AbortController();
  currentAbort = abort;

  const context = new AudioContext({ sampleRate: SAMPLE_RATE });
  currentContext = context;

  const cancelled = () => thisPlaybackId !== playbackId;

  // Steps are revealed in order, whether or not sound comes out.
  const speakWithoutAudio = async (fromIndex: number) => {
    for (let i = fromIndex; i < segments.length; i++) {
      if (cancelled()) return;
      onSegmentStart(segments[i].index);
      await sleep(estimatedSeconds(segments[i].text) * 1000);
    }
  };

  let nextStartTime = 0;
  const due: Array<{ at: number; index: number }> = [];

  const flushDue = () => {
    const now = context.currentTime;

    while (due.length > 0 && due[0].at <= now + 0.05) {
      const next = due.shift();
      if (next) onSegmentStart(next.index);
    }
  };

  try {
    let playable = await canPlay(context);

    if (!playable && !cancelled()) {
      // No gesture in this page yet, so the browser keeps audio suspended.
      // Ask for one clear tap instead of quietly reading the lesson out loud
      // to nobody.
      options.onNeedsGesture?.();

      const gestured = await waitForGesture(abort.signal);

      if (cancelled()) return;

      if (gestured) {
        playable = await canPlay(context);
      }

      options.onGestureReady?.();

      if (cancelled()) return;
    }

    if (!playable) {
      await speakWithoutAudio(0);
      return;
    }

    // One answer, one request. The steps are revealed at the point their share
    // of the words starts inside that single recording.
    if (options.singleRequest && segments.length > 1) {
      const joined = segments.map((segment) => segment.text).join(' ');
      let whole = cacheGet(joined);

      if (!whole) {
        const reader = await Promise.race([
          openSpeechStream(joined, abort.signal),
          sleep(SEGMENT_TIMEOUT_MS).then(() => null),
        ]);

        if (cancelled()) return;

        if (reader) {
          const parts: Uint8Array[] = [];

          for (;;) {
            const { value, done } = await reader.read();
            if (done) break;
            if (cancelled()) {
              void reader.cancel().catch(() => undefined);
              return;
            }
            if (value && value.length > 0) parts.push(value);
          }

          if (parts.length > 0) {
            const total = parts.reduce((sum, part) => sum + part.length, 0);
            const bytes = new Uint8Array(total);
            let offset = 0;

            for (const part of parts) {
              bytes.set(part, offset);
              offset += part.length;
            }

            cacheSet(joined, bytes);
            whole = bytes;
          }
        }
      }

      if (!whole) {
        await speakWithoutAudio(0);
        return;
      }

      const sampleCount = Math.floor(whole.length / 2);
      const samples = new Int16Array(whole.buffer, whole.byteOffset, sampleCount);
      const totalChars = segments.reduce((sum, segment) => sum + segment.text.length, 0);
      let cursor = 0;

      for (const segment of segments) {
        if (cancelled()) return;

        const share = totalChars > 0 ? segment.text.length / totalChars : 1 / segments.length;
        const take = Math.max(1, Math.round(sampleCount * share));
        const slice = samples.subarray(cursor, Math.min(cursor + take, sampleCount));
        cursor += take;

        if (slice.length === 0) {
          due.push({ at: Math.max(nextStartTime, context.currentTime + 0.05), index: segment.index });
          nextStartTime += estimatedSeconds(segment.text);
          continue;
        }

        const buffer = context.createBuffer(1, slice.length, SAMPLE_RATE);
        const channel = buffer.getChannelData(0);

        for (let sample = 0; sample < slice.length; sample++) {
          channel[sample] = slice[sample] / 32768;
        }

        const source = context.createBufferSource();
        source.buffer = buffer;
        source.connect(context.destination);
        source.onended = () => {
          activeSources.delete(source);
        };

        const startTime = Math.max(nextStartTime, context.currentTime + 0.05);
        source.start(startTime);
        activeSources.add(source);
        nextStartTime = startTime + buffer.duration;
        due.push({ at: startTime, index: segment.index });
      }

      let lastClock = context.currentTime;
      let stalledMs = 0;

      for (;;) {
        if (cancelled()) return;

        flushDue();

        if (context.currentTime >= nextStartTime && due.length === 0) break;

        if (context.currentTime === lastClock) {
          stalledMs += 60;
        } else {
          stalledMs = 0;
          lastClock = context.currentTime;
        }

        if (stalledMs > CLOCK_CHECK_MS) {
          while (due.length > 0) {
            const next = due.shift();
            if (next) onSegmentStart(next.index);
          }
          break;
        }

        await sleep(60);
      }

      return;
    }

    for (let index = 0; index < segments.length; index++) {
      if (cancelled()) return;

      const segment = segments[index];
      let started = false;
      let pendingByte: number | null = null;
      const received: Uint8Array[] = [];

      const scheduleChunk = (chunk: Uint8Array) => {
        let bytes = chunk;

        if (pendingByte !== null) {
          const merged = new Uint8Array(bytes.length + 1);
          merged[0] = pendingByte;
          merged.set(bytes, 1);
          bytes = merged;
          pendingByte = null;
        }

        if (bytes.length % 2 !== 0) {
          pendingByte = bytes[bytes.length - 1];
          bytes = bytes.subarray(0, bytes.length - 1);
        }

        if (bytes.length === 0) return;

        const samples = new Int16Array(
          bytes.buffer,
          bytes.byteOffset,
          bytes.length / 2
        );
        const buffer = context.createBuffer(1, samples.length, SAMPLE_RATE);
        const channel = buffer.getChannelData(0);

        for (let sample = 0; sample < samples.length; sample++) {
          channel[sample] = samples[sample] / 32768;
        }

        const source = context.createBufferSource();
        source.buffer = buffer;
        source.connect(context.destination);
        source.onended = () => {
          activeSources.delete(source);
        };

        const startTime = Math.max(nextStartTime, context.currentTime + 0.05);
        source.start(startTime);
        activeSources.add(source);
        nextStartTime = startTime + buffer.duration;

        if (!started) {
          started = true;
          due.push({ at: startTime, index: segment.index });
        }
      };

      const remembered = cacheGet(segment.text);

      if (remembered) {
        scheduleChunk(remembered);
      } else {
        let reader = await Promise.race([
          openSpeechStream(segment.text, abort.signal),
          sleep(SEGMENT_TIMEOUT_MS).then(() => null),
        ]);

        if (cancelled()) return;

        if (reader) {
          // A speech stream that opens but never sends audio must not stall the
          // lesson: give the first chunk a deadline, then read at a natural pace.
          const firstChunk = await Promise.race([
            reader.read(),
            sleep(3000).then(() => null),
          ]);

          if (!firstChunk || firstChunk.done) {
            void reader.cancel().catch(() => undefined);
            reader = null;
          } else if (firstChunk.value && firstChunk.value.length > 0) {
            received.push(firstChunk.value);
            scheduleChunk(firstChunk.value);
          }
        }

        if (reader) {
          for (;;) {
            const { value, done } = await reader.read();
            if (done) break;
            if (cancelled()) {
              void reader.cancel().catch(() => undefined);
              return;
            }
            if (!value || value.length === 0) continue;

            received.push(value);
            scheduleChunk(value);
          }
        }

        if (received.length > 0) {
          const total = received.reduce((sum, part) => sum + part.length, 0);
          const whole = new Uint8Array(total);
          let offset = 0;

          for (const part of received) {
            whole.set(part, offset);
            offset += part.length;
          }

          cacheSet(segment.text, whole);
        }
      }

      if (!started) {
        // No sound for this step: keep the board and the lesson moving.
        const startTime = Math.max(nextStartTime, context.currentTime + 0.05);
        due.push({ at: startTime, index: segment.index });
        nextStartTime = startTime + estimatedSeconds(segment.text);
      }

      flushDue();
    }

    // Reveal each step when its voice actually starts, and stop when the last
    // step has been spoken. A frozen audio clock means sound stopped arriving,
    // so the remaining steps are revealed in order instead of waiting.
    let lastClock = context.currentTime;
    let stalledMs = 0;

    for (;;) {
      if (cancelled()) return;

      flushDue();

      if (context.currentTime >= nextStartTime && due.length === 0) {
        break;
      }

      if (context.currentTime === lastClock) {
        stalledMs += 60;
      } else {
        stalledMs = 0;
        lastClock = context.currentTime;
      }

      if (stalledMs > CLOCK_CHECK_MS) {
        while (due.length > 0) {
          const next = due.shift();
          if (next) onSegmentStart(next.index);
        }
        break;
      }

      await sleep(60);
    }
  } finally {
    if (currentAbort === abort) {
      currentAbort = null;
    }

    if (currentContext === context) {
      currentContext = null;
    }

    activeSources.clear();
    await context.close().catch(() => {});
  }
}

export function stopTutorNarration(): void {
  playbackId++;

  if (currentAbort) {
    currentAbort.abort();
    currentAbort = null;
  }

  for (const source of activeSources) {
    try {
      source.stop();
    } catch {
      // The source may have already stopped.
    }

    try {
      source.disconnect();
    } catch {
      // The source may already be disconnected.
    }
  }

  activeSources.clear();

  if (currentContext) {
    const context = currentContext;
    currentContext = null;
    void context.close().catch(() => {});
  }
}
