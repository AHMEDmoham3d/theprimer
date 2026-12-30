// Checks the speech detector against synthetic audio: silence, room noise, a
// short click, and speech-like tones at two different pitches. The point of the
// last pair is that the detector must not care who is talking.
import { SpeechDetector, frameLevel, VOICE_CONSTRAINTS, DEFAULT_VAD } from '../src/lib/vad.ts';

const FRAME_MS = 20;
const FRAME = 480; // 20ms at 24kHz, enough for the level maths

function tone(freq: number, amplitude: number, ms: number): Float32Array[] {
  const frames: Float32Array[] = [];
  const count = Math.round(ms / FRAME_MS);
  for (let f = 0; f < count; f += 1) {
    const frame = new Float32Array(FRAME);
    for (let i = 0; i < FRAME; i += 1) {
      const t = (f * FRAME + i) / 24000;
      frame[i] = Math.sin(2 * Math.PI * freq * t) * amplitude;
    }
    frames.push(frame);
  }
  return frames;
}

function silence(ms: number, amplitude = 0): Float32Array[] {
  const frames: Float32Array[] = [];
  const count = Math.round(ms / FRAME_MS);
  for (let f = 0; f < count; f += 1) {
    const frame = new Float32Array(FRAME);
    if (amplitude > 0) {
      for (let i = 0; i < FRAME; i += 1) frame[i] = (Math.random() * 2 - 1) * amplitude;
    }
    frames.push(frame);
  }
  return frames;
}

type Run = { events: string[]; lastUtteranceMs: number };

function run(frames: Float32Array[], config = {}): Run {
  const detector = new SpeechDetector(config);
  const events: string[] = [];
  let lastUtteranceMs = 0;
  let now = 0;
  frames.forEach(frame => {
    now += FRAME_MS;
    const event = detector.push(frameLevel(frame), now);
    if (event !== 'none') events.push(event);
    if (event === 'end') lastUtteranceMs = detector.lastUtteranceMs;
  });
  return { events, lastUtteranceMs };
}

const results: { name: string; pass: boolean; detail: string }[] = [];
const check = (name: string, pass: boolean, detail: string) => results.push({ name, pass, detail });

// 1. A silent room is not a question.
const quiet = run(silence(2000));
check('silence does not start', quiet.events.length === 0, `events=${quiet.events.join(',') || 'none'}`);

// 2. Room noise is not a question.
const noisy = run(silence(2000, 0.004));
check('room noise does not start', noisy.events.length === 0, `events=${noisy.events.join(',') || 'none'}`);

// 3. A click is not a question: 100ms is under the sustain window.
const click = run([...tone(300, 0.3, 100), ...silence(1500)]);
check('a 100ms click does not start', click.events.length === 0, `events=${click.events.join(',') || 'none'}`);

// 4. A question starts and ends, and the utterance is long enough to send.
const question = run([...silence(300), ...tone(220, 0.2, 1200), ...silence(1500)]);
check(
  'speech starts and ends',
  question.events.join(',') === 'start,end' && question.lastUtteranceMs >= DEFAULT_VAD.minUtteranceMs,
  `events=${question.events.join(',')} utterance=${question.lastUtteranceMs}ms`
);

// 5. A child's voice is higher and a man's is lower: both are speech.
const child = run([...silence(300), ...tone(320, 0.15, 900), ...silence(1500)]);
const adult = run([...silence(300), ...tone(115, 0.15, 900), ...silence(1500)]);
check('a higher voice starts', child.events[0] === 'start', `events=${child.events.join(',') || 'none'}`);
check('a lower voice starts', adult.events[0] === 'start', `events=${adult.events.join(',') || 'none'}`);

// 6. A quiet talker still counts: the threshold is a room floor, not a shout.
const soft = run([...silence(300), ...tone(200, 0.02, 900), ...silence(1500)]);
check('a soft voice starts', soft.events[0] === 'start', `events=${soft.events.join(',') || 'none'}`);

// 7. Echo cancellation is actually requested from the microphone.
const audio = VOICE_CONSTRAINTS.audio as MediaTrackConstraints;
check('echoCancellation requested', audio.echoCancellation === true, `echoCancellation=${String(audio.echoCancellation)}`);
check('noiseSuppression requested', audio.noiseSuppression === true, `noiseSuppression=${String(audio.noiseSuppression)}`);

let failed = 0;
for (const result of results) {
  if (!result.pass) failed += 1;
  console.log(`${result.pass ? 'PASS' : 'FAIL'}  ${result.name}  (${result.detail})`);
}
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed === 0 ? 0 : 1);
