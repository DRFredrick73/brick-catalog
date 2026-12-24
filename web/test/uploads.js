// Test of adding many pieces at once: reading a list, checking and fixing its rows, adding and undoing. Rebrickable is mocked.
// Run: node web/test/uploads.js [folder for screenshots]   (needs the playwright package)
const { chromium } = require('playwright');
const path = require('path');
const out = process.argv[2] || require('os').tmpdir();
const check = (ok, msg) => { console.log((ok ? 'ok: ' : 'FAIL: ') + msg); if (!ok) process.exitCode = 1; };
const COLORS = [{ id: 4, name: 'Red', rgb: 'C91A09' }, { id: 1, name: 'Blue', rgb: '0055BF' }, { id: 72, name: 'Dark Bluish Gray', rgb: '6C6E68' }, { id: 47, name: 'Trans-Clear', rgb: 'FCFCFC', is_trans: true }];
const PIC = c => 'data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 6"><rect x="1" y="1" width="6" height="4" fill="${c}"/></svg>`);
const PARTS = { 3001: 'Brick 2 x 4', 3020: 'Plate 2 x 4', 3021: 'Plate 2 x 3', '3040b': 'Slope 45° 2 x 1 with Bottom Pin', 3023: 'Plate 1 x 2' };
const part = n => ({ part_num: n, name: PARTS[n], part_img_url: PIC('gray') });
const h = (id, n, q, more) => Object.assign({ id, partNumber: n, partName: PARTS[n], colorID: 4, colorName: 'Red', colorRGB: 'C91A09', quantity: q, source: 'loose' }, more);
const DATA = { locations: [{ id: 'A', name: 'Bin A' }, { id: 'B', name: 'Bin B' }], sets: [], holdings: [h('1', '3001', 10, { locationID: 'A' })] };
const ANSWER = `Here's what I found in the photo, a part list with quantity:

\`\`\`csv
Part,Color,Quantity,Name,Unsure
3001,red,4,Brick 2 x 4,
3020,Dark Bluish Grey,3,Plate 2 x 3,
3023,Trans Clear,2,Plate 1 x 2,could be 1 x 3
3040,Blue,5,Slope 45 2 x 1,
3021,Purplish,1,Plate 2 x 3,
,Red,1,Plate 1 x 2,no number seen
3001,Red,2,Brick 2 x 4,
3021,Red,,Plate 2 x 3,
\`\`\`
I counted 18 pieces.`;

(async () => {
  const browser = await chromium.launch(), errors = [], calls = [];
  const open = async (viewport, data) => {
    const context = await browser.newContext({ viewport, permissions: ['clipboard-read', 'clipboard-write'] });
    const page = await context.newPage();
    page.setDefaultTimeout(8000);
    page.on('pageerror', e => errors.push(e.message));
    await page.route('https://fonts.*/**', r => r.abort());
    await page.route('https://rebrickable.com/api/**', route => {
      const u = new URL(route.request().url()), p = u.pathname;
      calls.push(p);
      const json = (b, status) => route.fulfill({ status: status || 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify(b) });
      const all = list => json({ count: list.length, next: null, results: list });
      if (p.endsWith('/lego/colors/')) return all(COLORS);
      if (p.endsWith('/elements/300121/')) return json({ element_id: '300121', part: part('3001'), color: COLORS[0], element_img_url: PIC('red') });
      const m = /parts\/([^/]+)\/colors\/$/.exec(p);
      if (m) return all((m[1] === '3023' ? [4] : m[1] === '3020' ? [4, 72] : [4, 1]).map(c => ({ color_id: c, part_img_url: PIC(c === 4 ? 'red' : c === 1 ? 'blue' : 'dimgray') })));
      if (p.endsWith('/lego/parts/')) {
        const nums = u.searchParams.get('part_nums'), q = (u.searchParams.get('search') || '').toLowerCase();
        return all(Object.keys(PARTS).filter(n => nums ? nums.split(',').includes(n) : n.includes(q) || PARTS[n].toLowerCase().replace('°', '').includes(q)).map(part));
      }
      return json({}, 404);
    });
    await page.goto('file://' + path.resolve(__dirname, '..', 'index.html'));
    await page.evaluate(d => { Rebrickable.pause = 5; Store.setSetting('apiKey', 'k'); Store.importJSON(d); }, JSON.stringify(data || DATA));
    return page;
  };
  const page = await open({ width: 1280, height: 900 });
  const text = s => page.textContent(s);
  const total = () => page.evaluate(() => Store.entries().reduce((s, x) => s + x.quantity, 0));
  const kept = () => page.evaluate(() => Store.data.holdings.map(x => `${x.partNumber}/${x.colorName}/${x.quantity}/${x.locationID || '-'}`).sort().join(' '));
  const paste = async t => { await page.fill('#up-text', t); await page.click('#up-next'); };
  const row = t => `.up-row:has-text("${t}")`;
  const colorsDone = () => page.waitForSelector('#up-colors', { state: 'hidden' });

  // Reading
  await page.click('#add-many'); await page.click('#up-next');
  check(/Choose a file, or paste/.test(await text('#up-status')), 'nothing chosen is explained');
  await paste('hello there'); await page.waitForSelector('#up-status.error');
  check(/names the columns/.test(await text('#up-status')), 'text that is not a list is explained');
  await page.click('#up-photo summary'); await page.screenshot({ path: out + '/90-add-many.png' });
  await page.click('#up-copy'); await page.waitForFunction(() => /Copied/.test(document.querySelector('#up-copy').textContent));
  check(/Part,Color,Quantity,Name,Unsure/.test(await page.evaluate(() => navigator.clipboard.readText())), 'the instructions for Claude can be copied');

  // Checking an answer of Claude's
  await paste(ANSWER); await page.waitForSelector('#up-rows'); await colorsDone();
  const rows = await page.$$eval('.up-row', v => v.map(x => x.querySelector('.name').textContent + '|' + (x.querySelector('.up-bad') ? 'bad' : x.querySelector('.up-check') ? 'check' : 'ok')));
  check(rows.length === 7 && rows.map(x => x.split('|')[1]).join() === 'bad,bad,bad,bad,check,check,ok', 'rows to fix first, then ones to check: ' + rows.join('; '));
  check(/doesn't know part 3040/.test(await text(row('Slope'))) && /“Purplish” isn't one/.test(await text('#up-rows')) && /No part number/.test(await text('#up-rows')) && /How many\?/.test(await text('#up-rows')), 'and says what is wrong');
  check(/calls this “Plate 2 x 3”, which is another size/.test(await text(row('3020'))), "a number that doesn't fit what was seen is pointed out");
  check(/could be 1 x 3.*no record of this part in Trans-Clear/.test(await text(row('3023'))), 'so are unsure rows, and colors a part never came in');
  check(await page.inputValue(row('Brick 2 x 4') + ' input') === '6', 'the same part and color twice is one row');
  check(await text('#up-ok') === 'Add 11 pieces' && /4 rows need fixing/.test(await text('#up-left')), await text('#up-ok') + '; ' + await text('#up-left'));
  check(await page.getAttribute(row('Brick 2 x 4') + ' img', 'src') === PIC('red'), 'pictures are in the right color');
  check(await page.inputValue('#up-loc') === '' && await total() === 10, 'no bin is picked, and nothing is saved yet');
  await page.screenshot({ path: out + '/91-review.png' });
  await page.check('#up-only'); check((await page.$$('.up-row:visible')).length === 6, 'only the rows to look at'); await page.uncheck('#up-only');

  // Fixing
  await page.selectOption('#up-loc', 'B');
  await page.click(row('3040') + ' .up-edit'); await page.waitForSelector('.find-row');
  await page.screenshot({ path: out + '/92-fix.png' });
  await page.click('.find-row'); await page.waitForSelector('#color-grid [aria-pressed=true]');
  check(await text('#color-grid [aria-pressed=true]') === 'Blue' && await page.inputValue('#w-n') === '5', 'its name is searched for, and its color and count are kept');
  await page.screenshot({ path: out + '/93-fixed.png' });
  await page.click('#fx-ok'); await page.waitForSelector('#up-rows');
  check(await page.inputValue('#up-loc') === 'B' && /3040b/.test(await text('#up-rows')) && await text('#up-ok') === 'Add 16 pieces', 'fixed, and the bin is still chosen');
  await page.click(row('Purplish') + ' .up-edit'); await page.waitForSelector('#color-grid [data-color="4"]');
  await page.click('#color-grid [data-color="1"]'); await page.click('#fx-ok'); await page.waitForSelector('#up-rows');
  await page.click(row('No part number') + ' .up-edit'); await page.click('#fx-ok');
  check(await page.isVisible('#fx-drop'), 'a row without a part cannot be saved'); await page.click('#fx-drop');
  await page.fill(row('How many') + ' input', '2');
  check(!(await page.isVisible('#up-left')) && await text('#up-ok') === 'Add 19 pieces', 'nothing left to fix: ' + await text('#up-ok'));

  // Closing by accident, then adding
  await page.keyboard.press('Escape'); await page.click('#add-many'); await page.click('#up-resume');
  check(await text('#up-ok') === 'Add 19 pieces' && await page.inputValue('#up-loc') === 'B', 'closed by accident: it can be picked up again');
  await page.click('#up-ok');
  check(/Added 19 pieces/.test(await text('#dialog-body h2')) && /Bin B/.test(await text('#up-done')) && await total() === 29, 'added: ' + await text('#up-done'));
  await page.screenshot({ path: out + '/94-done.png' });
  check(await kept() === '3001/Red/10/A 3001/Red/6/B 3020/Dark Bluish Gray/3/B 3021/Blue/1/B 3021/Red/2/B 3023/Trans-Clear/2/B 3040b/Blue/5/B', await kept());
  await page.click('#up-undo'); check(await kept() === '3001/Red/10/A', 'undo takes it all out');

  // Sets in pieces, element numbers, the same list twice
  await page.evaluate(() => Store.importSet({ setNumber: '5-1', name: 'Mixed' }, [{ partNumber: '3001', partName: 'Brick 2 x 4', colorID: 4, colorName: 'Red', colorRGB: 'C91A09', quantity: 13 }], false, { status: 'parted' }));
  check(await total() === 13, 'a set in pieces is missing 3');
  const EL = 'Element,Quantity\n300121,4\n999999,1\n';
  await page.click('#add-many');
  await page.setInputFiles('#up-file', { name: 'bricks.csv', mimeType: 'text/csv', buffer: Buffer.from(EL) }); await page.click('#up-next'); await page.waitForSelector('#up-rows');
  check(/Brick 2 x 4/.test(await text('#up-rows')) && /doesn't know part 999999/.test(await text('#up-rows')), 'element numbers are read');
  await page.selectOption('#up-loc', 'A'); await page.click('#up-ok');
  check(/3 of them were pieces your sets were still missing, so your total went up by 1/.test(await text('#up-done')) && /1 row that needed fixing was left out/.test(await text('#dialog-body')) && await total() === 14, 'no double counting: ' + await text('#up-done'));
  await page.click('#up-more');
  await paste(EL); await page.waitForSelector('#up-rows');
  check(/already added this same list/.test(await text('#up-twice')), 'the same list again is pointed out');
  await page.click('#up-drop'); await page.click('#add-many'); check(!(await page.$('#up-resume')), 'cancelled means gone');

  // Undoing later, after some were moved and used
  await page.click('#up-past summary'); await page.screenshot({ path: out + '/95-past.png' });
  await page.evaluate(() => Store.movePieces('1', 12, { locationID: 'B' }));
  await page.click('[data-undo]'); await page.click('#uu-back'); check(await page.isVisible('#up-form'), 'back from undo'); await page.click('#up-past summary');
  await page.click('[data-undo]'); await page.click('#uu-ok');
  check(/Took 2 pieces out again. 2 had been moved/.test(await text('#toast')) && await kept() === '3001/Red/12/B', 'undone as far as it can be: ' + await text('#toast'));
  check(await page.evaluate(() => Store.undoUpload('nope')) === null && await page.evaluate(() => Store.data.uploads.length) === 0, 'and only once');
  await page.reload(); check(await kept() === '3001/Red/12/B', 'saved');
  check(await page.evaluate(() => { const u = Store.addUpload({ name: 'x' }, [{ partNumber: '3001', partName: 'b', colorID: 4, colorName: 'Red', colorRGB: '', imageURL: '', quantity: 2 }], null); Store.importJSON(Store.exportJSON()); return Store.uploads()[0].id === u.upload.id && Store.undoUpload(u.upload.id).taken; }) === 2, 'backups keep uploads too');

  // Slow or failing checks, and closing meanwhile
  await page.evaluate(() => { Rebrickable.pause = 5; Rebrickable.getPartColors = () => Promise.reject(new Error('no internet')); });
  await page.click('#add-many'); await paste('part\tcolor\tqty\n3001\t4\t1'); await page.waitForFunction(() => /no internet/.test(document.querySelector('#up-colors')?.textContent));
  check(!(await page.isDisabled('#up-ok')), "colors that can't be checked don't stop adding");
  await page.click('#up-drop');

  const phone = await open({ width: 390, height: 844 }, { holdings: [] });
  await phone.click('#add-many'); await phone.fill('#up-text', ANSWER); await phone.click('#up-next'); await phone.waitForSelector('#up-rows'); await phone.waitForSelector('#up-colors', { state: 'hidden' });
  await phone.screenshot({ path: out + '/96-phone.png' });
  check(await phone.evaluate(() => { const d = document.querySelector('dialog'); return d.scrollWidth <= d.clientWidth; }), 'fits a phone, and works from an empty collection');
  check(!errors.length, 'no JS errors ' + JSON.stringify(errors));
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
