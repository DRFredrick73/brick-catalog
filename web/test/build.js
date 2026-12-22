// Test of "Can I build it?" in Chromium, with Rebrickable mocked.
// Run: node web/test/build.js [folder for screenshots]   (needs the playwright package)
const { chromium } = require('playwright');
const path = require('path');
const out = process.argv[2] || require('os').tmpdir();
const pageURL = f => 'file://' + path.resolve(__dirname, '..', f);
const check = (ok, msg) => { console.log((ok ? 'ok: ' : 'FAIL: ') + msg); if (!ok) process.exitCode = 1; };
const row = (part, name, color, cname, rgb, q, spare) => ({ part: { part_num: part, name, part_img_url: '' }, color: { id: color, name: cname, rgb }, quantity: q, is_spare: !!spare });
const RED = [4, 'Red', 'C91A09'], BLUE = [1, 'Blue', '0055BF'], BLACK = [0, 'Black', '05131D'];
// 20 pieces in 4 kinds, and a spare that isn't needed
const ROWS = [row('3001', 'Brick 2 x 4', ...RED, 6), row('3001', 'Brick 2 x 4', ...RED, 1, true), row('3001', 'Brick 2 x 4', ...BLUE, 4),
  row('3023', 'Plate 1 x 2', ...BLACK, 8), row('3069b', 'Tile 1 x 2', ...RED, 2)];
const h = (id, part, name, c, quantity, more) => Object.assign({ id, partNumber: part, partName: name, colorID: c[0], colorName: c[1], colorRGB: c[2], quantity, source: 'loose' }, more);
const DATA = {
  version: 1, locations: [{ id: 'A', name: 'Bin A' }, { id: 'B', name: 'Bin B' }],
  sets: [{ id: 'S', setNumber: '9-1', name: 'Boxed', copies: 1, status: 'complete' }],
  holdings: [h('1', '3001', 'Brick 2 x 4', RED, 7, { locationID: 'A' }), h('2', '3001', 'Brick 2 x 4', RED, 2, { locationID: 'B' }),
    h('3', '3001', 'Brick 2 x 4', BLUE, 1, { locationID: 'A' }), h('4', '3023', 'Plate 1 x 2', BLACK, 5, { source: '9-1' }),
    h('5', '3069B', 'Tile 1 x 2', RED, 2, { locationID: 'B' })]
};

(async () => {
  const browser = await chromium.launch();
  const errors = [];
  async function open(file, viewport, key) {
    const page = await (await browser.newContext({ viewport })).newPage();
    page.on('pageerror', e => errors.push(file + ': ' + e.message));
    await page.route('https://fonts.*/**', r => r.abort());
    await page.route('https://rebrickable.com/api/**', async route => {
      const p = new URL(route.request().url()).pathname;
      const json = (b, status) => route.fulfill({ status: status || 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify(b) }).catch(() => {});
      if (/\/sets\/7-1\/$/.test(p)) { await new Promise(r => setTimeout(r, 800)); return json({ set_num: '7-1', name: 'Slow Set', year: 1990, theme_id: 1, num_parts: 1 }); }
      if (/\/sets\/(1|9)-1\/$/.test(p)) return json({ set_num: p.includes('/9-1/') ? '9-1' : '1-1', name: 'Test <Castle>', year: 1984, theme_id: 1, num_parts: 20, set_img_url: '' });
      if (/\/sets\/2-1\/$/.test(p)) return json({ set_num: '2-1', name: 'Easy', year: 1984, theme_id: 1, num_parts: 3 });
      if (/\/sets\/3-1\/$/.test(p)) return json({ set_num: '3-1', name: 'Book', year: 1984, theme_id: 1, num_parts: 0 });
      if (/\/sets\/2-1\/parts\/$/.test(p)) return json({ next: null, results: [row('3001', 'Brick 2 x 4', ...RED, 3)] });
      if (/\/sets\/3-1\/parts\/$/.test(p)) return json({ next: null, results: [] });
      if (/\/parts\/$/.test(p)) return json({ next: null, results: ROWS });
      return json({}, 404);
    });
    await page.addInitScript(d => { if (!localStorage.getItem('brickcatalog.v1')) localStorage.setItem('brickcatalog.v1', d); }, JSON.stringify(DATA));
    await page.goto(pageURL(file) + '#build');
    if (key) await page.evaluate(k => Store.setSetting('apiKey', k), key);
    return page;
  }
  const look = async (page, n) => { await page.fill('#build-number', n); await page.click('#build-btn'); await page.waitForSelector('#build-btn:not([disabled])'); };
  const text = (page, s) => page.textContent(s);

  async function main() {
    const page = await open('index.html', { width: 1280, height: 900 }, 'goodkey');
    const before = await page.evaluate(() => localStorage.getItem('brickcatalog.v1'));
    await look(page, '1');
    // 6 red + 1 blue + 2 tiles = 9 of 20; the plates are inside a complete set
    check(await text(page, '#build-pct') === 'You have 45%' && /^9 of 20 pieces\. Missing 11 pieces of 2 kinds/.test(await text(page, '#build-sum')), 'counts: ' + await text(page, '#build-sum'));
    check((await page.$$('#build-missing .row')).length === 2, 'two kinds missing');
    const blue = await text(page, '#build-missing .row:has-text("Blue")');
    check(/3 missing/.test(blue) && /1 of 4/.test(blue) && /You have 3 Red/.test(blue), 'only pieces left over are offered in another color: ' + blue);
    await page.click('#build-result summary');
    check(/Bin A 7/.test(await text(page, '#build-have .row:has-text("Red")')) && /Bin B 2/.test(await text(page, '#build-have')), 'says which bins to look in');
    check((await page.$$('#build-have .row')).length === 2, 'part numbers match whatever the capitals');
    await page.screenshot({ path: out + '/30-build.png', fullPage: true });
    await page.check('#any-color');
    check(/^12 of 20/.test(await text(page, '#build-sum')) && (await page.$$('#build-missing .row')).length === 1, 'any color: 3 red stand in for blue');
    await page.check('#use-sets');
    check(/^17 of 20/.test(await text(page, '#build-sum')) && /In set 9-1 5/.test(await text(page, '#build-missing')), 'complete sets add 5 plates');
    await page.uncheck('#any-color');
    check(/^14 of 20/.test(await text(page, '#build-sum')), 'sets without other colors');
    await page.uncheck('#use-sets');
    check(await page.evaluate(() => localStorage.getItem('brickcatalog.v1')) === before, 'checking changes nothing in the collection');
    await look(page, '9');
    check(/already have this set complete/.test(await text(page, '#build-result')), 'says when you own the set');
    await look(page, '2');
    check(await text(page, '#build-pct') === 'You can build it!' && !(await page.$('#build-missing')), 'nothing missing: you can build it');
    await page.evaluate(() => Store.updateHolding('1', { isEstimate: true }));
    check(await text(page, '#build-pct') === 'You probably have every piece', 'rough counts are not promised');
    await look(page, '3');
    check(/lists no parts/.test(await text(page, '#build-result')), 'a set with no parts');
    await look(page, '404');
    check(/no set 404-1/.test(await text(page, '#build-result')), 'unknown set explained');
    await look(page, '!!');
    check(/Type a set number/.test(await text(page, '#build-result')), 'odd input explained');
    // Leaving while it loads, and a slow answer after a newer one
    await page.fill('#build-number', '7'); await page.click('#build-btn');
    await page.click('#tabs a[href="#parts"]'); await page.click('#tabs a[href="#build"]');
    await page.fill('#build-number', '1'); await page.press('#build-number', 'Enter');
    await page.evaluate(() => { document.querySelector('#build-form').dispatchEvent(new Event('submit', { cancelable: true })); });
    await page.waitForSelector('#build-sum'); await page.waitForTimeout(1000);
    check(/Test <Castle>/.test(await text(page, '#build-result')), 'a late answer for an older set is ignored');
    // Almost everything is not 100%
    const pct = await page.evaluate(() => { const r = Store.checkBuild([{ partNumber: '3001', colorID: 4, colorName: 'Red', quantity: 10 }], {}); return [r.have, r.need].join(); });
    check(pct === '9,10', 'never counts more than you own');
  }
  async function noKey() {
    const page = await open('index.html', { width: 1280, height: 900 }, '');
    await look(page, '1');
    check(/API key in Settings/.test(await text(page, '#build-result')) && !!(await page.$('#build-result a[href="#settings"]')), 'without a key: links to Settings');
  }
  async function fits(file, width, name) {
    const page = await open(file, { width, height: 844 }, 'goodkey');
    await look(page, '1');
    check(/^9 of 20/.test(await text(page, '#build-sum')) && await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), name + ': works and fits');
    await page.screenshot({ path: out + '/31-' + name + '.png' });
  }
  await Promise.all([main(), noKey(), fits('index.html', 390, 'phone'), ...['a', 'b', 'c', 'd'].flatMap(k =>
    [fits('layout-' + k + '.html', 1280, 'layout-' + k), fits('layout-' + k + '.html', 390, 'layout-' + k + '-phone')])]);
  check(errors.length === 0, 'no JS errors ' + JSON.stringify(errors));
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
