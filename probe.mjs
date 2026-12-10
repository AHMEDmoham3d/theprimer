import puppeteer from 'puppeteer-core';
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox','--disable-gpu'] });
const page = await browser.newPage();
await page.setViewport({ width: 1440, height: 1200 });
await page.goto(process.argv[2], { waitUntil: 'networkidle2' });
await page.waitForFunction(() => document.title === 'pdf:done', { timeout: 70000 }).catch(() => {});
const info = await page.evaluate(() => {
  const docW = document.documentElement.scrollWidth;
  const offenders = [];
  document.querySelectorAll('*').forEach(el => {
    const r = el.getBoundingClientRect();
    if (r.width > 1160) offenders.push(`${el.tagName}.${String(el.className).slice(0,60)} w=${Math.round(r.width)} x=${Math.round(r.x)}`);
  });
  return { docW, offenders: offenders.slice(0, 12) };
});
console.log(JSON.stringify(info, null, 1));
await browser.close();
