import { createHash } from 'crypto';

import {
  authorizeStudent,
  reserveStudentQuota,
  serverDb,
  ttsClaimInflight,
  ttsReleaseInflight,
  ttsReserve,
} from './_guard.js';

import type { VercelRequest, VercelResponse } from '@vercel/node';

// A long answer streams while it is spoken: the default ceiling cut the voice
// off part-way through the paragraph.
export const config = { maxDuration: 60 };

const MODEL = 'gemini-3.8-flash-tts';
const VOICE = 'Leda';
const MAX_CACHE_BYTES = 8 * 1024 * 1024;

// One short delivery instruction: the same warm Egyptian teacher every lesson,
// unhurried, plain words, a beat before the point that matters.
const DELIVERY_STYLE =
  'A warm, clear Egyptian teacher explaining to a student: unhurried, plain words, a small pause before each point that matters, never a newsreader.';

// The same lesson line always produces the same audio, so the audio is stored
// once and replayed for every student and every replay. The cache is optional:
// when it is missing or unreachable the endpoint behaves exactly as before.
function cacheKey(text: string) {
  return createHash('sha256')
    .update(`${MODEL}|${VOICE}|${text.trim()}`)
    .digest('hex');
}

async function readCachedAudio(key: string): Promise<Buffer | null> {
  const db = serverDb();
  const { data, error } = await db
    .from('tts_audio_cache')
    .select('audio_base64')
    .eq('id', key)
    .maybeSingle();

  if (error || !data || typeof data.audio_base64 !== 'string' || !data.audio_base64) {
    return null;
  }

  return Buffer.from(data.audio_base64, 'base64');
}

async function writeCachedAudio(key: string, text: string, audio: Buffer) {
  const db = serverDb();
  const { error } = await db.from('tts_audio_cache').upsert(
    {
      id: key,
      model: MODEL,
      voice: VOICE,
      text_preview: text.trim().slice(0, 160),
      byte_size: audio.length,
      audio_base64: audio.toString('base64'),
    },
    { onConflict: 'id' }
  );

  if (error) throw new Error(error.message);
}

export default async function handler(
  req: VercelRequest,
  res: VercelResponse
) {
  if (req.method !== 'POST') {
    return res.status(405).json({
      error: 'Method not allowed',
    });
  }

  // Who is asking is checked first; what it costs is checked after the cache,
  // so a line that was already spoken costs the student nothing.
  let studentId = '';
  try {
    const access = await authorizeStudent(req, 'tts', { reserve: false });
    if (access.status !== 200) return res.status(access.status).json({ error: access.error });
    studentId = access.studentId;
  } catch {
    return res.status(503).json({ error: 'الخدمة غير متاحة مؤقتًا.' });
  }

  const apiKey = process.env.GEMINI_API_KEY;

  if (!apiKey) {
    return res.status(500).json({
      error: 'Gemini API is not configured',
    });
  }

  const { text } = req.body || {};

  if (typeof text !== 'string' || !text.trim()) {
    return res.status(400).json({
      error: 'Text is required',
    });
  }

  if (text.length > 8000) {
    return res.status(400).json({
      error: 'Text is too long',
    });
  }

  const key = cacheKey(text);

  // A cache hit is streamed back exactly like fresh speech, so the player cannot
  // tell the difference and the board stays in step with the voice.
  const serveCached = (cached: Buffer) => {
    res.status(200);
    res.setHeader('Content-Type', 'application/octet-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-TTS-Cache', 'hit');
    return res.end(cached);
  };

  try {
    const cached = await readCachedAudio(key);

    if (cached && cached.length > 0) return serveCached(cached);
  } catch (error) {
    console.warn('TTS cache read skipped:', error);
  }

  // This line is not spoken yet. One caller may speak it; the rest wait for that
  // audio instead of paying for the same sentence twice.
  let holdsClaim = false;
  try {
    holdsClaim = await ttsClaimInflight(key);
  } catch (error) {
    console.warn('TTS claim skipped:', error);
  }

  if (!holdsClaim) {
    for (let waited = 0; waited < 20_000; waited += 1_000) {
      await new Promise((resolve) => setTimeout(resolve, 1_000));
      const landed = await readCachedAudio(key).catch(() => null);
      if (landed && landed.length > 0) return serveCached(landed);
    }
    // The other caller never produced audio: rather than go silent, speak it.
  }

  // What it costs, asked only when the line really has to be spoken.
  try {
    if (!(await reserveStudentQuota(studentId, 'tts'))) {
      await ttsReleaseInflight(key);
      return res.status(429).json({ error: 'وصلت لحد الاستخدام اليومي. كمّل بكرة.' });
    }
  } catch {
    await ttsReleaseInflight(key);
    return res.status(503).json({ error: 'الخدمة غير متاحة مؤقتًا.' });
  }

  try {
    if (!(await ttsReserve())) {
      await ttsReleaseInflight(key);
      return res.status(503).json({ error: 'الصوت مش متاح دلوقتي. الدرس هيمشي مكتوب.' });
    }
  } catch {
    await ttsReleaseInflight(key);
    return res.status(503).json({ error: 'الصوت مش متاح دلوقتي. الدرس هيمشي مكتوب.' });
  }

  try {
    const response = await fetch(
      'https://generativelanguage.googleapis.com/v1beta/interactions',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey.trim(),
        },
        body: JSON.stringify({
          model: MODEL,
          input: [
            {
              type: 'user_input',
              content: [
                {
                  type: 'text',
                  text: text.trim(),
                  annotations: [
                    {
                      type: 'speech_metadata',
                      style: DELIVERY_STYLE,
                    },
                  ],
                },
              ],
            },
          ],
          response_format: {
            type: 'audio',
            mime_type: 'audio/l16',
            sample_rate: 24000,
          },
          generation_config: {
            speech_config: [
              {
                voice: VOICE,
              },
            ],
          },
          stream: true,
        }),
      }
    );

    if (!response.ok) {
      const errorData = await response.json().catch(() => null);

      console.error(
        'Gemini TTS error:',
        response.status,
        errorData
      );

      return res.status(
        response.status === 429 ? 429 : 502
      ).json({
        error:
          response.status === 429
            ? 'Audio quota exceeded'
            : 'Could not generate audio',
      });
    }

    if (!response.body) {
      return res.status(502).json({
        error: 'Gemini audio stream is unavailable',
      });
    }

    res.status(200);
    res.setHeader('Content-Type', 'application/octet-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-TTS-Cache', 'miss');

    const reader = response.body.getReader();
    const decoder = new TextDecoder();

    let pending = '';
    let audioReceived = false;
    let cacheable = true;
    const collected: Buffer[] = [];
    let collectedBytes = 0;

    function processEvent(block: string) {
      const dataLines = block
        .split(/\r?\n/)
        .filter((line) => line.startsWith('data:'))
        .map((line) => line.slice(5).trim());

      if (dataLines.length === 0) return;

      const dataText = dataLines.join('\n');

      if (!dataText || dataText === '[DONE]') return;

      try {
        const event = JSON.parse(dataText);
        const delta = event?.delta;

        if (
          delta?.type === 'audio' &&
          typeof delta.data === 'string'
        ) {
          const audioBytes = Buffer.from(delta.data, 'base64');

          if (audioBytes.length > 0) {
            audioReceived = true;
            res.write(audioBytes);

            if (cacheable) {
              collected.push(audioBytes);
              collectedBytes += audioBytes.length;

              if (collectedBytes > MAX_CACHE_BYTES) {
                cacheable = false;
                collected.length = 0;
              }
            }
          }
        }

        if (event?.event_type === 'error') {
          console.error('Gemini stream error:', event);
        }
      } catch (error) {
        console.error('Could not parse Gemini stream event:', error);
      }
    }

    while (true) {
      const { value, done } = await reader.read();

      if (done) break;

      pending += decoder.decode(value, { stream: true });
      pending = pending.replace(/\r\n/g, '\n');

      let separator = pending.indexOf('\n\n');

      while (separator !== -1) {
        const block = pending.slice(0, separator);
        pending = pending.slice(separator + 2);

        processEvent(block);

        separator = pending.indexOf('\n\n');
      }
    }

    pending += decoder.decode();

    if (pending.trim()) {
      processEvent(pending);
    }

    if (!audioReceived) {
      console.error('Gemini stream returned no audio chunks');

      if (!res.headersSent) {
        return res.status(502).json({
          error: 'No audio was returned',
        });
      }

      return res.end();
    }

    if (cacheable && collectedBytes > 0) {
      void writeCachedAudio(key, text, Buffer.concat(collected)).catch((error) => {
        console.warn('TTS cache write skipped:', error);
      });
    }

    return res.end();
  } catch (error) {
    console.error('TTS streaming error:', error);

    if (res.headersSent) {
      return res.end();
    }

    return res.status(502).json({
      error: 'Unable to connect to the speech service',
    });
  } finally {
    await ttsReleaseInflight(key);
  }
}
