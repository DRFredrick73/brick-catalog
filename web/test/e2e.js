// End-to-end test of the web app in Chromium, with Rebrickable mocked.
// Run: node web/test/e2e.js [folder for screenshots]   (needs the playwright package)
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const out = process.argv[2] || require('os').tmpdir();
const indexURL = 'file://' + path.resolve(__dirname, '..', 'index.html');
(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  page.on('console', m => { if (m.type() === 'error' && !/fonts|Failed to load resource|cdn\.rebrickable|ERR_/.test(m.text())) errors.push('console: ' + m.text()); });
  const img = 'https://cdn.rebrickable.com/media/x.png';
  const row = (id, part, name, color, cname, rgb, q, spare) => ({ id, part: { part_num: part, name, part_img_url: img }, color: { id: color, name: cname, rgb }, quantity: q, is_spare: spare });
  const calls = [];
  // tiny red PNG for images
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==', 'base64');
  await page.route('https://cdn.rebrickable.com/**', r => r.fulfill({ body: png, contentType: 'image/png' }));
  await page.route('https://rebrickable.com/api/**', route => {
    const u = new URL(route.request().url()); calls.push(u.pathname + u.search);
    const json = b => route.fulfill({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify(b) });
    if (u.searchParams.get('key') !== 'goodkey') return route.fulfill({ status: 401, headers: { 'Access-Control-Allow-Origin': '*' }, body: '{"detail":"Invalid token."}' });
    if (u.pathname.includes('9999-1')) return route.fulfill({ status: 404, headers: { 'Access-Control-Allow-Origin': '*' }, body: '{"detail":"Not found."}' });
    if (u.pathname.endsWith('/sets/6080-1/')) return json({ set_num: '6080-1', name: "King's Castle", year: 1984, theme_id: 186, num_parts: 674, set_img_url: img });
    if (u.pathname.endsWith('/sets/6080-1/parts/') && u.searchParams.get('page') === '2')
      return json({ count: 4, next: null, results: [row(3, '3001', 'Brick 2 x 4', 5, 'Red', 'C91A09', 1, true), row(4, '3004', 'Brick 1 x 2', 0, 'Black', '05131D', 3, false)] });
    if (u.pathname.endsWith('/sets/6080-1/parts/'))
      return json({ count: 4, next: 'https://rebrickable.com/api/v3/lego/sets/6080-1/parts/?page=2&page_size=1000&inc_minifig_parts=1', results: [row(1, '3001', 'Brick 2 x 4', 5, 'Red', 'C91A09', 4, false), row(2, '3001', 'Brick 2 x 4', 5, 'Red', 'C91A09', 2, false)] });
    if (u.pathname === '/api/v3/lego/parts/3069b/colors/2/') return json({ color_id: 2, color_name: 'Green', part_img_url: 'https://cdn.rebrickable.com/media/3069b-green.png' });
    if (u.pathname === '/api/v3/lego/parts/3001/colors/2/') return json({ color_id: 2, color_name: 'Green', part_img_url: 'https://cdn.rebrickable.com/media/3001-green.png' });
    if (u.pathname === '/api/v3/lego/parts/3069b/colors/') return json({ count: 1, next: null, results: [{ color_id: 2, color_name: 'Green', part_img_url: 'https://cdn.rebrickable.com/media/3069b-green.png' }] });
    if (u.pathname === '/api/v3/lego/parts/3069b/') return json({ part_num: '3069b', name: 'Tile 1 x 2 with Groove', part_img_url: img });
    if (u.pathname.startsWith('/api/v3/lego/parts/')) return route.fulfill({ status: 404, headers: { 'Access-Control-Allow-Origin': '*' }, body: '{"detail":"Not found."}' });
    if (u.pathname === '/api/v3/lego/colors/') return json({ count: 3, next: null, results: [{ id: -1, name: '[Unknown]', rgb: '0033B2' }, { id: 5, name: 'Red', rgb: 'C91A09' }, { id: 2, name: 'Green', rgb: '237841' }] });
    if (u.pathname.endsWith('/sets/40866-1/')) return json({ set_num: '40866-1', name: 'Small Set', year: 2025, theme_id: 1, num_parts: 3, set_img_url: img });
    if (u.pathname.endsWith('/sets/40866-1/parts/')) return json({ count: 1, next: null, results: [row(9, '3069b', 'Tile 1 x 2 with Groove', 2, 'Green', '237841', 3, false)] });
    return route.fulfill({ status: 500 });
  });
  const check = (ok, msg) => { console.log((ok ? 'ok: ' : 'FAIL: ') + msg); if (!ok) process.exitCode = 1; };

  await page.goto(indexURL);
  await page.screenshot({ path: out + '/01-empty.png' });
  check(await page.isVisible('text=No parts yet'), 'empty state');

  // Locations
  await page.click('#tabs a[href="#locations"]');
  await page.fill('#loc-name', 'Bin 1'); await page.press('#loc-name', 'Enter');
  await page.fill('#loc-name', 'Garage shelf'); await page.click('#loc-form button');
  check((await page.$$('.row')).length === 2, 'two locations added');

  // Add part by hand
  await page.click('#tabs a[href="#parts"]');
  await page.click('#add-part');
  await page.fill('#f-number', '3023'); await page.fill('#f-name', 'Plate 1 x 2'); await page.fill('#f-color', 'Blue');
  await page.fill('#f-qty', '400'); await page.check('#f-est'); await page.selectOption('#f-loc', { label: 'Bin 1' });
  await page.click('#part-form button[type=submit]');
  check(/Couldn't load Rebrickable's colors/.test(await page.textContent('#f-error')), 'free-text color refused without color list');
  await page.fill('#f-color', '');
  await page.click('#part-form button[type=submit]');
  check((await page.textContent('#parts-title')) === '400 parts', 'manual part added: ' + await page.textContent('#parts-title'));
  check((await page.textContent('.row .qty')) === '~400', 'estimate shown');

  // Sets: no key
  await page.click('#tabs a[href="#sets"]');
  await page.fill('#set-number', '6080'); await page.click('#lookup-btn');
  await page.waitForSelector('#lookup-result .error');
  check(/API key in Settings/.test(await page.textContent('#lookup-result')), 'missing key message');

  // Settings: bad key then good key
  await page.click('#tabs a[href="#settings"]');
  await page.fill('#api-key', 'badkey'); await page.click('#check-key');
  await page.waitForFunction(() => /didn't accept|works/.test(document.querySelector('#key-result').textContent));
  check(/didn't accept/.test(await page.textContent('#key-result')), 'bad key rejected');
  await page.fill('#api-key', ' goodkey '); await page.click('#check-key');
  await page.waitForFunction(() => /works/.test(document.querySelector('#key-result').textContent));
  check(true, 'good key: ' + await page.textContent('#key-result'));

  // 404
  await page.click('#tabs a[href="#sets"]');
  await page.fill('#set-number', '9999'); await page.click('#lookup-btn');
  await page.waitForSelector('#lookup-result .error');
  check(/no set 9999-1/.test(await page.textContent('#lookup-result')), '404 message');

  // Real lookup
  await page.fill('#set-number', '6080'); await page.click('#lookup-btn');
  await page.waitForSelector('#add-set');
  check(/9 pieces in 2 kinds/.test(await page.textContent('.preview')), 'preview counts without spares: ' + await page.textContent('.preview .muted'));
  await page.check('#spares');
  check(/10 pieces/.test(await page.textContent('.preview')), 'spares toggle adds 1');
  await page.uncheck('#spares');
  await page.selectOption('#set-loc', { label: 'Garage shelf' });
  await page.screenshot({ path: out + '/02-lookup.png' });
  await page.click('#add-set');
  await page.waitForSelector('.detail');
  check(/Parts from this set \(9\)/.test(await page.textContent('main')), 'set detail shows 7 parts');
  await page.screenshot({ path: out + '/03-detail.png', fullPage: true });

  // Second copy
  await page.click('a[href="#sets"]');
  await page.fill('#set-number', '6080-1'); await page.click('#lookup-btn');
  await page.waitForSelector('#add-set');
  check(/Add another copy/.test(await page.textContent('#add-set')), 'offers another copy');
  await page.click('#add-set'); await page.waitForSelector('.detail');
  check(/Parts from this set \(18\)/.test(await page.textContent('main')), 'second copy doubles parts');
  check((await page.textContent('.stepper strong')) === '2', 'copies = 2');

  // Parts list
  await page.click('#tabs a[href="#parts"]');
  check((await page.textContent('#parts-title')) === "418 parts", 'parts total ' + await page.textContent('#parts-title'));
  await page.fill('#q', 'red');
  check((await page.$$('#parts-list .row')).length === 1, 'search by color');
  await page.fill('#q', '');
  await page.selectOption('#loc-filter', { label: 'Garage shelf' });
  check((await page.textContent('#parts-title')) === '18 of 418 parts', 'location filter');
  await page.selectOption('#loc-filter', '');
  await page.screenshot({ path: out + '/04-parts.png' });

  // Backup download
  await page.click('#tabs a[href="#settings"]');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#backup')]);
  const backupPath = out + '/backup.json'; await dl.saveAs(backupPath);
  const backup = JSON.parse(fs.readFileSync(backupPath, 'utf8'));
  check(backup.holdings.length === 3 && backup.sets[0].copies === 2 && !JSON.stringify(backup).includes('goodkey'), 'backup has data and no API key');

  // Delete set, keep parts
  await page.click('#tabs a[href="#sets"]'); await page.click('.card');
  await page.click('#delete-set'); await page.click('#d-keep');
  await page.waitForSelector('#lookup-form');
  await page.click('#tabs a[href="#parts"]');
  check((await page.textContent('#parts-title')) === "418 parts" && !(await page.isVisible('text=Set 6080-1')), 'parts kept as loose');

  // Reload persists; restore backup
  await page.reload();
  check((await page.textContent('#parts-title')) === "418 parts", 'persists after reload');
  await page.click('#tabs a[href="#settings"]');
  await page.setInputFiles('#restore', backupPath);
  await page.click('#rs-ok');
  await page.waitForFunction(() => /restored/.test(document.getElementById('toast').textContent));
  await page.click('#tabs a[href="#sets"]');
  await page.waitForSelector('#lookup-form');
  check((await page.$$('.card')).length === 1, 'restore brings set back: ' + (await page.$$('.card')).length + ' / toast ' + await page.textContent('#toast'));

  // Add part: name and picture from your own collection
  await page.click('#tabs a[href="#parts"]');
  await page.click('#add-part');
  await page.fill('#f-number', '3001');
  await page.waitForFunction(() => /from your collection/.test(document.querySelector('#f-status').textContent));
  check((await page.inputValue('#f-name')) === 'Brick 2 x 4' && await page.isVisible('#f-img'), 'auto-fill from collection');
  // ...then from Rebrickable, replacing the name it filled in
  await page.fill('#f-number', '3069b');
  await page.waitForFunction(() => /from Rebrickable/.test(document.querySelector('#f-status').textContent));
  check((await page.inputValue('#f-name')) === 'Tile 1 x 2 with Groove', 'auto-fill from Rebrickable');
  await page.waitForFunction(() => /comes in 1 color/.test(document.querySelector('#f-color-hint').textContent));
  check((await page.$$eval('#color-list option', o => o.map(x => x.value))).join() === 'Green', 'color list narrowed to the part\'s colors');
  await page.fill('#f-color', 'Grene');
  await page.click('#part-form button[type=submit]');
  check(/isn't one of Rebrickable's colors/.test(await page.textContent('#f-error')), 'made-up color refused');
  await page.fill('#f-color', 'green');
  await page.waitForSelector('#f-swatch .swatch');
  check(true, 'color swatch shows for a known color');
  await page.waitForFunction(() => /3069b-green/.test(document.querySelector('#f-img').src));
  check(true, 'picture switches to the chosen color');
  await page.click('#part-form button[type=submit]');
  await page.fill('#q', 'groove');
  const grooveRow = await page.textContent('#parts-list .row');
  check(/3069b-green/.test(await page.getAttribute('#parts-list .row img.thumb', 'src')), 'saved part keeps the color picture');
  check(/3069b · Green/.test(grooveRow) && await page.isVisible('#parts-list .row img.thumb') && await page.isVisible('#parts-list .row .swatch'),
    'saved part has Rebrickable color name, swatch, picture: ' + grooveRow);
  await page.fill('#q', '');
  // A part added before color pictures existed gets fixed when opened
  await page.evaluate(() => { const h = Store.addHolding({ partNumber: '3001', partName: 'Brick 2 x 4', colorID: 2, colorName: 'Green', colorRGB: '237841', imageURL: 'https://cdn.rebrickable.com/media/x.png', quantity: 1 }); window.__old = h.id; });
  await page.evaluate(() => document.querySelector('#parts-list .row[data-id="' + window.__old + '"]').click());
  await page.waitForFunction(() => Store.data.holdings.find(h => h.id === window.__old).imageURL.includes('3001-green'));
  check(true, 'old part picture fixed on open');
  await page.click('#f-cancel');
  await page.evaluate(() => Store.deleteHolding(window.__old));
  // A color Rebrickable has no picture for says so
  await page.click('#add-part');
  await page.fill('#f-number', '3069b');
  await page.waitForFunction(() => /from Rebrickable|collection/.test(document.querySelector('#f-status').textContent));
  await page.fill('#f-color', 'Red');
  await page.waitForFunction(() => /no picture of this part in Red/.test(document.querySelector('#f-status').textContent));
  check(true, 'missing color picture explained');
  await page.click('#f-cancel');

  // Unknown number: says so, keeps what you typed
  await page.click('#add-part');
  await page.fill('#f-name', 'My odd piece');
  await page.fill('#f-number', 'nope');
  await page.waitForFunction(() => /no part nope/.test(document.querySelector('#f-status').textContent));
  check((await page.inputValue('#f-name')) === 'My odd piece', 'unknown part keeps typed name');
  await page.click('#f-cancel');

  // Move a whole set's parts to a location
  await page.click('#tabs a[href="#sets"]'); await page.click('.card');
  await page.selectOption('#move-loc', { label: 'Bin 1' });
  await page.click('#move-btn');
  await page.click('#tabs a[href="#parts"]');
  await page.selectOption('#loc-filter', { label: 'Bin 1' });
  check(/^418 of/.test(await page.textContent('#parts-title')), 'set parts moved to Bin 1: ' + await page.textContent('#parts-title'));
  await page.selectOption('#loc-filter', '');

  // A set with no spares says so
  await page.click('#tabs a[href="#sets"]');
  await page.fill('#set-number', '40866'); await page.click('#lookup-btn');
  await page.waitForSelector('#add-set');
  check(/no spare parts/.test(await page.textContent('.preview')) && !(await page.$('#spares')), 'no-spares message: ' + await page.textContent('.preview') + ' spares el: ' + !!(await page.$('#spares')));

  // Narrow screen
  await page.setViewportSize({ width: 390, height: 844 });
  await page.click('#tabs a[href="#parts"]');
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  check(!overflow, 'no horizontal overflow at 390px');
  await page.screenshot({ path: out + '/05-narrow.png' });

  // Dark mode
  await page.emulateMedia({ colorScheme: 'dark' }); await page.setViewportSize({ width: 1280, height: 900 });
  await page.screenshot({ path: out + '/06-dark.png' });

  check(errors.length === 0, 'no JS errors ' + JSON.stringify(errors));
  check(calls.some(c => c.includes('inc_minifig_parts=1') && c.includes('page_size=1000')), 'parts request params');
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
