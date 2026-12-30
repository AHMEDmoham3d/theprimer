// Push to talk: hold the mic, say the question, let go.
//
// The chat screen listens continuously and decides by itself when a sentence
// ended. A question about the board is one short sentence, so holding the
// button is both simpler and less error-prone: recording starts on press and
// the audio is sent the moment the finger lifts.

export type PushToTalk = {
  start: () => Promise<void>;
  stop: () => Promise<Blob | null>;
  cancel: () => void;
  isRecording: () => boolean;
};

function pickMimeType(): string {
  if (typeof MediaRecorder === 'undefined') return '';
  const candidates = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'];
  return candidates.find(type => MediaRecorder.isTypeSupported(type)) || '';
}

export function createPushToTalk(): PushToTalk {
  let recorder: MediaRecorder | null = null;
  let stream: MediaStream | null = null;
  let chunks: Blob[] = [];
  let stopped: Promise<Blob | null> | null = null;

  const release = () => {
    stream?.getTracks().forEach(track => track.stop());
    stream = null;
  };

  return {
    isRecording: () => recorder?.state === 'recording',

    async start() {
      if (recorder && recorder.state === 'recording') return;
      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        throw new Error('المتصفح مش بيدعم الميكروفون.');
      }

      stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 },
      });

      const mimeType = pickMimeType();
      recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
      chunks = [];

      stopped = new Promise<Blob | null>(resolve => {
        recorder!.ondataavailable = event => {
          if (event.data && event.data.size > 0) chunks.push(event.data);
        };
        recorder!.onstop = () => {
          const type = recorder?.mimeType || mimeType || 'audio/webm';
          const blob = chunks.length > 0 ? new Blob(chunks, { type }) : null;
          release();
          recorder = null;
          resolve(blob);
        };
      });

      recorder.start();
    },

    async stop() {
      if (!recorder || recorder.state !== 'recording') {
        release();
        return null;
      }
      recorder.stop();
      const blob = await (stopped ?? Promise.resolve(null));
      stopped = null;
      return blob;
    },

    cancel() {
      try {
        recorder?.stop();
      } catch {
        // Nothing to stop.
      }
      release();
      recorder = null;
      stopped = null;
      chunks = [];
    },
  };
}

export async function blobToBase64(blob: Blob): Promise<string> {
  const buffer = await blob.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunk = 0x8000;
  for (let index = 0; index < bytes.length; index += chunk) {
    binary += String.fromCharCode(...bytes.subarray(index, index + chunk));
  }
  return btoa(binary);
}
