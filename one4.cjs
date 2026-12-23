const base = 'https://theprimer-git-exp-tts-batching-ahmed-mohameds-projects-1857bb6d.vercel.app/api/board-lesson';
(async () => {
  const t0 = Date.now();
  const r = await fetch(base, { method:'POST', headers:{'content-type':'application/json'}, body: JSON.stringify({action:'fill', entry:'zzbatchtest4444', session:'zz-key-4444'}) });
  const j = await r.json().catch(e=>({error:String(e)}));
  console.log(JSON.stringify({status:r.status, ms:Date.now()-t0, voiced:j.voiced, pending:j.pending, stopped:j.stopped, batches:j.batches, err:j.error||null}));
})();
