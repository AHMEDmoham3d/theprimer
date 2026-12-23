const { createClient } = require('@supabase/supabase-js');
const db = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
(async () => {
  const { data, error } = await db.from('trial_lessons').delete()
    .eq('id','5168ee28-2361-48e4-8c56-bf2c784869a9')
    .eq('lesson_name','اختبار التجميع ٢٣ ديسمبر')
    .select('id,entry_token');
  const { count } = await db.from('trial_lessons').select('id',{count:'exact',head:true});
  const { count: leftover } = await db.from('trial_lessons').select('id',{count:'exact',head:true}).like('entry_token','zz%');
  console.log(JSON.stringify({deleted: data?data.length:0, error: error?error.message:null, total: count, zz_rows_left: leftover}));
})();
