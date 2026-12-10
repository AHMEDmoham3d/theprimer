# School build — decisions recorded before planning (do not build yet)

Source: main, 2026-12-09 01:58 EET, relaying the owner's decisions. Trial proof and an
approved plan come first; nothing here is built yet.

## 1. Grading flow (owner accepted main's change to his own flow)
- The teacher sees the whole paper, locked.
- Answers the system is confident about cannot be edited directly.
- To change one, the teacher presses «مراجعة», writes the reason, and the change is
  recorded against his name.
- Explicitly rejected variant: showing the teacher only the unreadable/amber answers.
- Property kept: a human did see the paper before a mark was locked, and no mark is
  recorded without human confirmation.

## 2. Learning log — must exist from the first grading run
Every teacher correction is stored as a record, per school, in our own Supabase:
- crop of that answer
- the system's proposed mark and its confidence
- the mark the teacher set
- the reason he wrote
- who, and when

## 3. The number reported per school over time
Share of confident answers the teacher changed.
- Falling share = the system is learning.
- Flat share = data collected for nothing, and should be said out loud rather than hidden.

## Open dependencies already noted
- WhatsApp needs a business sender and approved templates before any automatic parent
  message can exist (no provider is connected today).
- School-scoped users and RLS do not exist yet; the platform admin gate must be replaced
  for schools, not extended.
- Schools, teachers, students, parent_link_codes and the usage logger already exist and
  are the things to extend.

## 4. Data, consent and testing constraints (main, 2026-12-09 07:57 EET)
Hard limits on what the first version of the school feature may touch:

- No real student paper, image crop, mark or parent contact enters the school feature, the
  learning log, or any external provider until a school has given written terms covering:
  the purpose, who may access it, retention and deletion, and how the provider handles it.
- The audit trail (who set which mark, when, why) stays separate from optional training
  data. A school agreeing to be graded is NOT agreeing to train a model, and "per school"
  is not permission for cross-school learning.
- Parent messages sit behind an explicit release plus a verified recipient binding.
  Meta approving our sender and templates is a technical prerequisite, not permission to
  message a family.
- Preview and Production share ONE Supabase project (kjrkqfwwixvapkhtssmh), so anything
  written while testing lands where real data will live. Consequences for how we test:
  synthetic fixtures only (no real papers, no real parent numbers), every test row tagged
  with a run id and deleted at the end of the run, and a separate Supabase project for the
  school schema before any real school data exists. Until then the school tables should
  live behind an environment flag so a preview build cannot write into the same tables a
  school will use.
