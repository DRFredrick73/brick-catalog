// Test of Add part's search and color grid in Chromium, with Rebrickable mocked.
// Run: node web/test/search.js [folder for screenshots]   (needs the playwright package)
const { chromium } = require('playwright');
const path = require('path');
const out = process.argv[2] || require('os').tmpdir();
const pageURL = f => 'file://' + path.resolve(__dirname, '..', f);
const COLORS = [[5, 'Red', 'C91A09'], [2, 'Green', '237841'], [1, 'Blue', '0055BF'], [272, 'Dark Blue', '0A3463'], [15, 'White', 'FFFFFF'],
  [0, 'Black', '05131D'], [14, 'Yellow', 'F2CD37'], [71, 'Light Bluish Gray', 'A0A5A9'], [25, 'Orange', 'FE8A18'], [36, 'Trans-Red', 'C91A09', true]]
  .map(c => ({ id: c[0], name: c[1], rgb: c[2], is_trans: !!c[3] }));
const img = 'https://cdn.rebrickable.com/media/x.png';
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==', 'base64');
const part = (part_num, name) => ({ part_num, name, part_img_url: img });
const check = (ok, msg) => { console.log((ok ? 'ok: ' : 'FAIL: ') + msg); if (!ok) process.exitCode = 1; };

(async () => {
  const browser = await chromium.launch();
  const errors = [], searches = [];
  async function open(file, viewport, key) {
    const ctx = await browser.newContext({ viewport });
    const page = await ctx.newPage();
    page.on('pageerror', e => errors.push(file + ': ' + e.message));
    await page.route('https://fonts.*/**', r => r.abort());
    await page.route('https://cdn.rebrickable.com/**', r => r.fulfill({ body: png, contentType: 'image/png' }));
    await page.route('https://rebrickable.com/api/**', async route => {
      const u = new URL(route.request().url());
      const json = (b, status) => route.fulfill({ status: status || 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify(b) });
      const q = u.searchParams.get('search');
      if (u.pathname === '/api/v3/lego/colors/') return json({ next: null, results: COLORS });
      if (/\/parts\/3001\/colors\/$/.test(u.pathname)) return json({ next: null, results: [5, 1, 272, 15, 36].map(id => ({ color_id: id, part_img_url: 'https://cdn.rebrickable.com/media/3001-' + id + '.png' })) });
      if (/\/colors\//.test(u.pathname)) return json({ next: null, results: [] });
      if (u.pathname === '/api/v3/lego/parts/') {
        searches.push(q);
        if (q === 'slow') { await new Promise(r => setTimeout(r, 1500)); return json({ count: 1, next: null, results: [part('slow1', 'Slow old answer')] }).catch(() => {}); }
        if (q === 'zzz') return json({ count: 0, next: null, results: [] });
        if (q === 'broken') return json({}, 500);
        if (q === 'many') {
          const p = +(u.searchParams.get('page') || 1);
          return json({ count: 130, next: p === 1 ? 'https://rebrickable.com/api/v3/lego/parts/?page=2&page_size=100&search=many' : null,
            results: Array.from({ length: p === 1 ? 100 : 30 }, (_, i) => part('m' + p + '-' + i, 'Many ' + p + '-' + i)) });
        }
        return json({ count: 3, next: null, results: [part('3001pr0001', 'Brick 2 x 4 with Face Print'), part('3001', 'Brick 2 x 4'), part('3003', 'Brick 2 x 2 <b>')] });
      }
      return json({}, 404);
    });
    await page.goto(pageURL(file));
    await page.evaluate(k => { if (k) Store.setSetting('apiKey', k); Store.addLocation('Bin 1'); }, key);
    return page;
  }
  const names = page => page.$$eval('.find-row .name', e => e.map(x => x.textContent));
  const says = (page, re) => page.waitForFunction(s => new RegExp(s).test(document.querySelector('#find-status').textContent), re);

  async function main() {
    const page = await open('index.html', { width: 1280, height: 900 }, 'goodkey');
    await page.click('#add-part');
    check(await page.evaluate(() => document.activeElement.id) === 'find-q', 'search box is ready to type in');
    await page.waitForSelector('#color-grid [data-color="Red"]');
    check((await page.$$('#color-grid button')).length === 11, 'all colors plus Not sure before a part is chosen');
    const order = await page.$$eval('#color-grid button', b => b.map(x => x.dataset.color));
    check(order[1] === 'White' && order[order.length - 1] === 'Trans-Red', 'grays first, see-through last: ' + order);
    await page.fill('#find-q', 'brick 2x4'); await says(page, 'Pick the one');
    check(searches.join() === 'brick 2 x 4', '2x4 is searched as 2 x 4: ' + searches);
    check((await names(page)).join('|') === 'Brick 2 x 4|Brick 2 x 2 <b>|Brick 2 x 4 with Face Print', 'plain parts before printed, names escaped');
    await page.screenshot({ path: out + '/10-search.png' });
    await page.click('.find-row:has-text("3001")');
    check(await page.inputValue('#f-number') === '3001' && await page.inputValue('#f-name') === 'Brick 2 x 4', 'picking fills in number and name');
    check((await page.$$('.find-row')).length === 0, 'results close after picking');
    await page.waitForFunction(() => /comes in 5 colors/.test(document.querySelector('#f-color-hint').textContent));
    check((await page.$$('#color-grid button')).length === 6 && !(await page.$('#color-grid [data-color="Green"]')), 'grid shows only this part\'s colors');
    await page.fill('#f-color', 'blue');
    check((await page.$$eval('#color-grid button', b => b.map(x => x.dataset.color))).sort().join() === 'Blue,Dark Blue', 'typing narrows the grid');
    await page.click('#color-grid [data-color="Dark Blue"]');
    check(await page.inputValue('#f-color') === 'Dark Blue' && (await page.$$('#color-grid button')).length === 6 &&
      await page.getAttribute('#color-grid [data-color="Dark Blue"]', 'aria-pressed') === 'true', 'color picked and marked');
    await page.waitForFunction(() => /3001-272/.test(document.querySelector('#f-img').src));
    check(true, 'picture switches to that color');
    await page.screenshot({ path: out + '/11-colors.png' });
    await page.fill('#f-qty', '12'); await page.selectOption('#f-loc', { label: 'Bin 1' });
    await page.click('#part-form button[type=submit]');
    const h = await page.evaluate(() => Store.data.holdings[0]);
    check(h.partNumber === '3001' && h.colorID === 272 && h.quantity === 12 && !!h.locationID && /3001-272/.test(h.imageURL), 'saved with its color, count, bin and picture');
    // Not sure
    await page.click('#add-part');
    await page.fill('#find-q', '3001'); await says(page, 'Pick the one');
    check(/you have 12/.test(await page.textContent('.find-row')) && (await names(page)).filter(n => n === 'Brick 2 x 4').length === 1, 'a part you own says so, listed once');
    await page.click('.find-row');
    await page.waitForSelector('#color-grid [data-color="Red"]');
    await page.click('#color-grid [data-color="Red"]'); await page.click('#color-grid [data-color=""]');
    await page.click('#part-form button[type=submit]');
    check(await page.evaluate(() => Store.data.holdings[1].colorName) === 'Unknown', 'Not sure saves as Unknown');
    // Editing: colors folded away, no search
    await page.click('#parts-list .row:has-text("Dark Blue")'); await page.click('#part-places .row');
    check(!(await page.$('#find-q')) && !(await page.$eval('#color-box', d => d.open)), 'editing has no search and folded colors');
    await page.click('#f-cancel');
    await page.click('#p-close');
  }

  async function edges() {
    const page = await open('index.html', { width: 1280, height: 900 }, 'goodkey');
    await page.click('#add-part');
    await page.fill('#find-q', 'slow'); await page.press('#find-q', 'Enter'); await says(page, 'Searching');
    await page.fill('#find-q', 'brick'); await page.press('#find-q', 'Enter'); await says(page, 'Pick the one');
    await page.waitForTimeout(1700);
    check(!(await names(page)).includes('Slow old answer'), 'a late answer to an older search is ignored');
    await page.fill('#find-q', 'zzz'); await says(page, 'No part matches');
    check((await page.$$('.find-row')).length === 0, 'nothing found is explained');
    await page.fill('#find-q', 'broken'); await says(page, 'error \\(500\\)');
    check(true, 'Rebrickable errors are shown');
    await page.fill('#find-q', 'many'); await says(page, 'Pick the one');
    check((await names(page)).length === 24, 'long results start with 24');
    for (let i = 0; i < 4; i++) await page.click('#find-more');
    await page.waitForFunction(() => document.querySelectorAll('.find-row').length === 120);
    await page.click('#find-more');
    check((await names(page)).length === 130 && !(await page.$('#find-more')), 'Show more reaches the next page and the end');
  }

  async function noKey() {
    const page = await open('index.html', { width: 1280, height: 900 }, '');
    await page.evaluate(() => Store.addLoose({ partNumber: '3023', partName: 'Plate 1 x 2', quantity: 7 }));
    await page.click('#add-part');
    await page.fill('#find-q', 'plate 1x2'); await says(page, 'free Rebrickable API key');
    check((await names(page)).join() === 'Plate 1 x 2', 'without a key: says what to do, still finds your own parts');
  }

  async function look(file, viewport, name) {
    const page = await open(file, viewport, 'goodkey');
    await page.click('#add-part');
    await page.fill('#find-q', 'brick'); await says(page, 'Pick the one');
    await page.click('.find-row');
    await page.waitForFunction(() => /comes in 5/.test(document.querySelector('#f-color-hint').textContent));
    await page.click('#color-grid [data-color="Red"]');
    check(await page.evaluate(() => { const d = document.querySelector('dialog'); return d.scrollWidth <= d.clientWidth && document.documentElement.scrollWidth <= innerWidth; }),
      name + ': works, nothing cut off sideways');
    await page.screenshot({ path: out + '/12-' + name + '.png' });
  }

  const wide = { width: 1280, height: 900 };
  // Independent pages; main counts searches, so it goes first.
  await main();
  await Promise.all([edges(), noKey(), look('index.html', { width: 390, height: 844 }, 'phone'),
    look('layout-a.html', wide, 'layout-a'), look('layout-b.html', wide, 'layout-b'), look('layout-c.html', wide, 'layout-c')]);
  check(errors.length === 0, 'no JS errors ' + JSON.stringify(errors));
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
