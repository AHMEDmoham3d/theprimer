const { createClient } = require('@supabase/supabase-js');
const db = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
(async () => {
  const { data } = await db.from('trial_lessons').select('content').eq('id','bfad2069-b9f3-4cdc-bf68-8c9021bea988').maybeSingle();
  const audio = (data.content||{}).audio||[];
  const idx = audio.map((a,i)=>a?i:null).filter(x=>x!==null);
  console.log(JSON.stringify({slots: audio.length, filled: audio.filter(Boolean).length, filled_indexes: idx}));
})();
