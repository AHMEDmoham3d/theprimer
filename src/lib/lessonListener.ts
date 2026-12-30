// The lesson listens while it teaches.
//
// A student sitting in front of a real teacher does not press a button to ask
// a question: they just talk, and the teacher stops. This is that: a stream
// from the microphone that is always open while the lesson plays, a detector
// that notices somebody speaking, and a recording that goes to the same answer
// path the typed question uses.
//
// Two things make it usable with the lesson's own voice in the room:
//   1. getUserMedia is asked for echo cancellation, noise suppression and
//      automatic gain, so the speaker's own voice is subtracted from the input.
//   2. The moment speech is confirmed the page pauses the lesson, which stops
//      the narration entirely. From then on there is nothing to hear but the
//      student.
//
// If the microphone is refused, nothing here breaks the lesson: the caller
// keeps the typed question and the button.

import { SpeechDetector, frameLevel, VOICE_CONSTRAINTS, type VadConfig } from '@/lib/vad';

export { VOICE_CONSTRAINTS };

export type LessonListenerOptions = {
  // Somebody started talking: pause the lesson right now.
  onSpeechStart: () => void;
  onTranscript: (text: string) => void;
  onError: (message: string) => void;
  // The browser refused the microphone. The lesson must stay usable.
  onDenied: () => void;
  // Where the recording goes. The page owns the endpoint.
  transcribe: (audio: { base64: string; mimeType: string }) => Promise<string>;
  config?: Partial<VadConfig>;
};

function encodeWav(chunks: Float32Array[], sampleRate: number, targetRate = 16000): Blob {
  const total = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
  const merged = new Float32Array(total);
  let offset = 0;
  chunks.forEach(chunk => {
    merged.set(chunk, offset);
    offset += chunk.length;
  });

  const ratio = Math.max(1, Math.floor(sampleRate / targetRate));
  const length = Math.floor(merged.length / ratio);
  const samples = new Int16Array(length);
  for (let index = 0; index < length; index += 1) {
    const value = Math.max(-1, Math.min(1, merged[index * ratio]));
    samples[index] = value < 0 ? value * 0x8000 : value * 0x7fff;
  }

  const buffer = new ArrayBuffer(44 + samples.length * 2);
  const view = new DataView(buffer);
  const write = (at: number, text: string) => {
    for (let index = 0; index < text.length; index += 1) view.setUint8(at + index, text.charCodeAt(index));
  };

  const rate = Math.floor(sampleRate / ratio);
  write(0, 'RIFF');
  view.setUint32(4, 36 + samples.length * 2, true);
  write(8, 'WAVE');
  write(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  write(36, 'data');
  view.setUint32(40, samples.length * 2, true);
  for (let index = 0; index < samples.length; index += 1) {
    view.setInt16(44 + index * 2, samples[index], true);
  }

  return new Blob([buffer], { type: 'audio/wav' });
}

function toBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = reader.result;
      if (typeof result !== 'string') {
        reject(new Error('التسجيل اتقرأ غلط.'));
        return;
      }
      const base64 = result.split(',')[1];
      if (!base64) {
        reject(new Error('التسجيل فاضي.'));
        return;
      }
      resolve(base64);
    };
    reader.onerror = () => reject(new Error('التسجيل اتقرأ غلط.'));
    reader.readAsDataURL(blob);
  });
}

export class LessonListener {
  private readonly options: LessonListenerOptions;
  private readonly detector: SpeechDetector;
  private stream: MediaStream | null = null;
  private context: AudioContext | null = null;
  private source: MediaStreamAudioSourceNode | null = null;
  private processor: ScriptProcessorNode | null = null;
  private sink: GainNode | null = null;
  private active = false;
  private paused = false;
  private preroll: Float32Array[] = [];
  private prerollSamples = 0;
  private capture: Float32Array[] = [];

  constructor(options: LessonListenerOptions) {
    this.options = options;
    this.detector = new SpeechDetector(options.config ?? {});
  }

  get isListening(): boolean {
    return this.active && !this.paused;
  }

  async start(): Promise<boolean> {
    if (this.active) return true;
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      this.options.onDenied();
      return false;
    }

    try {
      this.stream = await navigator.mediaDevices.getUserMedia(VOICE_CONSTRAINTS);
    } catch {
      // Refused, or no device at all. The lesson stays usable either way.
      this.options.onDenied();
      return false;
    }

    this.context = new AudioContext();
    this.source = this.context.createMediaStreamSource(this.stream);
    this.processor = this.context.createScriptProcessor(1024, 1, 1);
    this.sink = this.context.createGain();
    this.sink.gain.value = 0;

    const prerollFrames = Math.max(
      1,
      Math.round((this.detector.settings.prerollMs / 1000) * this.context.sampleRate / 1024)
    );

    this.processor.onaudioprocess = event => {
      if (!this.active || this.paused) return;

      const frame = new Float32Array(event.inputBuffer.getChannelData(0));
      const level = frameLevel(frame);
      const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
      const verdict = this.detector.push(level, now);

      if (verdict === 'start') {
        // Keep what was said before the detector was sure, so the first word
        // is not cut off.
        this.capture = this.preroll.slice(-prerollFrames);
        this.preroll = [];
        this.prerollSamples = 0;
        this.options.onSpeechStart();
      }

      if (this.detector.isSpeaking) {
        this.capture.push(frame);
        return;
      }

      if (verdict === 'end') {
        const frames = this.capture;
        const longEnough = this.detector.lastUtteranceMs >= this.detector.settings.minUtteranceMs;
        this.capture = [];
        if (longEnough && frames.length > 0) {
          void this.send(frames);
        }
        return;
      }

      // Not speaking: keep a rolling window of the last moments.
      this.preroll.push(frame);
      this.prerollSamples += frame.length;
      if (this.preroll.length > prerollFrames) {
        const dropped = this.preroll.shift();
        if (dropped) this.prerollSamples -= dropped.length;
      }
    };

    this.source.connect(this.processor);
    this.processor.connect(this.sink);
    this.sink.connect(this.context.destination);

    this.active = true;
    this.paused = false;
    return true;
  }

  // Stop feeding the detector without closing the microphone: used while the
  // tutor's own answer is being spoken, so it never hears itself.
  suspend(): void {
    this.paused = true;
    this.detector.reset();
    this.capture = [];
  }

  resume(): void {
    if (!this.active) return;
    this.paused = false;
    this.detector.reset();
    this.preroll = [];
    this.prerollSamples = 0;
  }

  stop(): void {
    this.active = false;
    this.paused = false;
    if (this.processor) {
      this.processor.onaudioprocess = null;
      this.processor.disconnect();
      this.processor = null;
    }
    this.source?.disconnect();
    this.source = null;
    this.sink?.disconnect();
    this.sink = null;
    this.stream?.getTracks().forEach(track => track.stop());
    this.stream = null;
    void this.context?.close().catch(() => undefined);
    this.context = null;
  }

  private async send(frames: Float32Array[]): Promise<void> {
    const sampleRate = this.context?.sampleRate ?? 48000;
    try {
      const blob = encodeWav(frames, sampleRate);
      if (blob.size < 800) return;
      const base64 = await toBase64(blob);
      const text = await this.options.transcribe({ base64, mimeType: 'audio/wav' });
      const clean = text.trim();
      if (clean) this.options.onTranscript(clean);
    } catch (error) {
      this.options.onError((error as Error).message || 'مسعتش السؤال.');
    }
  }
}
