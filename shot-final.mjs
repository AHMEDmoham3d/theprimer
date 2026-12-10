import puppeteer from 'puppeteer-core';
const PATHS = { rise:'M5.8 12.2 C 9.6 9.5, 13.6 6.2, 18.2 2.9', sweep:'M5.8 12.2 C 10.6 11.5, 13.4 4.4, 18.2 2.9' };
const browser = await puppeteer.launch({ executablePath:'/usr/bin/google-chrome', args:['--no-sandbox','--disable-gpu','--hide-scrollbars','--font-render-hinting=none'] });
const page = await browser.newPage();
await page.setViewport({ width:1440, height:900, deviceScaleFactor:2 });
for (const id of ['rise','sweep']) {
  await page.goto(`http://localhost:5199/?mark=${id}`, { waitUntil:'networkidle0', timeout:60000 });
  await new Promise(r=>setTimeout(r,1200));
  await page.screenshot({ path:`/downloads/f-${id}-header.png`, clip:{x:0,y:0,width:1440,height:100} });
  const box = await page.evaluate(() => {
    const el = document.querySelector('nav .flex.items-center.gap-2\\.5');
    const r = el.getBoundingClientRect();
    return { x: Math.max(0, r.x-12), y: Math.max(0, r.y-10), width: r.width+24, height: r.height+20 };
  });
  await page.screenshot({ path:`/downloads/f-${id}-lockup.png`, clip: box });
  const p2 = await browser.newPage();
  await p2.setViewport({ width:200, height:200, deviceScaleFactor:1 });
  await p2.setContent(`<body style="margin:0;background:#0a0a0a;display:flex;align-items:center;justify-content:center;width:200px;height:200px"><div id="m" style="width:32px;height:32px"><svg width="32" height="32" viewBox="0 0 24 24" fill="none"><path d="${PATHS[id]}" stroke="#fff" stroke-width="1.9" stroke-linecap="round"/></svg></div></body>`);
  await new Promise(r=>setTimeout(r,400));
  const el = await p2.$('#m');
  await el.screenshot({ path:`/downloads/f-${id}-favicon32.png` });
  await p2.close();
  console.log('done', id);
}
await browser.close();
