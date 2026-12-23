const { createClient } = require('@supabase/supabase-js');
const db = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
(async () => {
  const { data, error } = await db.from('trial_lessons').delete().eq('id','5361a35a-1d6c-4e3e-ad07-531a0219a0a1').eq('lesson_name','اختبار التجميع ٢٢ ديسمبر').select('id');
  const { count } = await db.from('trial_lessons').select('id',{count:'exact',head:true});
  console.log(JSON.stringify({deleted: data?data.length:0, error: error?error.message:null, total: count}));
})();
