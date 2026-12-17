# Board pass runbook (run when he approves admin login, ~11:00)

Branch: feat/live-board-tutor. Local commits not yet pushed: 409ee6a (refresh resumes), 9c4788f (admin delete of a synthetic lesson).
Preview: https://theprimer-git-feat-live-a95a5f-ahmed-mohameds-projects-1857bb6d.vercel.app

## 0. Push first (needs his device code)
POST /login/oauth/device/code client_id=178c6fc778ccc68e1d6a scope=repo (currently 422; retry once he is up).
Push feat/live-board-tutor, wait for commit status success, then continue.

## 1. Admin sign-in on the BRANCH host
Vault entry «The Primer admin» is limited to theprimer.vercel.app -> the branch host needs his approval link (tools vault fill returns approval_url).
After sign-in: /admin -> «ترايل».

## 2. Generate the synthetic lesson
طريقة التوصيل = سبورة. Curriculum/stage/term/language as he likes, students = 1.
Lesson name MUST start with: TEST — سبورة تجريبية (هتتمسح بعد الاختبار)
Capture: the link, and the row (entry_token, status live, content.kind board, students_count, tokens_used).
If the response is the no-voice failure (502): STOP. Do not retry (quota = 10 synthesis calls/day, a lesson spends 7).

## 3. Anonymous first open (clean browser, no Vercel session)
Open /board?t=<token>. Expect the lesson to render, title in the header.
Press start with a TRUSTED click: tools cloud_browser click-at --css-pixels on the button centre (a JS .click() does not start the AudioContext).
Evidence: count AudioContext buffer sources started (hook AudioContext.prototype.createBufferSource), their durations, caption advance, stroke count. Capture mid-draw + final.

## 4. Refresh the same tab
Reload. Expect the lesson back (payload has resumed: true), NOT a redirect. Capture.

## 5. Second browser, no resume key
Fresh context / cleared localStorage, same URL. Expect 410 + redirect to '/'. Capture the final URL (must be the landing page).

## 6. Invoices
/admin -> invoices: the run's tokens must appear under the synthetic label. Capture.
THEN: put Vercel Deployment Protection back on (project-wide) immediately.

## 7. Cleanup
As admin: POST /api/board-lesson {cleanup: "<entry_token>"} -> {deleted: 1}. Confirm the link now 404s.
Also check api_usage_logs rows for that run.

## 8. Only if 3-7 all pass
Merge feat/live-board-tutor -> main, push, confirm theprimer.vercel.app serves /board and the trial tab, and the anonymous triangle still speaks there.

## Known gaps (do not present as done)
- No tap-to-ask on the board: no panning, no tapping a part to ask, no drift/understanding detection from input. Lecture only.
- Board delivery mode has no end-of-lesson report (the interactive trial has it).

## Stored lessons, not runtime generation (asked 10 Dec, not built yet)

Scope, corrected 10 Dec 16:04: this applies to the trial path only. The trial tab
(طريقة التوصيل = سبورة, `/board?t=`) generates once, stores the lesson whole, and serves
it as data; no model call when a student opens it. The registered-student path is
separate and live: a student signs up, logs in, picks their curriculum and lesson and
sees what the admin defined. The trial does not feed it, it is not generated from the
trial, and nothing in the trial work may change how a registered student's lesson is
stored or served, or make the admin page depend on the trial.

The board must generate once and serve stored data: a lesson is created, saved whole
(including its audio), and opening it later makes no model call at all. No regeneration
on open, no provider call on refresh. The only runtime model call left is a student's
question, and that one uses the cheapest model that answers it, not the frontier model.

Where it stands today: `api/board-lesson.ts` generates at request time for the admin
flow, and the `/board?t=` entry reads a stored row from `trial_lessons` (audio included),
so the student path is already stored-data only. What is missing is the generation side:
one generate, one stored lesson, no second call, plus a cost/latency check that the
stored lesson renders identically on every open.
