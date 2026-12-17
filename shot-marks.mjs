import puppeteer from 'puppeteer-core';
const browser = await puppeteer.launch({ executablePath:'/usr/bin/google-chrome', args:['--no-sandbox','--disable-gpu','--hide-scrollbars','--font-render-hinting=none'] });
const page = await browser.newPage();
await page.setViewport({ width:1440, height:900, deviceScaleFactor:2 });
for (const m of ['y','tick','arc','prime']) {
  await page.goto(`http://localhost:5199/?mark=${m}`, { waitUntil:'networkidle0', timeout:60000 });
  await new Promise(r=>setTimeout(r,1200));
  await page.screenshot({ path:`/downloads/mark-${m}-header.png`, clip:{x:0,y:0,width:1440,height:110} });
  const box = await page.evaluate(() => {
    const el = document.querySelector('nav .flex.items-center.gap-2\\.5');
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { x: Math.max(0, r.x - 12), y: Math.max(0, r.y - 10), width: r.width + 24, height: r.height + 20 };
  });
  if (box) await page.screenshot({ path:`/downloads/mark-${m}-lockup.png`, clip: box });
  console.log(m, JSON.stringify(box));
}
await browser.close();
