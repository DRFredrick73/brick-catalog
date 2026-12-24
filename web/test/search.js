// Test of the Add part form in Chromium, with Rebrickable mocked.
// Run: node web/test/search.js [folder for screenshots]   (needs the playwright package)
const { chromium } = require('playwright');
const path = require('path');
const out = process.argv[2] || require('os').tmpdir();
const pageURL = f => 'file://' + path.resolve(__dirname, '..', f);
const COLORS = [[4, 'Red', 'C91A09'], [2, 'Green', '237841'], [1, 'Blue', '0055BF'], [272, 'Dark Blue', '0A3463'], [15, 'White', 'FFFFFF'],
  [0, 'Black', '05131D'], [14, 'Yellow', 'F2CD37'], [71, 'Light Bluish Gray', 'A0A5A9'], [25, 'Orange', 'FE8A18'], [7, 'Light Gray', '9BA19D'], [36, 'Trans-Red', 'C91A09', true]]
  .map(c => ({ id: c[0], name: c[1], rgb: c[2], is_trans: !!c[3] }));
const img = 'https://cdn.rebrickable.com/media/x.png';
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==', 'base64');
const part = (part_num, name) => ({ part_num, name, part_img_url: img });
const NAMES = { 3471: 'Large Pine Tree', 3001: 'Brick 2 x 4', 3003: 'Brick 2 x 2', 3941: 'Brick 2 x 2 Round <b>' };
// color and how many sets it's in, not in order
const COMES = { 3471: [[14, 2], [2, 90]], 3001: [[4, 50], [1, 9], [71, 3]], 3003: [[1, 9], [4, 50]], 3941: [[4, 1], [1, 5]] };
const check = (ok, msg) => { console.log((ok ? 'ok: ' : 'FAIL: ') + msg); if (!ok) process.exitCode = 1; };

(async () => {
  const browser = await chromium.launch();
  const errors = [], searches = [];
  // Names as Rebrickable writes them, and enough prints to push the plain 2 x 2 off the first page
  const CATALOG = [['32000', 'Technic Brick 1 x 2 [2 Pin Holes]'], ['3299', 'Brick Sloped 33° 2 x 4 Double'], ['11120', 'Brick Magnet 2 x 8'], ['11169', 'Duplo Brick 2 x 2 x 1 1/2 with Curve'],
    ['11170', 'Duplo Brick 2 x 2 x 1 1/2 with Curved Top'], ['3437', 'Duplo Brick 2 x 2'], ['3003', 'Brick 2 x 2'], ['2357', 'Brick 2 x 2 Corner'], ['3941', 'Brick Round 2 x 2 with Axle Hole'],
    ['3039', 'Brick Sloped 45° 2 x 2'], ['30145', 'Brick 2 x 2 x 3'], ['3001', 'Brick 2 x 4'], ['3001old', 'Brick 2 x 4 without Cross Supports'], ['3011', 'Duplo Brick 2 x 4'], ['3022', 'Plate 2 x 2'],
    ['3020', 'Plate 2 x 4'], ['3795', 'Plate 2 x 6'], ['10201', 'Bracket 1 x 2 - 1 x 4'], ['60479', 'Plate 1 x 12'], ['41769', 'Wedge Plate 4 x 2 Right'], ['4032', 'Plate Round 2 x 2'],
    ['3069a', 'Tile 1 x 2 without Groove'], ['3069b', 'Tile 1 x 2 with Groove'], ['2412b', 'Tile Special 1 x 2 Grille with Bottom Groove'], ['63864', 'Tile 1 x 3 with Groove'], ['87079', 'Tile 2 x 4 with Groove'],
    ['3004', 'Brick 1 x 2'], ['3010', 'Brick 1 x 4']].concat(Array.from({ length: 1300 }, (_, i) => ['3001pr' + String(i).padStart(4, '0'), 'Brick 2 x 4 with Number ' + i + ' Print']));
  let slowColors = 0, catalog = false;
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
      if (u.pathname === '/api/v3/lego/colors/') { await new Promise(r => setTimeout(r, slowColors)); return json({ next: null, results: COLORS }); }
      const cs = /\/parts\/([^/]+)\/colors\/$/.exec(u.pathname), one = /\/lego\/parts\/([^/]+)\/$/.exec(u.pathname);
      if (cs) return json({ next: null, results: (COMES[cs[1]] || []).map(([id, sets]) => ({ color_id: id, num_sets: sets, elements: [cs[1] + '0' + id], part_img_url: 'https://cdn.rebrickable.com/media/' + cs[1] + '-' + id + '.png' })) });
      if (one) return NAMES[one[1]] ? json(part(one[1], NAMES[one[1]])) : json({}, 404);
      if (/\/elements\/300121\/$/.test(u.pathname)) return json({ element_id: '300121', part: part('3001', 'Brick 2 x 4'), color: COLORS[0], element_img_url: img });
      if (/\/colors\//.test(u.pathname)) return json({ next: null, results: [] });
      if (u.pathname === '/api/v3/lego/parts/') {
        const cid = u.searchParams.get('color_id') || ''; searches.push(q + '|' + cid);
        if (catalog) {
          // As Rebrickable does it: every word anywhere in the name or number, in order of part number
          const all = CATALOG.filter(([n, name]) => q.toLowerCase().split(' ').every(w => (n + ' ' + name).toLowerCase().includes(w))).sort((a, b) => a[0] < b[0] ? -1 : 1);
          const p = +(u.searchParams.get('page') || 1), size = 1000, more = all.length > p * size;
          return json({ count: all.length, next: more ? `https://rebrickable.com/api/v3/lego/parts/?page=${p + 1}&page_size=1000&search=${encodeURIComponent(q)}&color_id=${cid}` : null,
            results: all.slice((p - 1) * size, p * size).map(([n, name]) => part(n, name)) });
        }
        if (q === 'slow') { await new Promise(r => setTimeout(r, 1500)); return json({ count: 1, next: null, results: [part('slow1', 'Slow old answer')] }).catch(() => {}); }
        if (q === 'zzz') return json({ count: 0, next: null, results: [] });
        if (q === 'broken') return json({}, 500);
        if (q === 'many') {
          const p = +(u.searchParams.get('page') || 1);
          return json({ count: 130, next: p === 1 ? 'https://rebrickable.com/api/v3/lego/parts/?page=2&page_size=100&search=many' : null,
            results: Array.from({ length: p === 1 ? 100 : 30 }, (_, i) => part('m' + p + '-' + i, 'Many ' + p + '-' + i)) });
        }
        if (q.includes('tree')) return json({ count: 2, next: null, results: cid ? [] : [part('3471', NAMES[3471]), part('3470', 'Other Tree')] });
        if (q.includes('2 x 2')) return json({ count: 3, next: null, results: [part('3003pr0001', 'Brick 2 x 2 with Face Print'), part('3003old', 'Brick 2 x 2'), part('30145', 'Brick 2 x 2 x 3'), part('3437', 'Duplo Brick 2 x 2'), part('2357', 'Brick 2 x 2 Corner'), part('3003', 'Brick 2 x 2'), part('3941', NAMES[3941])] });
        return json({ count: 3, next: null, results: [part('3001pr0001', 'Brick 2 x 4 with Face Print'), part('3001', 'Brick 2 x 4'), part('3941', NAMES[3941])] });
      }
      return json({}, 404);
    });
    await page.goto(pageURL(file));
    await page.evaluate(k => { if (k) Store.setSetting('apiKey', k); Store.addLocation('Bin 1'); }, key);
    return page;
  }
  const names = page => page.$$eval('.find-row .name', e => e.map(x => x.textContent));
  const says = (page, re) => page.waitForFunction(s => new RegExp(s).test(document.querySelector('#find-status').textContent), re);

  const text = (page, s) => page.textContent(s);
  const shown = async page => (await Promise.all(['#a-step-color', '#a-step-n', '#a-places select', '#a-save'].map(s => page.isVisible(s)))).map(Number).join('');
  const named = (page, n) => page.waitForFunction(n => document.querySelector('#a-name').textContent === n, n);
  const color = (page, n) => page.waitForFunction(n => document.querySelector('#a-color').value === n, n);
  const saved = page => page.evaluate(() => Store.data.holdings.map(h => { const l = Store.location(h.locationID); return h.partNumber + '/' + h.colorName + '/' + h.quantity + '/' + (l ? l.name : h.source !== 'loose' ? h.source : '-'); }).sort().join(' '));
  const colors = page => page.$$eval('#a-colors button', b => b.map(x => x.textContent.replace('?', '')).join());

  async function main() {
    const page = await open('index.html', { width: 1000, height: 900 }, 'goodkey');
    await page.evaluate(() => { Store.addLocation('Bin 2'); Store.addLocation('Bin 3'); });
    // Step by step, as in the wireframe
    await page.click('#add-part');
    check(await text(page, '#a-name') === 'No brick selected' && await page.evaluate(() => document.activeElement.id) === 'find-q' && await page.getAttribute('#find-q', 'placeholder') === '3001', 'starts with only the element field');
    check(await shown(page) === '0000', 'everything else waits');
    await page.screenshot({ path: out + '/10-step1.png' });
    await page.fill('#find-q', '3471'); await named(page, 'Large Pine Tree');
    check(await shown(page) === '1000' && !(await page.$('.find-row')), 'a number finds its part, and color appears');
    await page.click('#a-color'); await page.waitForSelector('#a-colors button');
    check(await colors(page) === 'Green,Yellow,Not sure', 'only the colors it comes in, the most common first: ' + await colors(page));
    await page.screenshot({ path: out + '/11-step2.png' });
    await page.fill('#a-color', 'blue'); await page.press('#a-color', 'Tab');
    check(/doesn't come in Blue/.test(await text(page, '#a-color-note')) && /Use Green, its most common/.test(await text(page, '#a-common')) && await shown(page) === '1000', 'a color it never came in: ' + await text(page, '#a-color-note'));
    await page.screenshot({ path: out + '/12-no-color.png' });
    await page.fill('#a-color', 'blurple'); await page.press('#a-color', 'Enter');
    check(/No color “blurple”/.test(await text(page, '#a-color-note')), 'a made-up color too');
    await page.click('#a-common');
    check(await page.inputValue('#a-color') === 'Green' && await shown(page) === '1101' && await page.isVisible('#a-known') && !(await page.isVisible('#a-split')), 'color chosen: quantity and Location known appear');
    check(/element 347102/.test(await text(page, '#a-color-note')) && /3471-2/.test(await page.getAttribute('#a-pic img', 'src')), "LEGO's number and the picture in that color");
    await page.fill('#a-n', '25'); check(/saved as not located/.test(await text(page, '#a-rest')), 'location not known: says what happens');
    await page.check('#a-known'); check(await page.isVisible('#a-split') && await shown(page) === '1111', 'known: one location, and the question whether they differ');
    await page.click('#a-save'); check(/Select the location/.test(await text(page, '#a-error')), 'a location has to be picked then');
    await page.fill('#a-n', '1'); check(!(await page.isVisible('#a-split')), 'one piece has one location'); await page.fill('#a-n', '25');
    // Different locations
    await page.check('#a-split');
    const rows = () => page.$$('#a-places [data-row]');
    const put = async (i, bin, n) => { await page.selectOption(`[data-row="${i}"] select`, { label: bin }); await page.fill(`[data-row="${i}"] input`, String(n)); };
    check((await rows()).length === 2 && await page.isVisible('#a-more'), 'two to start with, and more can be added');
    await put(0, 'Bin 1', 10); await put(1, 'Bin 2', 99);
    check(await page.inputValue('[data-row="1"] input') === '15' && /All 25/.test(await text(page, '#a-rest')), 'never more than there are');
    check(await page.$eval('[data-row="1"] select', s => [...s.options].find(o => o.text === 'Bin 1').disabled), 'a location is only offered once');
    await page.click('#a-more');
    check((await rows()).length === 3 && await page.inputValue('[data-row="2"] input') === '0' && !(await page.isVisible('#a-more')), 'a third gets what is left, none; and with every bin there, no more');
    await put(0, 'Bin 1', 7); await put(1, 'Bin 2', 8); await put(2, 'Bin 3', 5);
    check(/^5 of 25 left/.test(await text(page, '#a-rest')), 'and what is left is counted: ' + await text(page, '#a-rest'));
    await page.screenshot({ path: out + '/13-split.png' });
    // Batch and back
    await page.check('#a-batch'); check(await page.isVisible('#up-file') && !(await page.$('#find-q')), 'Batch changes the form'); await page.screenshot({ path: out + '/14-batch.png' });
    await page.setInputFiles('#up-file', { name: 'b.csv', mimeType: 'text/csv', buffer: Buffer.from('x') });
    await page.uncheck('#a-batch'); await page.waitForSelector('[data-row="2"]');
    check(await page.inputValue('#find-q') === '3471' && await page.inputValue('#a-color') === 'Green' && await page.inputValue('[data-row="1"] input') === '8' && await page.inputValue('#a-n') === '25', 'and back: everything is still there');
    await page.check('#a-batch'); check(await page.$eval('#up-file', f => f.files.length) === 1, 'the chosen file too'); await page.uncheck('#a-batch');
    await page.click('#a-save');
    check(await saved(page) === '3471/Green/5/- 3471/Green/5/Bin 3 3471/Green/7/Bin 1 3471/Green/8/Bin 2', 'saved: ' + await saved(page));
    check(/Not located\s*5/.test(await text(page, '#stats')), 'the rest are not located: ' + await text(page, '#toast'));
    // Words
    await page.click('#add-part'); searches.length = 0;
    await page.fill('#find-q', 'red 2x2 brick'); await named(page, 'Brick 2 x 2');
    check(searches.join() === 'brick 2 x 2|4', 'red 2x2 brick is searched as brick 2 x 2, only in red: ' + searches);
    await color(page, 'Red'); check(await shown(page) === '1101', 'part and color fill in by themselves');
    check((await names(page)).join('|') === 'Brick 2 x 2|Brick 2 x 2 Corner|Brick 2 x 2 Round <b>|Brick 2 x 2 x 3|Brick 2 x 2|Duplo Brick 2 x 2|Brick 2 x 2 with Face Print' && await page.inputValue('#find-q') === 'red 2x2 brick' && /3003-4/.test(await page.getAttribute('#a-pic img', 'src')) && (await page.$$eval('.find-row', r => r.every(x => /Red/.test(x.textContent)))), 'the plain brick is chosen whatever the order; then close ones, taller ones, the old mold, Duplo and prints, all in red');
    await page.screenshot({ path: out + '/15-words.png' });
    check(!(await page.isVisible('#find-results')) && await text(page, '#find-status') === '', 'once one is chosen, the list is closed and nothing is left of it');
    const tall = () => page.$eval('dialog', d => d.offsetHeight), height = await tall();
    await page.click('#find-q'); check(await page.isVisible('#find-results') && await tall() === height && await page.getAttribute('.find-row', 'aria-current') === 'true', 'clicking the field opens it again, over the form');
    await page.screenshot({ path: out + '/18-drop.png' });
    await page.keyboard.press('Escape'); check(!(await page.isVisible('#find-results')) && await page.isVisible('#a-form'), 'Escape closes only the list');
    await page.keyboard.press('ArrowDown'); await page.keyboard.press('ArrowDown'); check(/Corner/.test(await page.evaluate(() => document.activeElement.textContent)), 'the arrow keys work');
    await page.click('#a-name'); check(!(await page.isVisible('#find-results')), 'going on closes it');
    await page.click('#a-color'); check(await page.isVisible('#a-colors') && await tall() === height, 'the colors lie over the form too'); await page.screenshot({ path: out + '/19-colors.png' }); await page.click('#a-name'); check(!(await page.isVisible('#a-colors')), 'and close again');
    await page.click('#find-q'); await page.click('.find-row:has-text("Round")'); await color(page, 'Red');
    check(await text(page, '#a-name') === 'Brick 2 x 2 Round <b>' && await page.inputValue('#find-q') === '3941', 'picking another keeps the color');
    await page.click('#a-cancel');
    const type = async (words, want, then) => { await page.click('#add-part'); searches.length = 0; await page.fill('#find-q', words); await page.press('#find-q', 'Enter'); await then(); check(searches[0] === want, `“${words}” -> ${searches[0]}`); await page.click('#a-name'); await page.click('#a-cancel'); };
    const listed = () => page.waitForSelector('.find-row', { state: 'attached' });
    await type('2 by 4 bricks in trans red', 'brick 2 x 4|36', listed);
    await type('dark blue slope', 'slope|272', listed);
    await type('light grey plate 1x2', 'plate 1 x 2|7', listed);
    await type('gray brick 2x4', 'brick 2 x 4|', async () => { await named(page, 'Brick 2 x 4'); await page.waitForSelector('#a-colors button'); check(await colors(page) === 'Light Bluish Gray', 'a gray one: asks which gray'); });
    await type('orange tree', 'tree|25', async () => { await says(page, 'Nothing like this in Orange'); check(!(await page.isVisible('#a-step-color')) || /doesn't come in Orange/.test(await text(page, '#a-color-note')), 'nothing in that color: says so'); });
    // An element number, one after another, a complete set, and the ones not located
    await page.evaluate(() => Store.importSet({ setNumber: '9-1', name: 'Boxed' }, [], false, { status: 'complete' }));
    await page.click('#add-part'); await page.fill('#find-q', '300121'); await color(page, 'Red');
    await page.check('#a-known'); await page.selectOption('#a-one', { label: 'Boxed (9-1)' }); await page.fill('#a-n', '3'); await page.press('#a-n', 'Enter');
    check(/3001\/Red\/3\/9-1/.test(await saved(page)), 'an element number, straight into a built set');
    await page.click('#add-part'); await page.fill('#find-q', '3471'); await named(page, 'Large Pine Tree'); await page.fill('#a-color', 'green'); await page.check('#a-known'); await page.selectOption('#a-one', { label: 'Bin 1' });
    check(/You have 5 of these as not located/.test(await text(page, '#a-same-box')), 'asks about the ones not located');
    await page.fill('#a-n', '4'); await page.click('#a-other');
    check(/4 × Large Pine Tree, Green: in Bin 1. They were already counted as not located, so your total stays the same/.test(await text(page, '#a-added')), 'found ones: ' + await text(page, '#a-added'));
    check(/3471\/Green\/1\/- .*3471\/Green\/11\/Bin 1/.test(await saved(page)) && await page.inputValue('#a-n') === '1' && await page.isChecked('#a-known'), 'the next one starts, with the same location');
    await page.fill('#find-q', '3471'); await named(page, 'Large Pine Tree'); await page.fill('#a-color', 'green');
    check(await page.$eval('#a-one', e => e.selectedOptions[0].text) === 'Bin 1', 'already chosen'); await page.uncheck('#a-same'); await page.press('#a-n', 'Enter');
    check(/3471\/Green\/1\/- .*3471\/Green\/12\/Bin 1/.test(await saved(page)) && /2 parts added/.test(await text(page, '#a-added')), 'unticked: a new one on top; Enter goes on');
    await page.click('#a-cancel');
    // Not sure
    await page.click('#add-part'); await page.fill('#find-q', '3471'); await named(page, 'Large Pine Tree'); await page.click('#a-open'); await page.click('#a-colors button:has-text("Not sure")'); await page.click('#a-save');
    check(/3471\/Unknown\/1\/-/.test(await saved(page)), 'Not sure saves as Unknown');
    // Editing: colors folded away, no search, no estimate
    await page.click('#parts-list .row:has-text("Red")'); await page.click('#part-places .row');
    check(!(await page.$('#find-q')) && !(await page.$('#f-est')) && !(await page.$eval('#color-box', d => d.open)), 'editing has no search and folded colors');
    await page.click('#f-cancel'); await page.click('#p-close');
  }

  async function edges() {
    const page = await open('index.html', { width: 1280, height: 900 }, 'goodkey');
    await page.click('#add-part');
    await page.fill('#find-q', 'slow'); await page.press('#find-q', 'Enter'); await says(page, 'Searching');
    await page.fill('#find-q', 'bricks'); await page.press('#find-q', 'Enter'); await says(page, 'Pick the one');
    await page.waitForTimeout(1700);
    check(!(await names(page)).includes('Slow old answer') && await text(page, '#a-name') === 'No brick selected', 'a late answer to an older search is ignored');
    await page.fill('#find-q', 'zzz'); await says(page, 'No part matches');
    check((await page.$$('.find-row')).length === 0 && await page.isVisible('#a-hand'), 'nothing found is explained');
    await page.click('#a-hand'); await page.fill('#a-hand-name', 'Odd piece'); await page.fill('#a-color', 'Red'); await page.click('#a-save');
    check(/\?\/Red\/1/.test(await saved(page)) && await page.evaluate(() => Store.data.holdings[0].partName) === 'Odd piece', 'and it can be added by hand');
    await page.click('#add-part'); await page.fill('#find-q', 'broken'); await says(page, 'error \\(500\\)');
    check(true, 'Rebrickable errors are shown');
    await page.fill('#find-q', 'red'); await says(page, 'Red, and which part');
    check(true, 'only a color: asks for the part');
    await page.fill('#find-q', '3471'); await named(page, 'Large Pine Tree'); await page.fill('#find-q', '34'); 
    await page.waitForFunction(() => document.querySelector('#a-name').textContent === 'No brick selected'); check(await shown(page) === '0000', 'changing the number starts over');
    await page.fill('#find-q', 'many'); await page.waitForFunction(() => /^Part/.test((document.querySelector('.find-row .name') || {}).textContent || '') || document.querySelectorAll('.find-row').length >= 24);
    check((await names(page)).length === 24, 'long results start with 24');
    for (let i = 0; i < 4; i++) await page.click('#find-more');
    await page.waitForFunction(() => document.querySelectorAll('.find-row').length === 120);
    await page.click('#find-more');
    check((await names(page)).length === 130 && !(await page.$('#find-more')), 'Show more reaches the next page and the end');
  }

  // Everyday words against a catalog that answers the way the real one does
  async function everyday() {
    catalog = true;
    const page = await open('index.html', { width: 1280, height: 900 }, 'goodkey');
    await page.evaluate(() => { const c = { colorID: 4, colorName: 'Red', colorRGB: 'C91A09', quantity: 1 }; Store.addLoose({ partNumber: '32000', partName: 'Technic Brick 1 x 2 [2 Pin Holes]', ...c }); Store.addLoose({ partNumber: '3299', partName: 'Brick Sloped 33° 2 x 4 Double', ...c }); });
    for (const [words, number, rest] of [['red 2x2 brick', '3003', '2357 3039 3941 30145 3437 11169 11170'], ['Brick 2X2 Red', '3003', '2357 3039 3941 30145 3437 11169 11170'], ['blue 2x4 plate', '3020', '41769'], ['a blue plate 4 x 2', '3020', '41769'],
      ['black 1x2 tile', '3069b', '3069a 2412b'], ['red 2x4 bricks', '3001', null], ['round 2x2 plate in red', '4032', ''], ['duplo 2x2 brick', '3437', '11169 11170'], ['red 1x4 brick', '3010', '']]) {
      await page.click('#add-part'); await page.fill('#find-q', words); await page.press('#find-q', 'Enter');
      await page.waitForFunction(() => { const t = document.querySelector('#find-status').textContent; return !/Searching/.test(t) && (t || document.querySelector('#a-name').textContent !== 'No brick selected'); });
      const got = await page.$eval('#a-form', f => f.querySelector('#a-pic img') && f.querySelector('#a-pic img').src.length ? document.querySelector('#a-name').textContent : ''), want = CATALOG.find(c => c[0] === number)[1];
      const list = (await page.$$eval('.find-row .small', e => e.map(x => x.textContent.split(' ·')[0]))).join(' ');
      check(got === want && (rest === null ? /^3001 3299 3001old|^3001 3001old/.test(list) && !/32000|11120/.test(list) : list === (number + ' ' + rest).trim()), `“${words}” -> ${number} ${got}; then ${list.slice(0, 60)}`);
      if (words === 'red 2x2 brick') {
        check((await page.$$eval('.find-row img', i => i.map(x => x.getAttribute('src'))))[1].endsWith('/ldraw/4/2357.png'), 'pictures are in red');
        await page.screenshot({ path: out + '/17-everyday.png' });
      }
      await page.click('#a-cancel');
    }
    // No drawing in that color: the usual picture
    await page.route('**/ldraw/**', r => r.fulfill({ status: 404, body: '' }));
    await page.click('#add-part'); await page.fill('#find-q', 'green 2x2 brick'); await named(page, 'Brick 2 x 2'); await page.click('#find-q');
    await page.waitForFunction(() => { const i = document.querySelector('.find-row img'); return i && !/ldraw/.test(i.src); });
    check(true, 'without a red picture, the usual one shows');
    catalog = false;
  }

  async function slow() {
    slowColors = 2500;
    const page = await open('index.html', { width: 1280, height: 720 }, 'goodkey');
    await page.click('#add-part'); await page.fill('#find-q', 'red 2x2 brick'); await color(page, 'Red');
    check(await text(page, '#a-name') === 'Brick 2 x 2', 'words typed before the colors have loaded still fill in the color');
    const tops = await page.$$eval('#a-form .actions button', b => b.map(x => x.offsetTop));
    check(new Set(tops).size === 1, 'the buttons are on one line');
    slowColors = 0;
  }

  async function noKey() {
    const page = await open('index.html', { width: 1280, height: 900 }, '');
    await page.evaluate(() => { Store.addLoose({ partNumber: '3023', partName: 'Plate 1 x 2', quantity: 7 }); Store.addLoose({ partNumber: '3024', partName: 'Plate 1 x 2 special', quantity: 7 }); });
    await page.click('#add-part');
    await page.fill('#find-q', 'plate 1x2'); await named(page, 'Plate 1 x 2');
    check((await names(page)).join() === 'Plate 1 x 2,Plate 1 x 2 special', 'without a key: still finds your own parts');
    await page.fill('#find-q', 'wheel'); await says(page, 'free Rebrickable API key'); check(await page.isVisible('#a-hand'), 'says what to do for others, and lets you add by hand');
  }

  async function look(file, viewport, name) {
    const page = await open(file, viewport, 'goodkey');
    await page.click('#add-part');
    await page.fill('#find-q', 'red 2x2 brick'); await color(page, 'Red');
    await page.click('#find-q');
    check(await page.evaluate(() => { const r = document.querySelector('#find-results').getBoundingClientRect(); return r.height > 100 && r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight; }), name + ': the drop-down fits on the screen');
    await page.screenshot({ path: out + '/20-' + name + '.png' }); await page.click('#a-name');
    await page.fill('#a-n', '7'); await page.check('#a-known');
    check(!(await page.isVisible('#a-split')), name + ': with only one bin there are no different locations');
    await page.evaluate(() => { Store.addLocation('A bin with quite a long name'); }); await page.uncheck('#a-known');
    await page.check('#a-batch'); await page.uncheck('#a-batch'); await color(page, 'Red'); await page.check('#a-known'); await page.check('#a-split');
    check(await page.evaluate(() => { const d = document.querySelector('dialog'); return d.scrollWidth <= d.clientWidth && document.documentElement.scrollWidth <= innerWidth; }),
      name + ': works, nothing cut off sideways');
    await page.screenshot({ path: out + '/16-' + name + '.png' });
  }

  const wide = { width: 1280, height: 900 };
  // Independent pages; main counts searches, so it goes first.
  await main();
  await slow();
  await everyday();
  await Promise.all([edges(), noKey(), look('index.html', { width: 390, height: 844 }, 'phone'),
    look('index.html', wide, 'wide')]);
  check(errors.length === 0, 'no JS errors ' + JSON.stringify(errors));
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
