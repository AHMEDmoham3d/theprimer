const tok = process.env.TOK;
const url = 'https://theprimer-git-exp-tts-batching-ahmed-mohameds-projects-1857bb6d.vercel.app/api/board-lesson';
(async () => {
  const t0 = Date.now();
  const r = await fetch(url, { method:'POST', headers:{'content-type':'application/json','authorization':'Bearer '+tok}, body: JSON.stringify({action:'fill', entry:'zzbatchtest2222', session:'zz-batch-test-key'}) });
  const j = await r.json().catch(e=>({error:String(e)}));
  console.log(JSON.stringify({status:r.status, ms:Date.now()-t0, total:j.total, voiced:j.voiced, pending:j.pending, stopped:j.stopped, batches:j.batches, err:j.error||null}));
})();
