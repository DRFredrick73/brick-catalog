// Test of sets in pieces: counting, set order, lost pieces, and their screens, with Rebrickable mocked.
// Run: node web/test/pieces.js [folder for screenshots]   (needs the playwright package)
const { chromium } = require('playwright');
const path = require('path');
const out = process.argv[2] || require('os').tmpdir();
const check = (ok, msg) => { console.log((ok ? 'ok: ' : 'FAIL: ') + msg); if (!ok) process.exitCode = 1; };
const row = (part, name, color, cname, rgb, q) => ({ part: { part_num: part, name, part_img_url: '' }, color: { id: color, name: cname, rgb }, quantity: q, is_spare: false });
const RED = [4, 'Red', 'C91A09'], BLUE = [1, 'Blue', '0055BF'];
const SETS = { '1-1': ['Set A', [row('3001', 'Brick 2 x 4', ...RED, 4)]], '2-1': ['Set B', [row('3001', 'Brick 2 x 4', ...RED, 6)]],
  '3-1': ['Police <Car>', [row('3001', 'Brick 2 x 4', ...RED, 2), row('3062b', 'Brick Round 1 x 1', ...BLUE, 5), row('3023', 'Plate 1 x 2', ...BLUE, 3)]] };

(async () => {
  const browser = await chromium.launch();
  const errors = [];
  const open = async viewport => {
    const page = await (await browser.newContext({ viewport })).newPage();
    page.setDefaultTimeout(8000);
    page.on('pageerror', e => errors.push(e.message));
    await page.route('https://fonts.*/**', r => r.abort());
    await page.route('https://rebrickable.com/api/**', route => {
      const p = new URL(route.request().url()).pathname, m = /\/sets\/([^/]+)\/(parts\/)?$/.exec(p);
      const json = (b, status) => route.fulfill({ status: status || 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify(b) });
      if (m && SETS[m[1]]) return json(m[2] ? { next: null, results: SETS[m[1]][1] } : { set_num: m[1], name: SETS[m[1]][0], year: 1990, theme_id: 1, num_parts: 1, set_img_url: '' });
      if (p.endsWith('/lego/colors/')) return json({ next: null, results: [RED, BLUE].map(c => ({ id: c[0], name: c[1], rgb: c[2] })) });
      if (p.endsWith('/parts/3001/')) return json({ part_num: '3001', name: 'Brick 2 x 4', part_img_url: '' });
      return json({ next: null, results: [] }, m ? 404 : 200);
    });
    await page.goto('file://' + path.resolve(__dirname, '..', 'index.html'));
    await page.evaluate(() => { Store.setSetting('apiKey', 'k'); ['Bin 1', 'Bin 2', 'Bin 3'].forEach(n => Store.addLocation(n)); });
    return page;
  };
  const text = (page, s) => page.textContent(s);
  const nav = (page, v) => page.click(`#tabs a[href="#${v}"]`);
  const addSet = async (page, n, mode, bin) => {
    await nav(page, 'sets'); await page.fill('#set-number', n); await page.click('#lookup-btn');
    await page.check(`input[name=mode][value=${mode}]`);
    if (mode === 'parted') await page.selectOption('#bin', { label: bin || "I don't know where" });
    await page.click('#add-set'); await page.waitForSelector('.detail');
  };
  const log = async (page, n, bin) => {
    await nav(page, 'parts'); await page.click('#add-part');
    await page.fill('#find-q', '3001'); await page.fill('#a-color', 'Red');
    await page.fill('#a-n', String(n)); await page.check('#a-known'); await page.selectOption('#a-one', { label: bin });
    await page.click('#a-save'); await page.waitForFunction(() => !document.querySelector('#dialog').open);
  };
  // in bins, not located, total, then what each set has found
  const counts = page => page.evaluate(() => {
    const sum = f => Store.entries().filter(f).reduce((s, h) => s + h.quantity, 0);
    return [sum(h => h.locationID), sum(h => h.unlocated), sum(() => true)].join() + ' ' +
      ['1-1', '2-1'].map(n => Store.data.sets.find(s => s.setNumber === n)).filter(Boolean).map(s => { const r = Store.setSummary(s.id); return r.found + '/' + (r.want - r.lost); }).join(' ');
  });

  // The worked example in the plan, through the screens
  const page = await open({ width: 1280, height: 900 });
  const step = async (want, what) => { const got = await counts(page); check(got === want, what + ': ' + got); };
  await addSet(page, '1', 'parted'); await step('0,4,4 0/4', '1. Set A added in pieces');
  await log(page, 3, 'Bin 1'); await step('3,1,4 3/4', '2. 3 logged in Bin 1, total unchanged');
  check(/Added 3 × Brick 2 x 4, Red: in Bin 1. They were already counted as not located, so your total stays the same/.test(await text(page, '#toast')), 'says what it did: ' + await text(page, '#toast'));
  await addSet(page, '2', 'parted'); await step('3,7,10 3/4 0/6', '3. Set B added in pieces');
  await log(page, 5, 'Bin 2'); await step('8,2,10 4/4 4/6', '4. 5 logged in Bin 2');
  await nav(page, 'parts');
  check(/Not located\s*2/.test(await text(page, '#stats')) && /Not located\s*2/.test(await text(page, '#side-bins')) && /Pieces\s*10/.test(await text(page, '#stats')), 'the overview shows them');
  await page.screenshot({ path: out + '/40-parts.png' });
  await nav(page, 'sets');
  await page.click('[data-move][aria-label="Move Set B up"]'); await step('8,2,10 2/4 6/6', '5. Set B first: nothing moves, credit changes');
  check(await page.evaluate(() => document.activeElement.dataset.move === Store.piecedSets()[0].id), 'the button keeps its focus');
  await page.screenshot({ path: out + '/41-order.png', fullPage: true });
  await log(page, 4, 'Bin 3'); await step('12,0,12 4/4 6/6', '6. 4 logged in Bin 3: two fill gaps, two are extra');
  await page.reload(); await step('12,0,12 4/4 6/6', 'the same after a reload');
  // Extras logged before a set count toward it
  await addSet(page, '3', 'parted');
  check(/2 already in your bins/.test(await text(page, '#toast')) && /2 of 10 pieces located/.test(await text(page, '#set-progress')), 'pieces already in bins count toward a new set');

  // The set page: log from a line, reserve, lost, possible match
  await page.click('#set-missing .row:has-text("Round 1 x 1")'); await page.click('#ln-found');
  check(/kept for this set/.test(await text(page, '#a-found')) && await page.isChecked('#a-known'), 'found from a set: reserved for it');
  await page.fill('#a-n', '2'); await page.selectOption('#a-one', { label: 'Bin 1' });
  await page.screenshot({ path: out + '/42-found.png' });
  await page.click('#a-save');
  check(await page.evaluate(() => Store.data.holdings.some(h => h.source === '3-1' && h.quantity === 2)), 'for that set only');
  await page.waitForSelector('#ln-count');
  check(/2 of 5 located/.test(await text(page, '#ln-count')), 'back on the line: ' + await text(page, '#ln-count'));
  let total = await page.evaluate(() => Store.entries().reduce((s, h) => s + h.quantity, 0));
  check(!(await page.$('#dialog input')) && await text(page, '#ln-lost') === 'Mark as lost…' && await text(page, '#ln-found') === 'Add found pieces', 'the part offers two buttons, and no lost box');
  await page.click('#ln-lost'); await page.screenshot({ path: out + '/48-lost.png' });
  await page.fill('#lost-n', '4'); await page.press('#lost-n', 'Enter');
  check(await page.isVisible('#lost-n'), 'more lost than are missing is refused');
  await page.fill('#lost-n', '3'); await page.press('#lost-n', 'Enter');
  check(/2 of 2 located.*3 lost/.test(await text(page, '#dialog-body')) && !(await page.$('#ln-found')), 'all the missing ones lost: nothing left to find');
  await page.click('#ln-lost'); await page.fill('#lost-n', '1'); await page.click('#lost-form [type=submit]'); await page.click('#ln-close');
  check(await page.evaluate(() => Store.entries().reduce((s, h) => s + h.quantity, 0)) === total - 1 && /1 lost/.test(await text(page, '#set-progress')), 'a lost piece leaves the total');
  await page.evaluate(() => { const locationID = Store.data.locations[0].id; Store.addLoose({ locationID, partNumber: '3062a', partName: 'Old round', colorID: 1, colorName: 'Blue', quantity: 9 }); Store.addLoose({ locationID, partNumber: '3023', partName: 'Plate', quantity: 1 }); });
  check((await page.$$('#set-missing .hint')).length === 2 && /4 of 9/.test(await text(page, '#set-progress')), 'an older mold and an unknown color are only suggested');
  await page.click('#set-missing .row:has-text("Round 1 x 1")');
  await page.screenshot({ path: out + '/43-line.png' });
  await page.click('[data-same]');
  check(/4 of 4 located/.test(await text(page, '#ln-count')) && /3062a/.test(await text(page, '#dialog-body .plain-list')), 'confirmed: they count');
  await page.click('[data-not]');
  check(/2 of 4 located/.test(await text(page, '#ln-count')), 'and that can be taken back');
  await page.click('#ln-close');
  await page.screenshot({ path: out + '/44-set.png', fullPage: true });

  // Can I build it? counts them, and says they have to be found
  await nav(page, 'build'); await page.fill('#build-number', '3'); await page.click('#build-btn'); await page.waitForSelector('#build-sum');
  check(/^9 of 10/.test(await text(page, '#build-sum')) && /^5 of them aren't located yet/.test(await text(page, '#build-unlocated')), 'build check: ' + await text(page, '#build-sum') + await text(page, '#build-unlocated'));

  // A smaller count asks what happened
  await nav(page, 'parts'); await page.fill('#q', 'brick 2 x 4'); await page.click('#parts-list .row');
  await page.click('#dock .place-row:has-text("Bin 3")');
  await page.fill('#f-qty', '3'); await page.click('#part-form button[type=submit]');
  await page.waitForSelector('#am-gone');
  total = await page.evaluate(() => Store.entries().reduce((s, h) => s + h.quantity, 0));
  await page.screenshot({ path: out + '/45-gone.png' });
  await page.click('#am-gone');
  check(await page.evaluate(() => Store.entries().reduce((s, h) => s + h.quantity, 0)) === total - 1, 'gone for good: off the total');
  await page.click('#dock .place-row:has-text("Bin 3")'); await page.fill('#f-qty', '1'); await page.click('#part-form button[type=submit]');
  await page.click('#am-lost-track');
  check(/Not located/.test(await text(page, '#dock')) && await page.evaluate(() => Store.entries().reduce((s, h) => s + h.quantity, 0)) === total - 1, 'misplaced: not located, total the same');
  await page.click('#dock .place-row:has-text("Not located")');
  check(/not located yet, for/.test(await text(page, '#dialog-body')), 'clicking "Not located" logs a found one');
  await page.click('#a-cancel');

  // Rebuild, take apart, delete
  const p2 = await open({ width: 390, height: 844 });
  const owned = () => p2.evaluate(() => [Store.entries().reduce((s, h) => s + h.quantity, 0), Store.data.sets.map(s => s.status + s.copies).join('+'), Store.data.needs.length].join());
  await addSet(p2, '2', 'parted'); await addSet(p2, '2', 'complete');
  check(await owned() === '12,parted1+complete1,1', 'one copy in pieces and one complete: ' + await owned());
  await log(p2, 4, 'Bin 1'); await nav(p2, 'sets'); await p2.click('.card:has-text("In pieces")');
  await p2.click('#rebuild'); await p2.check('input[value=out]'); await p2.click('#rb-ok');
  check(await owned() === '10,complete2,0' && await p2.evaluate(() => Store.data.holdings.every(h => h.locationID === null)), 'rebuilt short of two: ' + await owned());
  await p2.click('#part-out'); await p2.click('#po-ok');
  check(await owned() === '10,complete1+parted1,1', 'one of two copies taken apart, total unchanged: ' + await owned());
  await p2.screenshot({ path: out + '/46-phone.png', fullPage: true });
  check(await p2.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'set page fits a phone');
  await p2.click('#put-rest'); await p2.selectOption('#pr-bin', { label: 'Bin 2' }); await p2.click('#pr-ok');
  check(await owned() === '10,complete1+parted1,1' && /All 5 pieces located/.test(await text(p2, '#set-progress')), 'the rest are in one bin: ' + await text(p2, '#set-progress'));
  await p2.click('#delete-set'); await p2.click('#d-all');
  check(await owned() === '5,complete1,0', 'deleted with its pieces: ' + await owned());
  await addSet(p2, '1', 'parted'); await log(p2, 1, 'Bin 1'); await nav(p2, 'sets'); await p2.click('.card:has-text("Set A")');
  await p2.click('#delete-set'); await p2.click('#d-keep');
  check(await owned() === '6,complete1,0', 'deleted: found pieces stay, the rest leave: ' + await owned());
  await addSet(p2, '1', 'parted'); await addSet(p2, '2', 'parted'); await nav(p2, 'sets');
  check(await p2.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'the order list fits a phone');
  await p2.screenshot({ path: out + '/47-phone-order.png', fullPage: true });

  // Sets taken apart before there were parts lists: shown right, and changed without losing anything
  const old = await p2.evaluate(() => {
    const h = (id, q, loc) => ({ id, partNumber: '3001', partName: 'Brick', colorID: 4, colorName: 'Red', quantity: q, source: '7-1', locationID: loc });
    Store.importJSON(JSON.stringify({ locations: [{ id: 'L', name: 'Old' }], sets: [{ id: 'S', setNumber: '7-1', name: 'Old', status: 'parted', copies: 2 }], holdings: [h('a', 3, 'L'), h('b', 4, null)] }));
    const see = () => { const r = Store.setSummary('S'); return [Store.entries().reduce((s, x) => s + x.quantity, 0), r.found, r.missing].join(); };
    const before = see(); Store.acceptPart('S', '3001|4', 'x|1', true);
    return before + ' ' + see() + ' ' + Store.data.needs.length + Store.data.holdings.length;
  });
  check(old === '7,3,4 7,3,4 11', 'a set taken apart earlier: ' + old);

  // Logged without a location: owned, not found, and not counted on top of what a set is missing
  const nowhere = await p2.evaluate(() => {
    Store.importJSON('{"holdings":[]}'); const bin = Store.addLocation('x').id, p = { partNumber: '1', partName: 'P', colorID: 4, colorName: 'Red', colorRGB: '', imageURL: '' }, seen = [];
    const see = () => { const s = Store.data.sets[0], r = s ? Store.setSummary(s.id) : { found: 0 }; seen.push([Store.entries().reduce((a, h) => a + h.quantity, 0), Store.entries().filter(h => Store.placeOf(h).unlocated).reduce((a, h) => a + h.quantity, 0), r.found].join('/')); };
    Store.addPieces(p, [{ quantity: 4, locationID: null }]); see();
    const s = Store.importSet({ setNumber: '1-1', name: 'S' }, [Object.assign({ quantity: 10 }, p)], false, { status: 'parted' }).set; see();
    const r = Store.addPieces(p, [{ quantity: 3, locationID: bin }], { found: true }); seen.push('+' + r.more); see();
    Store.movePieces(Store.data.holdings.find(h => h.locationID).id, 2, { locationID: null }); see();
    Store.rebuildSet(s.id, null, 1, true); see();
    return seen.join(' ');
  });
  check(nowhere === '4/4/0 10/10/0 +0 10/7/3 10/9/1 10/0/0', 'pieces logged without a location: ' + nowhere);

  // Hundreds of random steps: a part's total is always the larger of logged and needed, plus complete sets
  const bad = await p2.evaluate(() => {
    let seed = 7; const rnd = n => (seed = (seed * 48271) % 2147483647) % n;
    const parts = [0, 1, 2].map(i => ({ partNumber: '30' + i + '0', partName: 'P' + i, colorID: 4, colorName: 'Red', colorRGB: '', imageURL: '' }));
    Store.importJSON('{"holdings":[]}'); const bins = ['x', 'y'].map(n => Store.addLocation(n).id);
    const total = () => Store.entries().reduce((s, h) => s + h.quantity, 0);
    for (let i = 0; i < 600; i++) {
      const sets = Store.data.sets, s = sets.length && sets[rnd(sets.length)], h = Store.data.holdings[rnd(Store.data.holdings.length || 1)];
      const was = total(); let same = false, what = rnd(11);
      if (what === 0 && sets.length < 6) Store.importSet({ setNumber: rnd(3) + '-1', name: 'S' }, parts.map(p => Object.assign({ quantity: 1 + rnd(5) }, p)), false, { status: rnd(2) ? 'parted' : 'complete', locationID: rnd(3) ? null : bins[0] });
      else if (what === 1 && rnd(2)) { // some with no location, some found again
        const p = parts[rnd(3)], k = Store.groupKey(p), n = Store.loggedNowhere(k), q = 1 + rnd(6), had = Store.data.holdings.reduce((a, x) => a + x.quantity, 0);
        if (rnd(2)) Store.addPieces(p, [{ quantity: q, locationID: null }, { quantity: 1, locationID: bins[0] }]);
        else { Store.addPieces(p, [{ quantity: q, locationID: bins[1] }], { found: true }); if (Store.data.holdings.reduce((a, x) => a + x.quantity, 0) !== had + Math.max(0, q - n)) return 'found ones counted twice'; }
      }
      else if (what === 1) Store.addLoose(Object.assign({ quantity: rnd(6), locationID: bins[rnd(2)], source: s && s.status === 'parted' && rnd(2) ? Store.tagOf(s) : 'loose' }, parts[rnd(3)]));
      else if (what === 2 && s) { Store.moveSet(s.id, rnd(4)); same = true; }
      else if (what === 3 && s) { Store.partOutSet(s.id, rnd(2) ? bins[1] : null, 1 + rnd(2)); same = !Store.data.holdings.some(h => h.locationID) && !sets.some(x => x.status === 'parted'); }
      else if (what === 4 && s && s.status === 'parted') { Store.rebuildSet(s.id, null, 1 + rnd(2), true); same = true; }
      else if (what === 5 && s && s.status === 'parted') { Store.putRest(s.id, bins[0]); same = true; }
      else if (what === 6 && s && !rnd(4)) Store.deleteSet(s.id, !!rnd(2));
      else if (what === 7 && s) Store.changeCopies(s.id, rnd(2) ? 1 : -1);
      else if (what === 8 && s) Store.setLost(s.id, '3000|4', rnd(4));
      else if (what > 8 && h) {
        // Moving: between bins and to no bin, the total stays; in or out of a set, only the rule below holds.
        const to = rnd(3) ? { locationID: [bins[0], bins[1], null][rnd(3)] } : s ? { setID: s.id } : { locationID: null };
        same = !to.setID && !Store.placeOf(h).set;
        const all = () => Store.data.holdings.reduce((a, x) => a + x.quantity, 0), had = all();
        Store.movePieces(h.id, 1 + rnd(h.quantity + 1), to);
        if (all() !== had) return 'step ' + i + ': moving changed how many are logged';
      }
      if (same && total() !== was) return 'step ' + i + ' kind ' + what + ': ' + was + ' became ' + total();
      const tags = {}; for (const x of Store.data.sets) { if (tags[Store.tagOf(x)]) return 'two sets share a tag'; tags[Store.tagOf(x)] = x; }
      for (const p of parts) {
        const k = Store.groupKey(p), of = l => l.filter(h => Store.groupKey(h) === k).reduce((a, h) => a + h.quantity, 0);
        const inside = of(Store.data.holdings.filter(h => tags[h.source] && tags[h.source].status === 'complete')), logged = of(Store.data.holdings) - inside;
        const due = Store.linesFor(k).reduce((a, l) => a + l.want - l.lost, 0);
        if (of(Store.entries()) !== inside + Math.max(logged, due)) return 'step ' + i + ' kind ' + what + ': ' + of(Store.entries()) + ' is not ' + inside + ' + max(' + logged + ',' + due + ')';
      }
      if (Store.data.holdings.some(h => h.quantity < 0)) return 'below zero';
    }
    return '';
  });
  check(!bad, '600 random steps keep every total right ' + bad);
  check(!errors.length, 'no JS errors ' + JSON.stringify(errors));
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
