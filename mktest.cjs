const { createClient } = require('@supabase/supabase-js');
const db = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
(async () => {
  const { data: src } = await db.from('trial_lessons').select('*').eq('entry_token','afc2869969591967f997ef9dfad14176').maybeSingle();
  if (!src) { console.log('source missing'); return; }
  const content = { ...(src.content||{}) };
  content.audio = [];
  content.session_key = 'zz-batch-test-key';
  const row = {
    curriculum: src.curriculum, stage: src.stage, lesson_name: 'اختبار التجميع ٢٢ ديسمبر',
    term: src.term, language: src.language, students_count: src.students_count,
    prerequisites: [], content, entry_token: 'zzbatchtest2222', status: 'live',
    model: src.model, tokens_used: 0, cost_usd: 0, created_by: 'agent-test'
  };
  const { data, error } = await db.from('trial_lessons').insert(row).select('id').single();
  console.log(JSON.stringify({ id: data ? data.id : null, error: error ? error.message : null, segments: (content.segments||[]).length }));
})();
