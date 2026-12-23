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
  check(await page.isChecked('input[name=mode][value=complete]'), 'new sets default to complete');
  await page.check('input[name=mode][value=parted]');
  await page.selectOption('#bin', { label: 'Garage shelf' });
  await page.screenshot({ path: out + '/02-lookup.png' });
  await page.click('#add-set');
  await page.waitForSelector('.detail');
  check(/Parts from this set \(9\)/.test(await page.textContent('main')) && /Parted out/.test(await page.textContent('.status-box')), 'set detail: 9 parts, parted out');
  await page.screenshot({ path: out + '/03-detail.png', fullPage: true });

  // Second copy
  await page.click('a[href="#sets"]');
  await page.fill('#set-number', '6080-1'); await page.click('#lookup-btn');
  await page.waitForSelector('#add-set');
  check(/Add another copy/.test(await page.textContent('#add-set')) && (await page.inputValue('#bin')) !== '', 'offers another copy, into a bin');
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
  check((await page.$$eval('#color-grid [data-color]', o => o.map(x => x.dataset.color))).join() === ',Green', 'color list narrowed to the part\'s colors');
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
  await page.evaluate(() => document.querySelector('#parts-list .row[data-id="3001|2"]').click());
  await page.evaluate(() => document.querySelector('#part-places .row[data-id="' + window.__old + '"]').click());
  await page.waitForFunction(() => Store.data.holdings.find(h => h.id === window.__old).imageURL.includes('3001-green'));
  check(true, 'old part picture fixed on open');
  await page.click('#f-cancel');
  await page.click('#p-close');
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
  await page.click('#part-out');
  await page.selectOption('#po-bin', { label: 'Bin 1' });
  await page.click('#po-ok');
  await page.click('#tabs a[href="#parts"]');
  await page.selectOption('#loc-filter', { label: 'Bin 1' });
  check(/^418 of/.test(await page.textContent('#parts-title')), 'set parts moved to Bin 1: ' + await page.textContent('#parts-title'));
  await page.selectOption('#loc-filter', '');

  // A set with no spares says so
  await page.click('#tabs a[href="#sets"]');
  await page.fill('#set-number', '40866'); await page.click('#lookup-btn');
  await page.waitForSelector('#add-set');
  check(/no spare parts/.test(await page.textContent('.preview')) && !(await page.$('#spares')), 'no-spares message: ' + await page.textContent('.preview') + ' spares el: ' + !!(await page.$('#spares')));

  // Keep it complete, kept on the garage shelf
  await page.check('input[name=mode][value=complete]');
  await page.selectOption('#shelf', { label: 'Garage shelf' });
  await page.click('#add-set'); await page.waitForSelector('.detail');
  check(/Complete/.test(await page.textContent('.status-box')) && (await page.$eval('#shelf', e => e.selectedOptions[0].textContent)) === 'Garage shelf',
    'complete set kept on the garage shelf');

  // One line per part and color, with a breakdown: 1 with no location + 3 inside the complete set
  await page.click('#tabs a[href="#parts"]');
  await page.fill('#q', 'groove');
  check((await page.$$('#parts-list .row')).length === 1 && (await page.textContent('#parts-list .row .qty')) === '4', 'one line, 4 in total');
  check(/In set 40866-1/.test(await page.textContent('#parts-list .row')), 'line shows it is inside a set');
  await page.click('#parts-list .row');
  check((await page.$$('#part-places .row')).length === 2 && /3 inside complete sets/.test(await page.textContent('#dialog-body')),
    'breakdown: two places, split line: ' + await page.textContent('#dialog-body .muted'));
  await page.screenshot({ path: out + '/07-breakdown.png' });
  // A piece inside a complete set can't be moved to a bin from here
  await page.click('#part-places .row:has-text("In set 40866-1")');
  check(!(await page.$('#f-loc')) && /part the set out/.test(await page.textContent('#dialog-body')), 'set pieces point to the set page to move them');
  await page.click('#f-cancel');
  check(await page.isVisible('#part-places'), 'cancel goes back to the breakdown');
  // Add more of the same part to Bin 1, then more again: the second time adds to the first
  await page.click('#p-add');
  check((await page.inputValue('#f-number')) === '3069b' && (await page.inputValue('#f-color')) === 'Green', 'add more is pre-filled');
  await page.fill('#f-qty', '5'); await page.selectOption('#f-loc', { label: 'Bin 1' });
  await page.click('#part-form button[type=submit]');
  await page.waitForSelector('#part-places');
  check((await page.$$('#part-places .row')).length === 3 && /9 pieces/.test(await page.textContent('#dialog-body .big')), 'third place added, 9 in total');
  await page.click('#p-add');
  await page.fill('#f-qty', '2'); await page.selectOption('#f-loc', { label: 'Bin 1' });
  await page.click('#part-form button[type=submit]');
  await page.waitForSelector('#part-places');
  check((await page.$$('#part-places .row')).length === 3 && /Added 2 to the 5 already in Bin 1/.test(await page.textContent('#toast')),
    'same part in the same bin adds to it: ' + await page.textContent('#toast'));
  await page.click('#p-close');
  // Where filter: inside complete sets / one bin
  await page.selectOption('#loc-filter', 'sets');
  check((await page.textContent('#parts-list .row .qty')).startsWith('3') && /of 11/.test(await page.textContent('#parts-list .row .qty')),
    'inside-sets filter shows 3 of 11: ' + await page.textContent('#parts-list .row .qty'));
  await page.selectOption('#loc-filter', ''); await page.fill('#q', '');

  // Part the set out, then mark it complete again
  await page.click('#tabs a[href="#sets"]'); await page.click('.card:has-text("Small Set")');
  await page.click('#part-out'); await page.selectOption('#po-bin', { label: 'Bin 1' }); await page.click('#po-ok');
  check(/Parted out/.test(await page.textContent('.status-box')) && /in Bin 1/.test(await page.textContent('.status-box')), 'set parted out into Bin 1');
  await page.click('#rebuild'); await page.click('#rb-ok');
  check(/Complete/.test(await page.textContent('.status-box')), 'set complete again');
  await page.click('#tabs a[href="#parts"]'); await page.fill('#q', 'groove'); await page.click('#parts-list .row');
  check(/3 inside complete sets/.test(await page.textContent('#dialog-body')), 'pieces back inside the set');
  await page.click('#p-close'); await page.fill('#q', '');

  // What goes in a bin: shown on the location and in the Where filter
  await page.click('#tabs a[href="#locations"]');
  await page.click('#loc-list .row:has-text("Bin 1") [data-edit]');
  await page.fill('#l-purpose', 'City pieces'); await page.click('#l-form button[type=submit]');
  check(/City pieces/.test(await page.textContent('#loc-list')), 'bin shows what goes in it');
  check(!(await page.$('#l-theme')), 'no Rebrickable theme on bins');
  await page.click('#tabs a[href="#parts"]');
  await page.waitForSelector('#loc-filter');
  const opts = await page.$$eval('#loc-filter option', o => o.map(x => x.textContent));
  check(opts.includes('Bin 1 · City pieces'), 'Where filter shows it: ' + JSON.stringify(opts));
  await page.screenshot({ path: out + '/08-parts-grouped.png' });

  // Collections saved before sets had a status still open: a set with parts in a bin counts as parted out
  await page.evaluate(() => localStorage.setItem('brickcatalog.v1', JSON.stringify({ version: 1, locations: [{ id: 'L1', name: 'Old bin' }],
    sets: [{ id: 'S1', setNumber: '1-1', name: 'Parted', copies: 1 }, { id: 'S2', setNumber: '2-1', name: 'Boxed', copies: 1 }],
    holdings: [{ id: 'H1', partNumber: '3001', partName: 'Brick', colorID: 5, colorName: 'Red', quantity: 2, source: '1-1', locationID: 'L1' },
      { id: 'H2', partNumber: '3001', partName: 'Brick', colorID: 5, colorName: 'Red', quantity: 3, source: '2-1', locationID: null }] })));
  await page.reload();
  check(await page.evaluate(() => Store.data.sets.map(s => s.status).join()) === 'parted,complete', 'old sets get a status');
  check((await page.textContent('#parts-list .row .qty')) === '5' && /Old bin/.test(await page.textContent('#parts-list .row')) &&
    /In set 2-1/.test(await page.textContent('#parts-list .row')), 'old data shows as one line with both places');

  // Layout previews (layout-a/b/c.html): same collection, different look
  const layoutURL = k => 'file://' + path.resolve(__dirname, '..', 'layout-' + k + '.html');
  for (const k of ['a', 'b', 'c', 'd']) {
    await page.goto(layoutURL(k) + '#parts');
    await page.waitForSelector('#parts-list .row');
    check(/Layout preview/.test(await page.textContent('#preview-bar')), k + ': preview banner');
    check((await page.$$('#parts-list .row')).length === 1 && /5/.test(await page.textContent('#parts-list .row')), k + ': part with its total');
    if (k === 'a') {
      check(/Old bin/.test(await page.textContent('#side-bins')), 'a: bins in the sidebar');
      check(await page.isVisible('#dock #part-places'), 'a: breakdown docked beside the list');
      check((await page.$$('#dock #part-places .row')).length === 2, 'a: dock lists both places');
      await page.click('#chips [data-filter="sets"]');
      check((await page.textContent('#parts-title')) === '3 of 5 parts', 'a: chip filters to complete sets');
      await page.click('#chips [data-filter=""]');
    }
    if (k === 'd') {
      check(await page.isVisible('#dock #part-places') && /Old bin/.test(await page.textContent('#side-bins')), 'd: side panels from A');
      check(/Pieces\s*5/.test(await page.textContent('#stats')) && /Old bin\s*2/.test(await page.textContent('#bin-strip')) && !(await page.$('#chips')), 'd: overview from C, no chips');
      check(/40% of all pieces/.test(await page.textContent('#bin-strip .bincard')) && await page.$eval('#bin-strip .fill span', e => e.style.width) === '40%',
        'd: bin card shows its share of the whole collection (2 of 5)');
      check((await page.$$eval('#dock .share', e => e.map(x => x.textContent))).join() === '60% of this part,40% of this part', 'd: a part\'s places show their share of that part');
      check(await page.evaluate(() => [percent(0, 5), percent(1, 900), percent(899, 900), percent(5, 5), percent(0, 0)].join()) === '0%,under 1%,99%,100%,0%', 'percents never round to nothing or everything');
      await page.click('#stats [data-filter="sets"]');
      check((await page.textContent('#parts-title')) === '3 of 5 parts', 'd: total filters to complete sets');
      await page.click('#stats [aria-pressed="true"]');
      check((await page.textContent('#parts-title')) === '5 parts', 'd: clicking it again shows everything');
      await page.click('#bin-strip .bincard');
      check((await page.textContent('#parts-title')) === '2 of 5 parts', 'd: bin card filters');
      await page.click('#stats [data-filter=""]');
      check((await page.textContent('#parts-title')) === '5 parts', 'd: Pieces shows everything');
    }
    if (k === 'b') {
      check((await page.$$('#bin-strip .tray')).length >= 3, 'b: bins shown as trays');
      await page.click('#bin-strip [data-filter="sets"]');
      check((await page.textContent('#parts-title')) === '3 of 5 parts', 'b: tray filters');
      await page.click('#bin-strip [data-filter=""]');
      await page.click('#parts-list .row');
      check(await page.isVisible('dialog #part-places'), 'b: tile opens the breakdown');
      await page.click('#p-close');
    }
    if (k === 'c') {
      check(/Inside complete sets\s*3/.test(await page.textContent('#stats')), 'c: totals strip');
      check(/Set 2-1 · complete 3/.test(await page.textContent('#parts-list')), 'c: where-chips with counts');
      await page.click('#bin-strip .bincard');
      check((await page.textContent('#parts-title')) === '2 of 5 parts', 'c: bin card filters');
      await page.click('#parts-list .row');
      check(await page.isVisible('dialog #part-places'), 'c: row opens the breakdown');
      await page.click('#p-close');
    }
    await page.click('#tabs a[href="#sets"]');
    check(!!(await page.waitForSelector('text=2 sets in the collection', { timeout: 5000 }).catch(() => null)), k + ': sets screen works');
    await page.screenshot({ path: out + '/09-layout-' + k + '.png' });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.click('#tabs a[href="#parts"]');
    check(!(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)), k + ': no horizontal overflow at 390px');
    await page.setViewportSize({ width: 1280, height: 900 });
  }
  await page.goto(indexURL + '#parts');
  await page.waitForSelector('#parts-list .row');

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
