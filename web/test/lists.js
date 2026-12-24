// Test of build lists, with Rebrickable mocked.
// Run: node web/test/lists.js [folder for screenshots]   (needs the playwright package)
const { chromium } = require('playwright');
const path = require('path'), fs = require('fs');
const out = process.argv[2] || require('os').tmpdir();
const check = (ok, msg) => { console.log((ok ? 'ok: ' : 'FAIL: ') + msg); if (!ok) process.exitCode = 1; };
const C = { Black: [0, '05131D'], Red: [4, 'C91A09'], Blue: [1, '0055BF'], 'Light Bluish Gray': [71, 'A0A5A9'] };
const NAMES = { '3673': 'Pin', '3001': 'Brick 2 x 4', '3023': 'Plate 1 x 2', '3040a': 'Slope 45' };
const part = (n, c, q, more) => Object.assign({ partNumber: n, partName: NAMES[n], colorID: C[c][0], colorName: c, colorRGB: C[c][1], quantity: q }, more);
const h = (id, n, c, q, more) => part(n, c, q, Object.assign({ id, source: 'loose' }, more));
// Black pins: 8 in Bin 1, 4 in Bin 4, 3 not located (a set in pieces needs 15), 2 inside a complete set. The plan's example.
const DATA = { locations: [{ id: 'A', name: 'Bin 1' }, { id: 'B', name: 'Bin 4' }],
  sets: [{ id: 'S', setNumber: '9-1', name: 'Boxed', status: 'complete' }, { id: 'P', setNumber: '5-1', name: 'Mixed', status: 'parted' }],
  needs: [part('3673', 'Black', 15, { id: 'n1', setID: 'P' })],
  holdings: [h('1', '3673', 'Black', 8, { locationID: 'A' }), h('2', '3673', 'Black', 4, { locationID: 'B' }), h('3', '3673', 'Black', 2, { source: '9-1' }),
    h('4', '3001', 'Red', 5, { locationID: 'A' }), h('5', '3040a', 'Red', 2, { locationID: 'A' })] };
const row = (n, c, q, spare) => ({ part: { part_num: n, name: NAMES[n], part_img_url: '' }, color: { id: C[c][0], name: c, rgb: C[c][1] }, quantity: q, is_spare: !!spare });

(async () => {
  const browser = await chromium.launch(), errors = [];
  const open = async viewport => {
    const page = await (await browser.newContext({ viewport })).newPage();
    page.setDefaultTimeout(8000);
    page.on('pageerror', e => errors.push(e.message));
    await page.route('https://fonts.*/**', r => r.abort());
    await page.route('https://rebrickable.com/api/**', async route => {
      const u = new URL(route.request().url()), p = u.pathname;
      const json = (b, status) => route.fulfill({ status: status || 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify(b) }).catch(() => {});
      if (p.endsWith('/lego/colors/')) return json({ next: null, results: Object.keys(C).map(n => ({ id: C[n][0], name: n, rgb: C[n][1] })).concat([{ id: -1, name: '[Unknown]', rgb: '' }, { id: 9999, name: '[Any Color]', rgb: '05131D' }]) });
      if (p.endsWith('/sets/31313-1/')) return json({ set_num: '31313-1', name: 'Robot <EV3>', year: 2013, theme_id: 1, num_parts: 26, set_img_url: '' });
      if (p.endsWith('/sets/31313-1/parts/')) return json({ next: null, results: [row('3673', 'Black', 20), row('3673', 'Black', 1, true), row('3001', 'Blue', 6)] });
      const pic = (c) => 'data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 60"><rect x="10" y="15" width="60" height="35" fill="${c}"/></svg>`);
      const extra = p.match(/\/sets\/50(\d)-1\/(parts\/)?$/);
      if (extra) return json(extra[2] ? { next: null, results: [row('3023', 'Red', 1)] } : { set_num: `50${extra[1]}-1`, name: 'Extra ' + extra[1], year: 2000, num_parts: 1, set_img_url: pic(['tomato', 'gold', 'teal', 'navy', 'plum', 'gray'][extra[1]]) });
      if (p.endsWith('/sets/77-1/')) { await new Promise(r => setTimeout(r, 700)); return json({ set_num: '77-1', name: 'Slow', year: 2013, num_parts: 1 }); }
      if (p.endsWith('/sets/77-1/parts/')) return json({ next: null, results: [row('3001', 'Red', 1)] });
      if (p.endsWith('/parts/3001/colors/')) return json({ next: null, results: [{ color_id: 4 }, { color_id: 1 }] });
      if (p.endsWith('/lego/parts/') && u.searchParams.get('part_nums')) return json({ next: null, results: u.searchParams.get('part_nums').split(',').filter(n => NAMES[n]).map(n => ({ part_num: n, name: NAMES[n], part_img_url: '' })) });
      if (p.endsWith('/lego/parts/')) return json({ count: 1, next: null, results: [{ part_num: '3001', name: 'Brick 2 x 4', part_img_url: '' }] });
      return json({}, 404);
    });
    await page.goto('file://' + path.resolve(__dirname, '..', 'index.html'));
    await page.evaluate(d => { Store.setSetting('apiKey', 'k'); Store.importJSON(d); }, JSON.stringify(DATA));
    await page.click('#tabs a[href="#lists"]');
    return page;
  };
  const page = await open({ width: 1280, height: 900 });
  const text = s => page.textContent(s);
  const tiles = () => page.$$eval('#list-stats .value', v => v.map(x => x.textContent).join());
  const owned = () => page.evaluate(() => Store.entries().reduce((s, x) => s + x.quantity, 0));
  const total = await owned();

  // A list from a set
  await page.click('#new-list'); check(await page.isVisible('#nl-number') && !(await page.isVisible('#nl-file')), 'asks only for what the choice needs'); await page.fill('#nl-number', '404'); await page.click('#nl-ok');
  await page.waitForFunction(() => /no set 404-1/.test(document.querySelector('#nl-status').textContent));
  check(true, 'an unknown set is explained');
  await page.fill('#nl-number', '77'); await page.click('#nl-ok'); await page.click('#nl-cancel'); await page.waitForTimeout(1000);
  check(await page.evaluate(() => Store.data.lists.length) === 0, 'cancelled while it was loading: nothing is added');
  await page.click('#new-list'); await page.fill('#nl-name', 'My robot'); await page.fill('#nl-number', '77'); await page.click('#nl-ok'); await page.waitForSelector('#ps-ok');
  check(/Slow/.test(await text('#ps-facts')) && await page.evaluate(() => Store.data.lists.length) === 0, 'a set is shown before anything is added');
  await page.click('#ps-back'); check(await page.inputValue('#nl-name') === 'My robot' && await page.inputValue('#nl-number') === '77-1', 'wrong number: back to the form, still filled in');
  await page.fill('#nl-name', ''); await page.fill('#nl-number', '31313'); await page.click('#nl-ok'); await page.waitForSelector('#ps-ok');
  check(/Robot <EV3>31313-1 · 2013/.test(await text('#ps-facts')) && /26 pieces of 2 kinds\. You have 15 of them/.test(await text('#ps-facts')), 'the summary: ' + await text('#ps-facts'));
  await page.click('#ps-ok');
  await page.waitForSelector('#want-list');
  check(await text('h1') === 'Robot <EV3>' && await tiles() === '26,12,3,2,11', "the plan's example, 20 pins and 6 bricks: needed, bins, not located, in sets, to buy: " + await tiles());
  const pins = await text('#want-list .row:has-text("Pin")');
  check(/Bin 1 8/.test(pins) && /Bin 4 4/.test(pins) && /Not located 3/.test(pins) && /5 to buy/.test(pins) && /15 of 20/.test(pins) && /2 more inside complete sets/.test(pins), 'pins: ' + pins);
  check(/Similar: 5 Red/.test(await text('#want-list .row:has-text("Brick")')), 'bricks in another color are only mentioned');
  check(await owned() === total, 'nothing on a list counts as owned');
  await page.screenshot({ path: out + '/60-list.png', fullPage: true });
  await page.check('#l-sets'); check(await tiles() === '26,12,3,2,9', 'with complete sets, 2 fewer to buy: ' + await tiles());
  await page.check('#l-any'); check(await tiles() === '26,17,3,2,4', 'any color: 5 red bricks stand in: ' + await tiles());
  await page.uncheck('#l-sets'); await page.uncheck('#l-any');
  await page.click('#more'); check(await tiles() === '52,12,3,2,37', 'two of them need twice as much: ' + await tiles());
  await page.click('#less');
  await page.click('#list-stats [data-show="unlocated"]');
  check((await page.$$('#want-list .row')).length === 1 && await page.getAttribute('#list-stats [data-show=""][aria-pressed="true"]', 'aria-pressed') === 'true', 'a total narrows the list');
  await page.click('#list-stats [aria-pressed="true"]'); check((await page.$$('#want-list .row')).length === 2, 'and again shows everything');

  // Buying some
  await page.click('#want-list .row:has-text("Brick")'); await page.screenshot({ path: out + '/61-part.png' });
  await page.click('#w-got');
  check(await page.inputValue('#f-color') === 'Blue' && await page.inputValue('#f-number') === '3001', '"I got some" fills in the part');
  await page.fill('#f-qty', '4'); await page.selectOption('#f-loc', 'A'); await page.click('#part-form [type=submit]');
  await page.waitForSelector('#w-close'); check(/2 to buy/.test(await text('#dialog-body .big')), 'and fewer are left to buy');
  await page.fill('#w-each', '3'); await page.click('#w-edit [type=submit]');
  check(await tiles() === '23,15,3,2,5', 'needing fewer: ' + await tiles());

  // Parts picked one by one
  await page.click('#tabs a[href="#lists"]'); await page.click('#new-list'); await page.check('[value=parts]');
  await page.click('#nl-ok'); check(/Give the list a name/.test(await text('#nl-status')), 'a list of picked parts needs a name');
  await page.fill('#nl-name', 'Wishes'); await page.click('#nl-ok');
  check(!(await page.isVisible('#w-n')), 'color and count wait until a part is picked');
  const pick = async (color, n) => {
    await page.fill('#find-q', '3001'); await page.press('#find-q', 'Enter'); await page.click('.find-row');
    await page.waitForFunction(() => document.querySelectorAll('#color-grid button').length === 3);
    await page.click(`#color-grid button:has-text("${color}")`); await page.fill('#w-n', String(n)); await page.click('#w-form [type=submit]');
  };
  await pick('Red', 4); check(/4 × Brick 2 x 4, Red/.test(await text('.added')), 'says what was added');
  await page.screenshot({ path: out + '/62-pick.png' });
  await pick('Any color', 6); await pick('Red', 1); await page.click('#w-done');
  check(await tiles().then(t => t.split(',').filter((x, i) => i !== 3).join()) === '11,9,0,2', 'red first, then any color takes what is left (4 blue): ' + await tiles());
  check(/Another list is counting/.test(await text('#list-clash')) && /Robot <EV3>/.test(await text('#want-list')), 'says when two lists count on the same pieces');
  const wish = await page.evaluate(() => location.hash);

  // Everything to buy: no piece used twice
  await page.click('#tabs a[href="#lists"]'); await page.waitForSelector('.card'); check((await page.$$('.card')).length === 2, 'both lists are shown');
  await page.screenshot({ path: out + '/63-lists.png' });
  await page.click('#lists-all');
  // Pins: 5. Bricks: 14 wanted (3 blue, 5 red, 6 any), 9 owned.
  check(/^10 pieces/.test(await text('#buy-sum')), 'together they need: ' + await text('#buy-sum'));
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#l-file')]);
  const csv = fs.readFileSync(await dl.path(), 'utf8');
  check(csv === 'Part,Color,Quantity\n3001,9999,5\n3673,0,5\n' && /\.csv$/.test(dl.suggestedFilename()), 'the file to buy from: ' + JSON.stringify(csv));

  // A parts file
  const file = async (name, body) => { await page.click('#tabs a[href="#lists"]'); await page.click('#new-list'); await page.check('[value=file]'); await page.setInputFiles('#nl-file', { name, mimeType: 'text/csv', buffer: Buffer.from(body) }); await page.click('#nl-ok'); };
  await file('Castle MOC.csv', '\uFEFFPart,Color,Quantity,Is Spare\r\n3001,4,2,False\r\n3001,4,3,False\r\n3023,71,7,False\r\n3023,71,1,True\r\nzz99,0,1,False\r\n3001,555,2,False\r\n3001,4,,False\r\n"3040a","Red","2",\r\n');
  await page.waitForSelector('#rf-ok');
  const review = await text('#dialog-body');
  check(/15 pieces of 4 kinds/.test(review) && /1 spare piece left out/.test(review) && /doesn't know this part number.*zz99/.test(review) && (await page.$$('#rf-bad li')).length === 2 && /Row 7 .*no color “555”/.test(review), 'the file is checked first: ' + review);
  await page.screenshot({ path: out + '/64-file.png' });
  check(await page.evaluate(() => Store.data.lists.length) === 2, 'nothing is saved before you agree');
  await page.click('#rf-ok'); await page.waitForSelector('#want-list');
  check(await text('h1') === 'Castle MOC' && /Plate 1 x 2/.test(await text('#want-list')), 'named after the file, with part names');
  await file('b.csv', csv); await page.click('#rf-ok'); await page.waitForSelector('#want-list');
  check(/Any color/.test(await text('#want-list')) && /^10,/.test(await tiles()), 'its own file can be read back');
  for (const [body, want] of [['<INVENTORY></INVENTORY>', /XML/], ['Name;Size\na;b', /names the columns/], ['', /names the columns/], ['Part,Color,Quantity\n', /no parts/]]) {
    await file('x.csv', body); await page.waitForSelector('#nl-status.error'); check(want.test(await text('#nl-status')), 'explains: ' + await text('#nl-status')); await page.click('#nl-cancel');
  }
  const tricky = await page.evaluate(() => [Rebrickable.parsePartsFile('BLItemNo\tBLColorId\tColorName\tQty\n3001\t5\tRed\t2', [{ id: 4, name: 'Red', rgb: '' }]), Rebrickable.parsePartsFile('3001,4,2\n3001,,1', [{ id: 4, name: 'Red', rgb: '' }])].map(r => r.lines.map(l => l.partNumber + l.colorID + 'x' + l.quantity).join()).join('|'));
  check(tricky === '30014x2|30014x2,3001-1x1', 'tabs, color names, and no first row: ' + tricky);

  // Keeping, editing, deleting
  await page.evaluate(w => { location.hash = w; }, wish); await page.click('#l-edit'); await page.fill('#le-name', 'Wish <b>'); await page.fill('#le-notes', 'For Friday'); await page.click('#le-form [type=submit]');
  check(await text('h1') === 'Wish <b>' && /For Friday/.test(await text('#main')), 'name and notes');
  const before = await page.evaluate(() => JSON.stringify([Store.data.lists, Store.data.wants.map(w => Object.entries(w).sort())]));
  await page.evaluate(() => Store.importJSON(Store.exportJSON()));
  check(await page.evaluate(() => JSON.stringify([Store.data.lists, Store.data.wants.map(w => Object.entries(w).sort())])) === before, 'a backup has the lists');
  await page.reload(); check(await text('h1') === 'Wish <b>', 'still there after a reload');
  await page.click('#want-list .row'); await page.click('#w-remove'); check((await page.$$('#want-list .row')).length === 1, 'a part comes off');
  await page.click('#l-edit'); await page.click('#le-delete'); await page.click('#cf-ok');
  check(await page.evaluate(w => !Store.data.wants.some(x => '#list-' + x.listID === w) && location.hash === '#lists', wish), 'a deleted list takes its parts along');
  await page.evaluate(() => { location.hash = 'list-gone'; }); check(/List not found/.test(await text('#main')), 'a list that is gone');
  // From "Can I build it?"
  await page.click('#tabs a[href="#build"]'); await page.fill('#build-number', '31313'); await page.click('#build-btn'); await page.click('#build-save');
  await page.waitForSelector('#want-list'); check(await text('h1') === 'Robot <EV3>', 'a checked set can be saved as a list');

  // Several sets in one list
  const setCount = () => page.$$eval('#list-sets li', v => v.length);
  await page.click('#tabs a[href="#lists"]'); await page.click('#new-list'); await page.fill('#nl-name', 'Many sets'); await page.fill('#nl-number', '500'); await page.click('#nl-ok'); await page.click('#ps-ok'); await page.waitForSelector('#want-list');
  check((await page.$$('.collage.n1 img')).length === 1 && (await setCount()) === 1, 'one set: its own picture, and its name');
  const addSet = async n => { await page.click('#l-add'); await page.fill('#nl-number', n); await page.click('#nl-ok'); await page.click('#ps-ok'); await page.waitForFunction(() => !document.querySelector('#dialog').open); };
  for (const [n, count] of [['501', 2], ['502', 3], ['502', 3], ['503', 4], ['504', 5]]) {
    await addSet(n); check((await page.$$(`.collage.n${count} img`)).length === count, `with set ${n}: ${count} pictures`);
    if (count > 1) await (await page.$('.detail')).screenshot({ path: `${out}/66-collage-${n}.png` });
  }
  check((await setCount()) === 5 && /×2/.test(await text('[data-edit-set="502-1"]')) && /^6,/.test(await tiles()), 'every set is named, and their parts are pooled: ' + await text('#list-sets'));
  await page.reload(); check((await setCount()) === 5, 'kept after a reload');
  // A set's picture opens a pop-up to edit it
  const thumb = k => `[data-edit-set="${k}-1"]`, pen = k => page.$eval(thumb(k) + ' .set-pen', e => getComputedStyle(e).opacity);
  check(!/Extra/.test(await page.$eval('#main', m => m.innerText)), 'the page itself shows only the pictures of the sets');
  check(!(await page.$('#main [id=l-delete], #main [id=l-file], #main [id=l-picture]')), 'and only Add parts and Edit');
  await page.mouse.move(5, 5); await page.waitForTimeout(200); const away = await pen('502'); await page.hover(thumb('502')); await page.waitForTimeout(250);
  check(away === '0' && await pen('502') === '1' && await pen('501') === '0' && !(await page.isVisible('#es-form')), 'pointing at a picture grays it out with a pencil, and opens nothing');
  await page.screenshot({ path: out + '/75-pen.png' });
  const setTo = async (k, by) => { await page.click(thumb(k)); for (let i = 0; i < Math.abs(by); i++) await page.click(by > 0 ? '#es-more' : '#es-less'); };
  await setTo('502', 2); await page.fill('#es-notes', 'Only the <roof>');
  check(/Extra 2502-1/.test(await text('#dialog-body')) && await text('#es-n') === '4' && /^6,/.test(await tiles()), 'the pop-up names the set, and changes nothing yet');
  await page.screenshot({ path: out + '/75-set.png' });
  await page.click('#es-remove'); await page.click('#rs-cancel'); check(await text('#es-n') === '4' && await page.inputValue('#es-notes') === 'Only the <roof>', 'back from Remove, with what was typed');
  await page.click('#es-ok'); check(/^8,/.test(await tiles()) && /×4/.test(await text(thumb('502'))) && !(await page.isVisible('#es-form')), 'Save asks for two more: ' + await tiles());
  await page.click(thumb('502')); check(await page.inputValue('#es-notes') === 'Only the <roof>', 'the notes are kept'); await page.fill('#es-notes', 'x'); await page.click('#es-more'); await page.click('#es-cancel');
  check(/^8,/.test(await tiles()) && await page.evaluate(() => Store.data.listSets.filter(s => s.notes).map(s => s.name + s.notes).join()) === 'Extra 2Only the <roof>', 'Cancel changes nothing, and the notes are only for that set');
  await setTo('502', -2); await page.click('#es-ok'); check(/^6,/.test(await tiles()), 'two fewer: ' + await tiles());
  await page.click('#l-edit'); check(/Only the <roof>/.test(await text('#le-sets')), 'Edit shows the notes too'); await page.click('#le-cancel');
  await page.focus(thumb('500')); await page.keyboard.press('Enter'); check(await page.isDisabled('#es-less'), 'the last copy is only taken off with Remove'); await page.keyboard.press('Escape');
  // Taking sets off again
  await page.click('#l-add'); await page.fill('#nl-number', '501'); await page.click('#nl-ok'); await page.waitForSelector('#ps-ok');
  check(/already on the list/.test(await text('#ps-had')), 'warns when the set is already there'); await page.screenshot({ path: out + '/68-confirm.png' }); await page.click('#ps-cancel');
  await page.evaluate(() => Store.addWants(location.hash.slice(6), [{ partNumber: '3023', partName: 'Plate 1 x 2', colorID: 4, colorName: 'Red', colorRGB: '', imageURL: '', quantity: 10 }]));
  const off = async n => { await page.click(thumb(n)); await page.click('#es-remove'); await page.waitForSelector('#rs-all'); const t = await text('#rs-text'); await page.click('#rs-all'); return t; };
  await page.click(thumb('502')); await page.click('#es-remove'); await page.screenshot({ path: out + '/69-remove.png' }); await page.click('#rs-cancel'); await page.click('#es-cancel');
  check(/^16,/.test(await tiles()), 'cancelling changes nothing');
  await off('500'); const t1 = await off('502'); check(/all 2 copies, 2 pieces/.test(t1), 'every copy comes off: ' + t1);
  check(/^13,/.test(await tiles()) && (await page.$$('.collage.n3 img')).length === 3 && !(await page.$(thumb('500'))), 'a set, its parts and its picture are gone; the other parts stay');
  await page.reload(); check((await setCount()) === 3, 'and stay gone after a reload, the first set too');
  await page.evaluate(() => { const id = location.hash.slice(6); Store.setWant(id, '3023|4', 2); });
  await off('501'); await off('503'); const t2 = await off('504');
  check(/^This takes 0 pieces/.test(t2) && await page.evaluate(() => Store.data.wants.every(w => w.quantity > 0)) && !(await page.$('.collage')), 'never below nothing, after counts changed by hand: ' + t2);
  // A set from before its parts were kept: they're looked up
  await page.evaluate(() => { const id = location.hash.slice(6); Store.addWants(id, [{ partNumber: '3673', partName: 'Pin', colorID: 0, colorName: 'Black', colorRGB: '', imageURL: '', quantity: 21 }], { setNumber: '31313-1', name: 'EV3' }); Store.data.listSets.forEach(s => { if (s.setNumber === '31313-1') s.parts = ''; }); Store.addWants(id, [], { setNumber: '404-1', name: 'Gone' }); });
  const t3 = await off('31313'); check(/20 pieces/.test(t3) && await page.evaluate(() => Store.data.wants.find(w => w.listID === location.hash.slice(6) && w.partNumber === '3673').quantity) === 1, 'without its parts written down, they are looked up: ' + t3);
  await page.click(thumb('404')); await page.click('#es-remove'); await page.waitForSelector('#rs-error'); await page.click('#rs-cancel'); await page.click('#es-cancel');
  check(!!(await page.$(thumb('404'))), "and if they can't be, nothing changes");
  for (const n of ['500', '501', '502', '503', '504']) await addSet(n);
  const many = await page.evaluate(() => location.hash);
  await page.click('#tabs a[href="#lists"]'); await page.waitForSelector('.card'); check(/6 sets/.test(await text('.card:has-text("Many sets")')), 'the card says how many sets');
  await page.screenshot({ path: out + '/67-cards.png' });
  await page.evaluate(m => { location.hash = m; }, many); await page.click('#l-edit'); await page.click('#le-delete'); await page.click('#cf-ok');
  check(await page.evaluate(m => !Store.data.listSets.some(s => '#list-' + s.listID === m), many), 'they go with the list');
  // The Edit dialog
  await page.evaluate(() => {
    const line = (n, q) => ({ partNumber: n, partName: 'P' + n, colorID: 4, colorName: 'Red', colorRGB: 'C91A09', imageURL: '', quantity: q });
    const l = Store.addList({ name: 'Mix' }, [line('3023', 1)], { setNumber: '501-1', name: 'Extra 1' }); Store.addWants(l.id, [line('3023', 1)], { setNumber: '502-1', name: 'Extra 2' }); location.hash = 'list-' + l.id;
  });
  await page.waitForFunction(() => document.querySelector('h1').textContent === 'Mix'); await page.click('#l-edit');
  await page.fill('#le-name', 'Mixed'); await page.screenshot({ path: out + '/76-edit.png' });
  await page.click('#le-sets li:has-text("Extra 1") [data-copies="1"]');
  check(/^3,/.test(await tiles()) && await page.inputValue('#le-name') === 'Mixed' && await text('h1') === 'Mixed', 'Edit changes how many of a set, and keeps a name that was half typed');
  await page.click('#le-sets li:has-text("Extra 2") [data-remove-set]'); await page.click('#rs-cancel'); check((await page.$$('#le-sets li')).length === 2, 'thinking better of removing goes back to Edit');
  await page.click('#le-sets li:has-text("Extra 2") [data-remove-set]'); await page.click('#rs-all');
  check((await page.$$('#le-sets li')).length === 1 && /^2,/.test(await tiles()), 'a set comes off from Edit too');
  const [toBuy] = await Promise.all([page.waitForEvent('download'), page.click('#le-file')]);
  check(fs.readFileSync(await toBuy.path(), 'utf8') === 'Part,Color,Quantity\n3023,4,2\n', 'the file to buy from');
  await page.click('#le-picture'); await page.click('#pc-cancel'); check(await page.isVisible('#le-form'), 'and back from the pictures');
  await page.click('#le-delete'); await page.click('#cf-cancel'); check(await page.isVisible('#le-form'), 'and from deleting');
  await page.fill('#le-notes', 'dropped'); await page.click('#le-cancel'); check(!/dropped/.test(await text('#main')), 'Cancel leaves the text as it was');
  await page.click('#l-edit'); await page.click('#le-add'); check(await page.isVisible('#nl-form'), 'parts can be added from Edit'); await page.click('#nl-cancel');
  // A part taken off by hand: one more copy needs the set's parts again
  await page.evaluate(() => Store.setWant(location.hash.slice(6), '3023|4', 0)); await setTo('501', 1); await page.click('#es-ok');
  await page.waitForFunction(() => /×3/.test(document.querySelector('.set-thumb').textContent)); check(/^1,/.test(await tiles()), 'only the new copy is asked for: ' + await tiles());
  await page.click('#l-edit'); await page.click('#le-delete'); await page.click('#cf-ok');

  // Up to nine sets in the picture
  const ten = await page.evaluate(() => {
    const pic = i => 'data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 60"><rect x="8" y="12" width="64" height="38" fill="hsl(${i * 36},70%,50%)"/></svg>`);
    const l = Store.addList({ name: 'Ten' }, []), counts = [];
    location.hash = 'list-' + l.id;
    for (let i = 0; i < 10; i++) Store.addWants(l.id, [], { setNumber: 'n' + i, name: 'N' + i, imageURL: pic(i) });
    return l.id;
  });
  for (const n of [9, 8, 7, 6, 5]) {
    await page.waitForSelector('.collage.n' + n);
    const boxes = await page.$$eval('.collage img', v => { const c = v[0].parentNode.getBoundingClientRect(); return { n: v.length, area: v.reduce((s, x) => { const b = x.getBoundingClientRect(); return s + b.width * b.height; }, 0) / c.width / c.height }; });
    check(boxes.n === n && boxes.area > 0.95 && boxes.area <= 1, `${n} sets fill the picture without gaps: ${boxes.area.toFixed(2)}`);
    await (await page.$('.collage')).screenshot({ path: `${out}/70-nine-${n}.png` });
    await page.evaluate(([id, last]) => { if (last === 9) Store.removeListSet(id, 'n9', 1); Store.removeListSet(id, 'n' + (last - 1), 1); }, [ten, n]);
  }

  // A pile of pieces, for lists without sets
  await page.evaluate(() => {
    const brick = c => 'data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200" viewBox="0 0 100 100">${c === '#0055BF' ? '' : '<rect width="100" height="100" fill="#fff"/>'}<g stroke="#333" stroke-width="1" fill="${c}"><path d="M12 42 60 28 90 44 42 60Z"/><path d="M12 42V64L42 82V60Z"/><path d="M42 60 90 44V66L42 82Z"/><ellipse cx="38" cy="41" rx="8" ry="4"/><ellipse cx="62" cy="43" rx="8" ry="4"/></g></svg>`);
    const all = [['Red', 4, 'C91A09'], ['Blue', 1, '0055BF'], ['Yellow', 14, 'F2CD37'], ['White', 15, 'FFFFFF'], ['Black', 0, '05131D'], ['Green', 2, '237841']];
    window.wantsFor = (n, each) => all.slice(0, n).map(([c, id, rgb], i) => ({ partNumber: '300' + i, partName: c + ' brick', colorID: id, colorName: c, colorRGB: rgb, imageURL: brick('#' + rgb), quantity: each }));
    const l = Store.addList({ name: 'Pieces' }, wantsFor(1, 1)); location.hash = 'list-' + l.id;
  });
  await page.waitForSelector('.collage.pile'); check((await page.$$('.pile img')).length === 1, 'one piece: a pile of one');
  const grow = async (kinds, each, want) => { await page.evaluate(([k, e]) => Store.addWants(location.hash.slice(6), wantsFor(k, e)), [kinds, each]); check((await page.$$('.pile img')).length === want, 'the pile grows with the list: ' + want); await (await page.$('.collage')).screenshot({ path: `${out}/71-pile-${want}.png` }); };
  await grow(2, 1, 3); await grow(3, 1, 6); await grow(6, 5, 14);
  const shot = () => page.$$eval('.pile img', v => v.map(x => x.getAttribute('style')).join());
  const was = await shot(); await page.reload(); check(await shot() === was, 'the same list always gives the same pile');
  // White is taken out: a corner of a picture lying over another one must not hide it
  const white = await page.evaluate(() => { const f = document.querySelector('#no-white feColorMatrix').getAttribute('values').trim().split(/[\s,]+/).map(Number).slice(15); const a = (r, g, b) => Math.max(0, Math.min(1, f[0] * r + f[1] * g + f[2] * b + f[3] + f[4])); return [a(1, 1, 1), a(.79, .1, .04), a(.95, .8, .22), a(.9, .9, .9)].join(); });
  check(white === '0,1,1,1', 'white goes, colors stay: ' + white);

  // Choosing a picture
  await page.click('#l-edit'); await page.click('#le-picture'); await page.screenshot({ path: out + '/72-choose.png' });
  await page.click('.pic-grid [aria-label="Blue brick"]');
  check((await page.$$('.detail .collage.n1 img')).length === 1 && !(await page.$('.detail .pile')), 'one piece of the list as its picture');
  await page.click('#want-list .row:has-text("Blue brick")'); await page.click('#w-remove'); check(!!(await page.$('.detail .pile')), 'it goes when that piece does');
  await page.click('#l-edit'); await page.click('#le-picture'); await page.setInputFiles('#pc-file', { name: 'x.png', mimeType: 'image/png', buffer: Buffer.from('nope') });
  await page.waitForSelector('#pc-status.error'); check(true, "a file that isn't a picture is explained");
  const noisy = await page.evaluate(() => { const c = document.createElement('canvas'); c.width = 1600; c.height = 1200; const x = c.getContext('2d'); for (let i = 0; i < 30000; i++) { x.fillStyle = `hsl(${i * 7 % 360},80%,50%)`; x.fillRect(i * 37 % 1600, i * 91 % 1200, 14, 14); } return c.toDataURL('image/png').split(',')[1]; });
  await page.setInputFiles('#pc-file', { name: 'photo.png', mimeType: 'image/png', buffer: Buffer.from(noisy, 'base64') }); await page.waitForSelector('.collage.own');
  const own = await page.evaluate(async () => { const p = Store.list(location.hash.slice(6)).picture, i = new Image(); i.src = p; await i.decode(); return [p.slice(0, 23), p.length, i.width, (i.width / i.height).toFixed(2)]; });
  check(own[0] === 'data:image/jpeg;base64,' && own[1] <= 60000 && own[2] >= 180 && own[3] === '1.33', 'a big detailed photo is made small enough to save: ' + own.slice(1));
  await page.screenshot({ path: out + '/73-own.png' });
  await page.reload(); check(!!(await page.$('.collage.own')), 'and is kept');
  await page.click('#l-edit'); await page.click('#le-picture'); await page.click('#pc-auto'); check(!!(await page.$('.detail .pile')), 'back to the automatic one');
  check(await page.evaluate(() => Store.normalize({ lists: [{ id: 'q', picture: 'javascript:1' }] }).lists[0].picture) === '', 'only pictures are accepted');
  await page.click('#tabs a[href="#lists"]'); await page.waitForSelector('.card'); await page.screenshot({ path: out + '/74-cards.png' });
  // A list from before sets were remembered, and a set added to it
  const old = await page.evaluate(() => {
    const d = { lists: [{ id: 'old', name: 'Old', setNumber: '500-1', imageURL: 'data:,' }], wants: [] }; Store.importJSON(JSON.stringify(Object.assign({ holdings: [] }, d)));
    const show = () => Store.listSets('old').map(s => s.setNumber + 'x' + s.copies).join(), a = show();
    Store.setListSetNotes('old', '500-1', 'n'); Store.addWants('old', [], { setNumber: '501-1', name: 'B' }); const b = show();
    Store.addWants('old', [], { setNumber: '500-1', name: 'A' }); return [a, b, show(), Store.data.listSets.length].join(' ');
  });
  check(old === '500-1x1 500-1x1,501-1x1 500-1x2,501-1x1 2', 'an older list keeps its first set: ' + old);

  // No piece is ever used twice, whatever the lists ask for
  const odd = await page.evaluate(() => {
    const pick = a => a[Math.floor(Math.random() * a.length)], n = k => 1 + Math.floor(Math.random() * k), fails = [];
    for (let t = 0; t < 400; t++) {
      const p = () => ({ partNumber: pick(['1', '2', '2a']), colorID: pick([-1, 0, 1]), colorName: 'Unknown' });
      const items = Array.from({ length: n(8) }, () => { const x = p(); return Object.assign(x, { key: Store.groupKey(x), quantity: n(6), coll: pick(['', 'x']), kind: pick(['bin', 'unlocated', 'set']), place: '' }); });
      const lines = Array.from({ length: n(6) }, () => { const x = p(); return Object.assign(x, { key: Store.groupKey(x), need: n(9), anyColor: x.colorID === -1 || pick([true, false]), useSets: pick([true, false]), colls: pick([{ '': true }, { '': true, x: true }]) }); });
      const rows = Store.matchStock(lines, items), used = new Map();
      rows.forEach(r => {
        r.from.forEach(f => { used.set(f.item, (used.get(f.item) || 0) + f.quantity); if (!r.line.colls[f.item.coll] || (f.item.kind === 'set' && !r.line.useSets) || f.item.partNumber !== r.line.partNumber || (!r.line.anyColor && f.item.key !== r.line.key)) fails.push('wrong piece'); });
        if (r.bin + r.unlocated + r.set + r.buy !== r.line.need) fails.push('does not add up');
        if (r.buy && items.some(i => i.key === r.line.key && r.line.colls[i.coll] && (i.kind !== 'set' || r.line.useSets) && i.quantity > (used.get(i) || 0) && rows.indexOf(r) === rows.length - 1)) fails.push('buys what is there');
      });
      used.forEach((q, i) => { if (q > i.quantity) fails.push('used twice'); });
    }
    return fails;
  });
  check(!odd.length, '400 random cases: no piece used twice, every line adds up ' + odd.slice(0, 3));

  const phone = await open({ width: 390, height: 844 });
  await phone.click('#new-list'); await phone.fill('#nl-number', '31313'); await phone.click('#nl-ok'); await phone.waitForSelector('#ps-ok'); await phone.screenshot({ path: out + '/68-confirm-phone.png' }); await phone.click('#ps-ok'); await phone.waitForSelector('#want-list');
  check(await phone.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'fits a phone');
  const touch = await (await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })).newPage();
  touch.setDefaultTimeout(8000); await touch.route('https://**', x => x.abort());
  await touch.goto('file://' + path.resolve(__dirname, '..', 'index.html'));
  await touch.evaluate(() => { const l = Store.addList({ name: 'T' }, []); for (let i = 0; i < 6; i++) Store.addWants(l.id, [], { setNumber: i + '-1', name: 'Set ' + i }); location.hash = 'list-' + l.id; });
  check(await touch.$eval('.set-pen', e => getComputedStyle(e).opacity) === '1', 'on a touch screen the pencil always shows');
  await touch.screenshot({ path: out + '/77-touch.png' });
  await touch.tap('#list-sets li:nth-child(5) button'); check(/Set 4/.test(await touch.textContent('#dialog-body')), 'and a tap opens the pop-up');
  await touch.screenshot({ path: out + '/79-touch-set.png' }); await touch.tap('#es-cancel');
  await touch.tap('#l-edit'); await touch.screenshot({ path: out + '/78-edit-touch.png' });
  await phone.screenshot({ path: out + '/65-phone.png', fullPage: true });
  check(errors.length === 0, 'no JS errors ' + JSON.stringify(errors));
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
