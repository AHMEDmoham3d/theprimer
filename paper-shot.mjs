import puppeteer from 'puppeteer-core';
const browser = await puppeteer.launch({ executablePath:'/usr/bin/google-chrome', args:['--no-sandbox','--disable-gpu','--hide-scrollbars','--font-render-hinting=none'] });
const page = await browser.newPage();
await page.setViewport({ width:1000, height:1400, deviceScaleFactor:2 });
await page.goto('file:///tmp/primer/paper-test.html', { waitUntil:'networkidle0' });
await new Promise(r=>setTimeout(r,800));
await page.screenshot({ path:'/downloads/paper-test.png', fullPage:true });
await browser.close();
console.log('done');
