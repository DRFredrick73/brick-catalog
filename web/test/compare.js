// Test of compare.html (the three looks side by side), served over http like the live site.
// Run: node web/test/compare.js [folder for screenshots]   (needs the playwright package)
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const out = process.argv[2] || require('os').tmpdir();
const root = path.resolve(__dirname, '..');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
const check = (ok, msg) => { console.log((ok ? 'ok: ' : 'FAIL: ') + msg); if (!ok) process.exitCode = 1; };
const server = http.createServer((q, r) => fs.readFile(path.join(root, path.basename(q.url.split('?')[0])), (e, b) => {
  r.writeHead(e ? 404 : 200, { 'Content-Type': types[path.extname(q.url.split('?')[0])] || 'text/plain' }); r.end(b); }));
server.listen(0, '127.0.0.1', async () => {
  const base = 'http://127.0.0.1:' + server.address().port + '/';
  const browser = await chromium.launch();
  try {
    const ctx = await browser.newContext({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 2 });
    const page = await ctx.newPage(), errors = [];
    page.on('pageerror', e => errors.push(e.message));
    const frame = k => page.frameLocator('iframe[data-k=' + k + ']');
    const title = async (k, text) => { await frame(k).locator('#parts-title', { hasText: text }).waitFor({ timeout: 5000 }); return true; };
    await page.goto(base + 'compare.html');
    for (const k of 'dac') check(await title(k, /^2,385 parts$/), k + ': shows the made-up parts');
    check(/no parts in this browser yet/.test(await page.textContent('#note')), 'empty collection: says the parts are made up');
    check(await page.evaluate(() => localStorage.getItem('brickcatalog.v1')) === null, 'real collection not touched');
    check(await frame('a').locator('#preview-bar').count() === 0, 'no preview banner inside the columns');
    check(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'fits the window');
    await page.screenshot({ path: out + '/20-compare.png' });
    const full = await ctx.newPage();
    await full.goto(await page.$eval('[data-full=c]', a => a.href));
    check(/made-up parts/.test(await full.textContent('#preview-bar')) && await full.textContent('#parts-title') === '2,385 parts', 'full size keeps the made-up parts and says so');
    await full.close();
    // The direct link, in a browser that never opened compare.html, and from an empty preview
    const fresh = await (await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 })).newPage();
    await fresh.goto(base + 'layout-d.html');
    await fresh.click('text=See this layout with made-up parts');
    await fresh.waitForSelector('#dock #part-places');
    check(await fresh.textContent('#parts-title') === '2,385 parts' && /made-up parts/.test(await fresh.textContent('#preview-bar')), 'empty preview links to made-up parts');
    await fresh.evaluate(() => Store.addLoose({ partNumber: 'x', partName: 'X', quantity: 1 }));
    check(await fresh.evaluate(() => localStorage.getItem('brickcatalog.v1')) === null, 'direct link leaves the real collection alone');
    await fresh.goto(base + 'layout-d.html?sample'); await fresh.screenshot({ path: out + '/21-d-sample.png' });
    await fresh.goto(base + 'index.html?x'); check(await fresh.isVisible('text=No parts yet'), 'the main app stays empty');
    await page.click('[data-view=sets]');
    for (const k of 'dac') { await frame(k).locator('.card', { hasText: 'Sample Castle' }).waitFor({ timeout: 5000 }); check(true, k + ': all switch to Sets'); }

    // A real collection: shown by default, and a change in one look reaches the others instead of being overwritten
    await page.evaluate(() => localStorage.setItem('brickcatalog.v1', JSON.stringify({ version: 1, locations: [], sets: [],
      holdings: [{ id: 'H', partNumber: '3001', partName: 'Brick', quantity: 5, source: 'loose' }] })));
    await page.reload();
    for (const k of 'dac') check(await title(k, /^5 parts$/), k + ': shows the real collection');
    const inFrame = (k, fn) => page.frames().find(f => f.url().includes('layout-' + k)).evaluate(fn);
    await inFrame('a', () => { Store.addLoose({ partNumber: '3023', partName: 'Plate', quantity: 2 }); });
    for (const k of 'dc') check(await title(k, /^7 parts$/), k + ': sees a part added in another column');
    await inFrame('c', () => { Store.addLoose({ partNumber: '3020', partName: 'Plate 2', quantity: 3 }); });
    check(await title('a', /^10 parts$/) && await page.evaluate(() => JSON.parse(localStorage.getItem('brickcatalog.v1')).holdings.length) === 3, 'nothing lost when two columns save');
    await page.click('[data-mode=sample]');
    check(await title('d', /^2,385 parts$/), 'switches to made-up parts');
    await inFrame('d', () => { Store.addLoose({ partNumber: 'x', partName: 'X', quantity: 1 }); });
    check(await page.evaluate(() => JSON.parse(localStorage.getItem('brickcatalog.v1')).holdings.length) === 3, 'changes to made-up parts stay out of the real collection');
    await page.setViewportSize({ width: 390, height: 844 });
    check(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'phone: stacked, fits');
    check(errors.length === 0, 'no JS errors ' + JSON.stringify(errors));
  } catch (e) { check(false, e.message); }
  await browser.close(); server.close();
});
