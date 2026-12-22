const fs = require('fs');
const texts = JSON.parse(fs.readFileSync('/tmp/primer/texts.json','utf8')).slice(0,2).map(t=>t.say);
const tok = process.env.TOK;
const url = 'https://theprimer-git-exp-tts-batching-ahmed-mohameds-projects-1857bb6d.vercel.app/api/board-lesson';
const dir = '/downloads/tts-split-test';
(async () => {
  fs.mkdirSync(dir, { recursive: true });
  const r = await fetch(url, { method:'POST', headers:{'content-type':'application/json','authorization':'Bearer '+tok}, body: JSON.stringify({action:'tts-exp', texts, return_audio:true}) });
  const j = await r.json().catch(e=>({error:String(e)}));
  console.log('status', r.status);
  if (Array.isArray(j.solo)) {
    j.solo.forEach((s,i)=>{ if (s.audio_b64) fs.writeFileSync(`${dir}/solo-${i+1}.wav`, Buffer.from(s.audio_b64,'base64')); });
    console.log('solo', JSON.stringify(j.solo.map(s=>({status:s.status, seconds:s.seconds}))));
  }
  if (j.batch) console.log('batch', JSON.stringify(j.batch).slice(0,200));
  if (j.split) {
    j.split.pieces.forEach((p,i)=>{
      if (p.audio_b64) fs.writeFileSync(`${dir}/batch-piece-${i+1}.wav`, Buffer.from(p.audio_b64,'base64'));
      if (p.solo_b64) fs.writeFileSync(`${dir}/solo-${i+1}.wav`, Buffer.from(p.solo_b64,'base64'));
    });
    console.log('split', JSON.stringify({batch: j.split.batch_seconds, cuts: j.split.cuts, pieces: j.split.pieces.map(p=>({seconds:p.seconds, solo:p.solo_seconds, delta:p.duration_delta_pct}))}));
  }
  fs.writeFileSync(`${dir}/texts.json`, JSON.stringify(texts,null,2));
  console.log('files', fs.readdirSync(dir).join(','));
})();
