import puppeteer from 'puppeteer-core';

const [url, out, waitTitle] = process.argv.slice(2);
const browser = await puppeteer.launch({
  executablePath: '/usr/bin/google-chrome',
  args: ['--no-sandbox', '--disable-gpu', '--hide-scrollbars'],
});
const page = await browser.newPage();
await page.setViewport({ width: 1440, height: 2200, deviceScaleFactor: 1 });
page.on('console', msg => console.log('console:', msg.text().slice(0, 200)));
page.on('pageerror', err => console.log('pageerror:', String(err).slice(0, 200)));
await page.goto(url, { waitUntil: 'networkidle2', timeout: 60000 });
if (waitTitle) {
  try {
    await page.waitForFunction(t => document.title === t, { timeout: 70000 }, waitTitle);
  } catch {
    console.log('title-wait-failed, current:', await page.title());
  }
}
await new Promise(r => setTimeout(r, 1200));
await page.screenshot({ path: out, fullPage: false });
console.log('title:', await page.title());
await browser.close();
