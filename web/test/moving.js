// Test of moving pieces, adding one part after another, and element numbers, with Rebrickable mocked.
// Run: node web/test/moving.js [folder for screenshots]   (needs the playwright package)
const { chromium } = require('playwright');
const path = require('path');
const out = process.argv[2] || require('os').tmpdir();
const check = (ok, msg) => { console.log((ok ? 'ok: ' : 'FAIL: ') + msg); if (!ok) process.exitCode = 1; };
const RED = { id: 4, name: 'Red', rgb: 'C91A09' }, BLUE = { id: 1, name: 'Blue', rgb: '0055BF' };
const h = (id, q, more) => Object.assign({ id, partNumber: '3001', partName: 'Brick 2 x 4', colorID: 4, colorName: 'Red', colorRGB: 'C91A09', quantity: q, source: 'loose' }, more);
const DATA = { locations: [{ id: 'A', name: 'Bin A' }, { id: 'B', name: 'Bin B' }],
  sets: [{ id: 'S', setNumber: '9-1', name: 'Boxed', status: 'complete' }],
  holdings: [h('1', 10, { locationID: 'A', notes: 'worn' }), h('2', 5, { locationID: 'B' }), h('3', 2, { source: '9-1' })] };

(async () => {
  const browser = await chromium.launch(), errors = [], calls = [];
  const open = async viewport => {
    const page = await (await browser.newContext({ viewport })).newPage();
    page.setDefaultTimeout(8000);
    page.on('pageerror', e => errors.push(e.message));
    await page.route('https://fonts.*/**', r => r.abort());
    await page.route('https://rebrickable.com/api/**', route => {
      const p = new URL(route.request().url()).pathname;
      calls.push(p);
      const json = (b, status) => route.fulfill({ status: status || 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify(b) });
      if (p.endsWith('/elements/300123/')) return json({ element_id: '300123', part: { part_num: '3001', name: 'Brick 2 x 4', part_img_url: '' }, color: BLUE, element_img_url: '' });
      if (p.endsWith('/parts/970000/')) return json({ part_num: '970000', name: 'Odd part', part_img_url: '' });
      if (p.endsWith('/lego/colors/')) return json({ next: null, results: [RED, BLUE] });
      if (p.endsWith('/lego/parts/')) return json({ count: 0, next: null, results: [] });
      return json({}, 404);
    });
    await page.goto('file://' + path.resolve(__dirname, '..', 'index.html'));
    await page.evaluate(d => { Store.setSetting('apiKey', 'k'); Store.importJSON(d); }, JSON.stringify(DATA));
    return page;
  };
  const page = await open({ width: 1280, height: 900 });
  const text = s => page.textContent(s);
  const places = () => page.evaluate(() => Store.data.holdings.map(h => { const p = Store.placeOf(h); return (p.set ? 'set' : p.locationID || 'none') + h.quantity; }).sort().join());
  const move = async (from, n, to) => {
    await page.click('#p-move'); await page.selectOption('#mv-from', { value: from });
    if (n) await page.fill('#mv-n', String(n));
    await page.selectOption('#mv-to', to); await page.click('#mv-form [type=submit]');
  };
  await page.click('#p-move');
  check(await page.inputValue('#mv-n') === '10' && !/Bin A/.test(await text('#mv-to')), 'starts with all of them, and not to where they are');
  await page.screenshot({ path: out + '/50-move.png' });
  await page.fill('#mv-n', '11'); await page.selectOption('#mv-to', 'bin:B'); await page.click('#mv-form [type=submit]');
  check(await page.isVisible('#mv-form'), 'more than there are is refused');
  await page.click('#mv-cancel');
  await move('1', 4, 'bin:B');
  check(await places() === 'A6,B9,set2' && /Moved 4 to Bin B/.test(await text('#toast')), 'part of a count joins what the other bin has: ' + await places());
  await move('1', 0, 'bin:B');
  check(await places() === 'B15,set2' && await page.evaluate(() => Store.data.holdings.find(h => h.id === '2').notes) === 'worn', 'all of it, with its notes: ' + await places());
  await move('2', 5, 'bin:'); check(await places() === 'B10,none5,set2', 'to no bin yet');
  await move('2', 3, 'set:S'); check(await places() === 'B7,none5,set5', 'into a complete set');
  await move('3', 1, 'bin:A'); check(await places() === 'A1,B7,none5,set4', 'and out of one');
  // The edit form's own "Stored in" joins entries too
  await page.click('#dock .place-row:has-text("Bin A")'); await page.selectOption('#f-loc', 'B'); await page.click('#part-form [type=submit]');
  check(await places() === 'B8,none5,set4', 'changing the bin in the edit form joins entries: ' + await places());

  // With a set in pieces: moving a piece it counted into another set asks about it
  await page.evaluate(() => Store.importSet({ setNumber: '5-1', name: 'Mixed' }, [{ partNumber: '3001', partName: 'Brick 2 x 4', colorID: 4, colorName: 'Red', colorRGB: 'C91A09', quantity: 13 }], false, { status: 'parted' }));
  const total = () => page.evaluate(() => Store.entries().reduce((s, x) => s + x.quantity, 0));
  check(await total() === 17, 'a set in pieces that uses all 13 loose ones');
  await move('2', 2, 'set:S'); await page.waitForSelector('#am-gone');
  check(/2 of those pieces were counted for Mixed/.test(await text('#dialog-body')), 'asks: ' + await text('#dialog-body h2'));
  await page.screenshot({ path: out + '/51-counted.png' });
  await page.click('#am-gone'); check(await total() === 17, 'those were the ones: total unchanged');
  await move('2', 1, 'bin:A'); check(await total() === 17 && !(await page.isVisible('#am-gone')), 'between bins: nothing to ask');
  // Reserved pieces with no bin are in hand, not "not located"
  await page.evaluate(() => { const x = Store.data.holdings.find(h => h.locationID === 'A'); Store.updateHolding(x.id, { source: '5-1' }); Store.movePieces(x.id, 1, { locationID: null }); });
  check(await total() === 17 && !(await page.evaluate(() => Store.entries().some(e => e.unlocated))), 'reserved pieces taken out of a bin still count as found');

  // One after another, in the same bin
  await page.evaluate(d => Store.importJSON(d), JSON.stringify(DATA));
  await page.click('#add-part'); await page.fill('#f-number', '300123');
  await page.waitForFunction(() => /Element 300123/.test(document.querySelector('#f-status').textContent));
  check(await page.inputValue('#f-number') === '3001' && await page.inputValue('#f-color') === 'Blue' && await page.inputValue('#f-name') === 'Brick 2 x 4', 'an element number fills in the part, color and name');
  await page.fill('#f-qty', '7'); await page.selectOption('#f-loc', 'B'); await page.click('#f-other');
  check(/✓ 7 × Brick 2 x 4, Blue, in Bin B/.test(await text('#f-added')) && await page.inputValue('#f-loc') === 'B' && await page.inputValue('#f-number') === '' && await page.inputValue('#f-qty') === '1',
    'saved, and the next one starts in the same bin: ' + await text('#f-added'));
  await page.fill('#find-q', '300123'); await page.waitForSelector('.find-row');
  check(/Blue/.test(await text('.find-row')), 'the search box finds element numbers too: ' + await text('.find-row'));
  await page.screenshot({ path: out + '/52-another.png' });
  await page.click('.find-row'); await page.fill('#f-qty', '2'); await page.press('#f-qty', 'Enter');
  check(/Added 2 to the 7 already in Bin B.*2 entries added so far/.test(await text('#f-added')), 'Enter goes on to the next: ' + await text('#f-added'));
  await page.fill('#f-number', '970000'); await page.waitForFunction(() => /from Rebrickable/.test(document.querySelector('#f-status').textContent));
  check(await page.inputValue('#f-name') === 'Odd part', 'a long number that is a part, not an element');
  await page.click('#f-other');
  check(!(await page.isVisible('#dialog')) && await page.evaluate(() => Store.data.holdings.filter(h => h.locationID === 'B').length) === 3, 'save and finish closes it');
  await page.click('#add-part');
  check(await page.inputValue('#f-loc') === '', 'a fresh Add part never picks a bin');
  await page.fill('#f-name', 'x'); await page.fill('#f-qty', ''); await page.click('#f-other');
  check(await page.isVisible('#f-error') && !(await page.$('#f-added')), 'a mistake is pointed out, and nothing is saved');
  await page.click('#f-cancel');

  const phone = await open({ width: 390, height: 844 });
  await phone.click('#parts-list .row'); await phone.screenshot({ path: out + '/53-phone.png' });
  await phone.click('#p-move'); await phone.selectOption('#mv-to', 'bin:B'); await phone.click('#mv-form [type=submit]');
  check(await phone.isVisible('#part-places') && /Bin B/.test(await phone.textContent('#part-places')) && !/Bin A/.test(await phone.textContent('#part-places')), 'on a phone: back to the part, moved');
  check(!errors.length, 'no JS errors ' + JSON.stringify(errors));
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
