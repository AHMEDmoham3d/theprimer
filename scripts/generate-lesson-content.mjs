#!/usr/bin/env node
// Fill the curriculum with lesson explanations, one batch at a time.
//
// A ministry lesson exists as a name, a unit and a page. Its explanation is
// written from those, stored on the lesson, and checked before the batch counts
// it. Nothing is written when a student opens a lesson: the catalog is filled by
// an explicit run like this one.
//
//   ADMIN_TOKEN=<admin supabase access token> \
//   APP_URL=https://theprimer.vercel.app \
//   node scripts/generate-lesson-content.mjs --grade primary_1 --limit 10
//
// Options:
//   --grade <code>     grade_code to fill (required), e.g. primary_1
//   --subject <key>    only one subject of that grade
//   --limit <n>        how many lessons to write in total (default 5)
//   --batch <n>        lessons per request, 1..5 (default 3)
//   --dry              show the plan and stop
//
// The endpoint writes at most five lessons per request and stops on its own when
// the model refuses, so a long catalog is many short runs, never one big one.

const args = process.argv.slice(2);

function option(name, fallback = '') {
  const index = args.indexOf(`--${name}`);
  if (index === -1) return fallback;
  const value = args[index + 1];
  return value && !value.startsWith('--') ? value : 'true';
}

const grade = option('grade');
const subject = option('subject');
const limit = Number(option('limit', '5'));
const batch = Math.min(Math.max(Number(option('batch', '3')), 1), 5);
const dry = args.includes('--dry');
const appUrl = (process.env.APP_URL || 'https://theprimer.vercel.app').replace(/\/+$/, '');
const token = process.env.ADMIN_TOKEN || '';

if (!grade) {
  console.error('اختار الصف: --grade primary_1');
  process.exit(1);
}

if (dry) {
  console.log(JSON.stringify({ plan: { grade, subject: subject || 'all', limit, batch, appUrl }, wrote: 0 }, null, 2));
  process.exit(0);
}

if (!token) {
  console.error('محتاج ADMIN_TOKEN — توكن جلسة الأدمن.');
  process.exit(1);
}

async function run(batchSize) {
  const response = await fetch(`${appUrl}/api/admin-curriculum`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({
      action: 'generate_lesson_content',
      grade_code: grade,
      subject_key: subject || undefined,
      limit: batchSize,
    }),
  });

  const payload = await response.json().catch(() => null);

  if (!response.ok) {
    throw new Error(`${response.status}: ${payload?.error || 'request failed'}`);
  }

  return payload;
}

let written = 0;
let remaining = Infinity;
let round = 0;

while (written < limit && remaining > 0) {
  round += 1;
  const want = Math.min(batch, limit - written);
  const result = await run(want);

  const generated = result?.generated || [];
  const failed = result?.failed || [];
  remaining = Number(result?.remaining ?? 0);

  written += generated.length;

  console.log(
    JSON.stringify({
      round,
      wrote: generated.map(item => ({ id: item.id, name: item.name, chars: item.chars })),
      failed,
      remaining,
      total_written: written,
    })
  );

  if (generated.length === 0) {
    // The model refused or the batch failed: stop instead of hammering it.
    break;
  }
}

console.log(JSON.stringify({ done: true, grade, written, remaining }));
