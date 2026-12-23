const url = 'https://theprimer-git-exp-tts-batching-ahmed-mohameds-projectos-1857bb6d.vercel.app/api/board-lesson';
const base = 'https://theprimer-git-exp-tts-batching-ahmed-mohameds-projects-1857bb6d.vercel.app/api/board-lesson';
const rounds = [];
(async () => {
  for (let i = 1; i <= 8; i += 1) {
    const t0 = Date.now();
    const r = await fetch(base, { method:'POST', headers:{'content-type':'application/json'}, body: JSON.stringify({action:'fill', entry:'zzbatchtest3333', session:'zz-key-3333'}) });
    const j = await r.json().catch(e=>({error:String(e)}));
    rounds.push({ n:i, status:r.status, ms:Date.now()-t0, voiced:j.voiced, pending:j.pending, stopped:j.stopped, batches:j.batches, err:j.error||null });
    if (j.pending === 0 || (j.stopped && j.stopped !== 'budget')) break;
  }
  console.log(JSON.stringify(rounds));
})();
