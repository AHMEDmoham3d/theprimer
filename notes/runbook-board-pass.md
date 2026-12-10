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
