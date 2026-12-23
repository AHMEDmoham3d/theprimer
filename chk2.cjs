const { createClient } = require('@supabase/supabase-js');
const db = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
(async () => {
  const { data } = await db.from('trial_lessons').select('content').eq('id','5168ee28-2361-48e4-8c56-bf2c784869a9').maybeSingle();
  const audio = (data.content||{}).audio||[];
  console.log(JSON.stringify({slots: audio.length, filled: audio.filter(Boolean).length}));
})();
