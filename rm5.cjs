const { createClient } = require('@supabase/supabase-js');
const db = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
(async () => {
  const { data } = await db.from('trial_lessons').delete().eq('id','42e60d4d-5daf-4907-82ae-af1dc030ff59').eq('lesson_name','اختبار التجميع ٢٣ ديسمبر ج').select('id');
  const { count } = await db.from('trial_lessons').select('id',{count:'exact',head:true});
  const { count: zz } = await db.from('trial_lessons').select('id',{count:'exact',head:true}).like('entry_token','zz%');
  const { count: cache } = await db.from('tts_audio_cache').select('id',{count:'exact',head:true});
  console.log(JSON.stringify({deleted: data?data.length:0, total: count, zz_left: zz, cache_rows: cache}));
})();
