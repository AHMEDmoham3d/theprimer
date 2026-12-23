const { createClient } = require('@supabase/supabase-js');
const db = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
(async () => {
  const { data } = await db.from('trial_lessons').delete().eq('id','bfad2069-b9f3-4cdc-bf68-8c9021bea988').eq('lesson_name','اختبار التجميع ٢٣ ديسمبر ب').select('id');
  const { count } = await db.from('trial_lessons').select('id',{count:'exact',head:true});
  const { count: zz } = await db.from('trial_lessons').select('id',{count:'exact',head:true}).like('entry_token','zz%');
  console.log(JSON.stringify({deleted: data?data.length:0, total: count, zz_left: zz}));
})();
