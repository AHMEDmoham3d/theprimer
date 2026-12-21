// TEMPORARY, PREVIEW ONLY. One question: can three lines be spoken in a single
// TTS request and then split back into three clips that match what each line
// sounds like on its own? Nothing here is used by the product; it exists so the
// answer is measured, not assumed. Delete it once the answer is written down.

import type { VercelRequest, VercelResponse } from '@vercel/node';
import { createClient } from '@supabase/supabase-js';

const SAMPLE_RATE = 24000;
const VOICE = 'Leda';
const FLASH = 'gemini-3.8-flash-tts';
const LITE = 'gemini-3.8-flash-lite-tts';
const DELIVERY_STYLE =
  'A warm, clear Egyptian teacher standing at a board: unhurried, plain words, a small pause before each point that matters, never a newsreader.';

function sendError(res: VercelResponse, status: number, message: string) {
  return res.status(status).json({ error: message });
}

function adminEmails() {
  return String(process.env.ADMIN_EMAILS || '')
    .split(',')
    .map(email => email.trim().toLowerCase())
    .filter(Boolean);
}

async function requireAdmin(req: VercelRequest, res: VercelResponse) {
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const anonKey = process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY;
  if (!url || !anonKey) {
    sendError(res, 500, 'server env missing');
    return null;
  }
  const header = req.headers.authorization;
  const token = typeof header === 'string' && header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (!token) {
    sendError(res, 401, 'no session');
    return null;
  }
  const client = createClient(url, anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await client.auth.getUser(token);
  if (error || !data.user) {
    sendError(res, 401, 'session expired');
    return null;
  }
  const email = String(data.user.email || '').toLowerCase();
  if (!adminEmails().includes(email)) {
    sendError(res, 403, 'not an admin');
    return null;
  }
  return { email };
}

type SpeakResult = { pcm: Buffer | null; status: number; ms: number; detail: string };

async function speak(apiKey: string, text: string, model: string, timeoutMs = 60_000): Promise<SpeakResult> {
  const startedAt = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch('https://generativelanguage.googleapis.com/v1beta/interactions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey.trim() },
      signal: controller.signal,
      body: JSON.stringify({
        model,
        input: [
          {
            type: 'user_input',
            content: [
              { type: 'text', text: text.trim(), annotations: [{ type: 'speech_metadata', style: DELIVERY_STYLE }] },
            ],
          },
        ],
        response_format: { type: 'audio', mime_type: 'audio/l16', sample_rate: SAMPLE_RATE },
        generation_config: { speech_config: [{ voice: VOICE }] },
      }),
    });

    const body = await response.text();
    if (!response.ok) {
      return { pcm: null, status: response.status, ms: Date.now() - startedAt, detail: body.slice(0, 400) };
    }

    // Unary responses carry the audio as base64 inside steps[].content[].data.
    let base64 = '';
    try {
      const parsed = JSON.parse(body) as {
        steps?: Array<{ content?: Array<{ data?: string }> }>;
        output_audio?: { data?: string };
      };
      base64 = String(parsed?.output_audio?.data || '');
      if (!base64 && Array.isArray(parsed?.steps)) {
        for (const step of parsed.steps) {
          for (const item of step.content || []) {
            if (item?.data && String(item.data).length > base64.length) base64 = String(item.data);
          }
        }
      }
    } catch {
      return { pcm: null, status: response.status, ms: Date.now() - startedAt, detail: 'unparsable body' };
    }

    if (!base64) {
      return { pcm: null, status: response.status, ms: Date.now() - startedAt, detail: body.slice(0, 200) };
    }

    return { pcm: Buffer.from(base64, 'base64'), status: response.status, ms: Date.now() - startedAt, detail: '' };
  } catch (error) {
    return { pcm: null, status: 0, ms: Date.now() - startedAt, detail: String((error as Error)?.message || error) };
  } finally {
    clearTimeout(timer);
  }
}

// 20 ms frames of RMS, which is all the split needs.
function frames(pcm: Buffer, frameMs = 20): number[] {
  const bytesPerFrame = Math.round((SAMPLE_RATE * frameMs) / 1000) * 2;
  const out: number[] = [];
  for (let offset = 0; offset + bytesPerFrame <= pcm.length; offset += bytesPerFrame) {
    let sum = 0;
    for (let i = offset; i < offset + bytesPerFrame; i += 2) {
      const sample = pcm.readInt16LE(i) / 32768;
      sum += sample * sample;
    }
    out.push(Math.sqrt(sum / (bytesPerFrame / 2)));
  }
  return out;
}

function slicePcm(pcm: Buffer, fromFrame: number, toFrame: number, frameMs = 20): Buffer {
  const bytesPerFrame = Math.round((SAMPLE_RATE * frameMs) / 1000) * 2;
  return pcm.subarray(fromFrame * bytesPerFrame, toFrame * bytesPerFrame);
}

// Cut the joined audio at the quietest stretch nearest each expected boundary.
function splitBySilence(pcm: Buffer, expectedFractions: number[]) {
  const rms = frames(pcm);
  const peak = Math.max(...rms, 0.0001);
  const quiet = rms.map(v => v < peak * 0.06);
  const cuts: number[] = [];

  for (const fraction of expectedFractions) {
    const target = Math.round(rms.length * fraction);
    const window = Math.round(1200 / 20); // look ±1.2 s
    let bestIndex = target;
    let bestScore = -1;
    for (let i = Math.max(1, target - window); i < Math.min(rms.length - 1, target + window); i += 1) {
      if (!quiet[i]) continue;
      // Prefer a long quiet run whose middle is close to the expected boundary.
      let start = i;
      while (start > 0 && quiet[start - 1]) start -= 1;
      let end = i;
      while (end < rms.length - 1 && quiet[end + 1]) end += 1;
      const length = end - start + 1;
      if (length < 8) continue; // under ~160 ms is a breath, not a boundary
      const middle = Math.round((start + end) / 2);
      const score = length - Math.abs(middle - target) * 0.5;
      if (score > bestScore) {
        bestScore = score;
        bestIndex = middle;
      }
    }
    cuts.push(bestIndex);
  }

  cuts.sort((a, b) => a - b);
  const bounds = [0, ...cuts, rms.length];
  return {
    cuts,
    boundaries: bounds,
    pieces: bounds.slice(0, -1).map((from, i) => slicePcm(pcm, from, bounds[i + 1])),
    quietRatio: quiet.filter(Boolean).length / Math.max(quiet.length, 1),
  };
}

function durationSeconds(pcm: Buffer) {
  return Number((pcm.length / 2 / SAMPLE_RATE).toFixed(2));
}

// How closely a piece follows its own solo clip: compare the loudness envelope
// of each, resampled to 100 points, and report the correlation.
function envelopeMatch(a: Buffer, b: Buffer) {
  const ea = frames(a);
  const eb = frames(b);
  const n = 100;
  const pick = (arr: number[]) => {
    const out: number[] = [];
    for (let i = 0; i < n; i += 1) {
      const start = Math.floor((arr.length * i) / n);
      const end = Math.max(start + 1, Math.floor((arr.length * (i + 1)) / n));
      const slice = arr.slice(start, end);
      out.push(slice.reduce((x, y) => x + y, 0) / Math.max(slice.length, 1));
    }
    return out;
  };
  const x = pick(ea);
  const y = pick(eb);
  const meanX = x.reduce((s, v) => s + v, 0) / n;
  const meanY = y.reduce((s, v) => s + v, 0) / n;
  let num = 0;
  let dx = 0;
  let dy = 0;
  for (let i = 0; i < n; i += 1) {
    num += (x[i] - meanX) * (y[i] - meanY);
    dx += (x[i] - meanX) ** 2;
    dy += (y[i] - meanY) ** 2;
  }
  return Number((num / Math.sqrt(Math.max(dx * dy, 1e-9))).toFixed(3));
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') return sendError(res, 405, 'method');
  const admin = await requireAdmin(req, res);
  if (!admin) return;

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return sendError(res, 500, 'GEMINI_API_KEY missing');

  const body = (req.body || {}) as { texts?: unknown; liteText?: unknown };
  const texts = Array.isArray(body.texts)
    ? (body.texts as unknown[]).map(t => String(t || '').trim()).filter(Boolean).slice(0, 3)
    : [];
  if (texts.length < 2) return sendError(res, 400, 'need at least two texts');

  const solo: Array<{ chars: number; status: number; ms: number; seconds: number | null; detail: string }> = [];
  const soloPcm: Buffer[] = [];
  for (const text of texts) {
    const result = await speak(apiKey, text, FLASH);
    solo.push({
      chars: text.length,
      status: result.status,
      ms: result.ms,
      seconds: result.pcm ? durationSeconds(result.pcm) : null,
      detail: result.detail.slice(0, 160),
    });
    soloPcm.push(result.pcm || Buffer.alloc(0));
  }

  const joined = texts.join('\n\n');
  const batch = await speak(apiKey, joined, FLASH);

  let splitReport: unknown = null;
  if (batch.pcm && soloPcm.every(p => p.length > 0)) {
    const total = soloPcm.reduce((sum, p) => sum + durationSeconds(p), 0);
    const expectedFractions: number[] = [];
    let running = 0;
    for (const piece of soloPcm.slice(0, -1)) {
      running += durationSeconds(piece);
      expectedFractions.push(running / total);
    }
    const split = splitBySilence(batch.pcm, expectedFractions);
    const pieces = split.pieces.map((piece, index) => ({
      seconds: durationSeconds(piece),
      solo_seconds: soloPcm[index] ? durationSeconds(soloPcm[index]) : null,
      duration_delta_pct:
        soloPcm[index] && soloPcm[index].length
          ? Number((((durationSeconds(piece) - durationSeconds(soloPcm[index])) / durationSeconds(soloPcm[index])) * 100).toFixed(1))
          : null,
      envelope_correlation: soloPcm[index] && soloPcm[index].length ? envelopeMatch(piece, soloPcm[index]) : null,
    }));
    splitReport = {
      batch_seconds: durationSeconds(batch.pcm),
      solo_total_seconds: Number(total.toFixed(2)),
      cuts: split.cuts,
      quiet_ratio: Number(split.quietRatio.toFixed(3)),
      pieces,
    };
  }

  let liteReport: unknown = null;
  if (typeof body.liteText === 'string' && body.liteText.trim()) {
    const lite = await speak(apiKey, String(body.liteText).trim(), LITE);
    liteReport = {
      status: lite.status,
      ms: lite.ms,
      seconds: lite.pcm ? durationSeconds(lite.pcm) : null,
      detail: lite.detail.slice(0, 300),
    };
  }

  return res.status(200).json({
    model_flash: FLASH,
    model_lite: LITE,
    solo,
    batch: { status: batch.status, ms: batch.ms, seconds: batch.pcm ? durationSeconds(batch.pcm) : null, detail: batch.detail.slice(0, 200) },
    split: splitReport,
    lite: liteReport,
  });
}
