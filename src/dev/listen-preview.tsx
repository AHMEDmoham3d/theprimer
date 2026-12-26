// A harness for the lesson listener: it opens the microphone, runs the same
// code the lesson page runs, and writes every decision with a timestamp so a
// fake-microphone browser can be measured instead of guessed at.
import { LessonListener } from '@/lib/lessonListener';

const log = document.getElementById('log') as HTMLDivElement;
const button = document.getElementById('start') as HTMLButtonElement;

declare global {
  interface Window {
    __events?: { at: number; what: string }[];
    __listener?: LessonListener;
  }
}

window.__events = [];

function write(what: string) {
  const at = performance.now();
  window.__events?.push({ at, what });
  log.textContent += `${at.toFixed(0)}ms  ${what}\n`;
}

button.addEventListener('click', async () => {
  write('start-clicked');
  try {
    const probe = await navigator.mediaDevices.getUserMedia({ audio: true });
    probe.getTracks().forEach(track => track.stop());
    write('probe-ok');
  } catch (error) {
    write(`probe-failed:${(error as Error).name}:${(error as Error).message}`);
  }
  const params = new URLSearchParams(window.location.search);
  const sustain = Number(params.get('sustain')) || 0;
  write(`sustain:${sustain || 'default'}`);
  const listener = new LessonListener({
    config: sustain ? { sustainMs: sustain } : undefined,
    onSpeechStart: () => write('speech-start'),
    onTranscript: text => write(`transcript:${text}`),
    onError: message => write(`error:${message}`),
    onDenied: () => write('denied'),
    transcribe: async () => {
      write('transcribe-called');
      return '';
    },
  });
  window.__listener = listener;
  const ok = await listener.start();
  write(ok ? 'listening' : 'not-listening');
});
