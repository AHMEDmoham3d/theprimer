import { aiSessionHeaders } from '@/lib/studentAuth';

// Speaks a lesson step by step. Audio for a step is streamed and scheduled as
// it arrives, so the board moves on the exact moment that step's voice starts.
// When the browser cannot play audio at all, the lesson still unfolds: each
// step is shown and read at a natural pace instead of waiting forever.

const SAMPLE_RATE = 24000;
const CLOCK_CHECK_MS = 1500;
const SEGMENT_TIMEOUT_MS = 8000;

let playbackId = 0;
let currentContext: AudioContext | null = null;
let currentAbort: AbortController | null = null;
const activeSources = new Set<AudioBufferSourceNode>();

function sleep(ms: number) {
  return new Promise<void>((resolve) => setTimeout(resolve, ms));
}

// Reading pace used when a step has no audio (voice off, no sound device, or
// the speech service did not answer).
function estimatedSeconds(text: string) {
  const words = text.trim().split(/\s+/).filter(Boolean).length;
  return Math.max(words / 2.5, 1);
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
  onSegmentStart: (index: number) => void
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
    await Promise.race([context.resume().catch(() => undefined), sleep(CLOCK_CHECK_MS)]);

    // A suspended context means this browser cannot play the lesson aloud.
    if (context.state !== 'running') {
      await speakWithoutAudio(0);
      return;
    }

    const clockAtStart = context.currentTime;
    await sleep(CLOCK_CHECK_MS);

    if (context.currentTime - clockAtStart < 0.2) {
      await speakWithoutAudio(0);
      return;
    }

    for (let index = 0; index < segments.length; index++) {
      if (cancelled()) return;

      const segment = segments[index];
      let reader = await Promise.race([
        openSpeechStream(segment.text, abort.signal),
        sleep(SEGMENT_TIMEOUT_MS).then(() => null),
      ]);

      if (cancelled()) return;

      let started = false;
      let pendingByte: number | null = null;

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

          let bytes = value;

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

          if (bytes.length === 0) continue;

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
