// Sharing: sign-in, sync between two people, and the access rules, against Firebase's local emulators.
// Needs Java 21 and the playwright package (firebase-tools 15 and later want Java 25). Run from the repository's folder:
//   NODE_PATH=$(npm root -g) npx firebase-tools@14 emulators:exec --project demo-brick --only auth,firestore "node web/test/cloud.js <screenshot folder> && node web/test/collections.js <screenshot folder>"
const { setUp, signIn, state, saved, qty, until, check, setRules, newRules } = require('./cloud-helpers');
const out = process.argv[2] || require('os').tmpdir();
const DAN = 'your.address@gmail.com', BROTHER = 'brother.address@gmail.com', STRANGER = 'stranger@gmail.com';

(async () => {
  await setRules(newRules);
  const { url, errors, computer, done } = await setUp();
  const own = {
    version: 1, locations: [{ id: 'L1', name: 'Bin A' }], sets: [{ id: 'S1', setNumber: '1-1', name: 'Castle', copies: 1, status: 'complete' }],
    holdings: [{ id: 'H1', partNumber: '3001', partName: 'Brick 2 x 4', colorID: 5, colorName: 'Red', quantity: 10, source: 'loose', locationID: 'L1', addedAt: '2026-01-01' },
      { id: 'H2', partNumber: '3002', partName: 'Brick 2 x 3', colorID: 5, colorName: 'Red', quantity: 3, source: '1-1', locationID: null, addedAt: '2026-01-01' }]
  };

  // Someone who isn't on the list
  const stranger = await computer(own);
  await signIn(stranger, STRANGER);
  await stranger.waitForSelector('#share-error');
  check(/isn't allowed/.test(await stranger.textContent('#share-error')), 'a stranger is told the account is not allowed');
  check(await qty(stranger, '3001') === 10 && await stranger.evaluate(() => !!localStorage.getItem('brickcatalog.v1')), "the stranger's own parts are untouched");
  const tryAccess = page => page.evaluate(async () => {
    const d = firebase.firestore().collection('catalog').doc('main').collection('shards');
    const code = p => p.then(() => 'allowed', e => e.code);
    return [await code(d.get({ source: 'server' })), await code(d.doc('00').set({ r: {} })), await code(firebase.firestore().doc('other/x').set({ a: 1 }))].join();
  });
  const none = 'permission-denied,permission-denied,permission-denied';
  check(await tryAccess(stranger) === none, 'signed out: no reading or writing');

  // Dan: parts from before sharing go up by themselves, because the shared collection is empty
  const dan = await computer(own);
  check(/Sign in to share/.test(await dan.textContent('#account')) && await qty(dan, '3001') === 10, 'signed out, the app works as before');
  await signIn(dan, DAN); await saved(dan);
  check(await qty(dan, '3001') === 10 && await dan.evaluate(() => Store.data.sets.length === 1 && Store.data.locations.length === 1), 'existing parts are in the shared collection');
  check(await dan.evaluate(() => !localStorage.getItem('brickcatalog.v1') && JSON.parse(Store.asideCopy()).holdings.length === 2), 'and the old list is kept aside');
  check(await dan.evaluate(() => firebase.firestore().doc('other/x').set({ a: 1 }).then(() => 'allowed', e => e.code)) === 'permission-denied', 'even Dan can only write to the catalog');
  await dan.waitForFunction(() => /10|13/.test(document.querySelector('#parts-title').textContent));
  await dan.screenshot({ path: out + '/cloud-ready.png' });

  // A stranger signed in directly, now that there is something to see
  await stranger.evaluate(() => { Cloud.probe = new Promise(r => firebase.auth().onIdTokenChanged(u => u && r())); });
  const probe = stranger.evaluate(async () => {
    await Cloud.probe;
    const d = firebase.firestore().collection('catalog').doc('main').collection('shards');
    return d.get({ source: 'server' }).then(() => 'allowed', e => e.code);
  });
  await signIn(stranger, STRANGER);
  check(await probe === 'permission-denied', 'a signed-in stranger cannot read the collection');
  const fake = await computer(null);
  await signIn(fake, DAN + '.example.com');
  await fake.waitForSelector('#share-error');
  check(true, 'a look-alike address is refused');
  // The emulator takes unsigned tokens, so an unconfirmed address can be tried straight against the rules.
  const readAs = async (email, verified) => {
    const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url');
    const token = b64({ alg: 'none', typ: 'JWT' }) + '.' + b64({ sub: 'u', user_id: 'u', aud: 'demo-brick', iss: 'https://securetoken.google.com/demo-brick',
      iat: 1, exp: 4e9, email, email_verified: verified, firebase: { sign_in_provider: 'google.com', identities: {} } }) + '.';
    return (await fetch('http://127.0.0.1:8085/v1/projects/demo-brick/databases/(default)/documents/catalog/main/shards', { headers: { Authorization: 'Bearer ' + token } })).status;
  };
  check([await readAs(DAN, true), await readAs(BROTHER, true), await readAs(DAN, false), await readAs(STRANGER, true)].join() === '200,200,403,403', 'rules: both people, only with a confirmed address');

  // Brother, on a computer with overlapping parts of his own
  const bro = await computer({
    version: 1, locations: [{ id: 'X1', name: 'bin a' }, { id: 'X2', name: 'Attic' }],
    sets: [{ id: 'X3', setNumber: '1-1', name: 'Castle', copies: 1, status: 'complete' }],
    holdings: [{ id: 'X4', partNumber: '3001', partName: 'Brick 2 x 4', colorID: 5, colorName: 'Red', quantity: 4, source: 'loose', locationID: 'X1' },
      { id: 'X5', partNumber: '3002', partName: 'Brick 2 x 3', colorID: 5, colorName: 'Red', quantity: 3, source: '1-1', locationID: null },
      { id: 'X6', partNumber: '3003', partName: 'Brick 2 x 2', colorID: 5, colorName: 'Red', quantity: 7, source: 'loose', locationID: 'X2' }]
  });
  await signIn(bro, BROTHER); await state(bro, 'deciding');
  check(/11 pieces, 1 location/.test(await bro.textContent('#main')) && /1 set is in both/.test(await bro.textContent('#main')), 'asked first, with what it would add');
  await bro.screenshot({ path: out + '/cloud-deciding.png' });
  await bro.reload(); await state(bro, 'deciding');
  check(await qty(dan, '3003') === 0, 'nothing is added before the answer, even after a reload');
  await bro.click('#jn-add'); await saved(bro);
  check(await until(dan, '3001', 14) && await until(dan, '3003', 7) && await qty(dan, '3002') === 3, 'added: same bin counts together, set not doubled');
  check(await dan.evaluate(() => Store.data.locations.map(l => l.name).sort().join()) === 'Attic,Bin A', 'same-named bins become one');

  // Both at once
  const add = (page, n) => page.evaluate(n => { Store.addLoose({ partNumber: '3001', partName: 'Brick 2 x 4', colorID: 5, colorName: 'Red', quantity: n, locationID: 'L1' }); }, n);
  await Promise.all([add(dan, 100), add(bro, 1000), add(dan, 1)]);
  check(await until(dan, '3001', 1115) && await until(bro, '3001', 1115), 'adding to the same bin at the same moment: both count');

  // Quick adds: a late message from the cloud never shows an older count
  const drops = await dan.evaluate(async () => {
    const total = () => Store.data.holdings.reduce((s, h) => s + h.quantity, 0);
    let last = total(), drops = 0;
    Store.onChange(() => { if (total() < last) drops++; last = total(); });
    for (let i = 0; i < 60; i++) { Store.addLoose({ partNumber: 'q', partName: 'Quick', quantity: 1 }); await new Promise(r => setTimeout(r, Math.random() * 25)); }
    return drops;
  });
  check(drops === 0 && await until(bro, 'q', 60), 'quick adds never jump back (' + drops + ')');

  // Reloading right after saves, before or after the answer: each counts once
  let want = 100;
  await dan.evaluate(() => { Store.addLoose({ partNumber: 'r', partName: 'Reload', quantity: 100 }); }); await until(bro, 'r', 100);
  for (let i = 0; i < 12; i++) {
    await dan.evaluate(() => { Store.addLoose({ partNumber: 'r', partName: 'Reload', quantity: 1 }); });
    want++;
    if (i % 2) await until(bro, 'r', want); else await dan.waitForTimeout(i * 5);
    await dan.reload(); await saved(dan);
  }
  await dan.waitForTimeout(300);
  check(await until(dan, 'r', want) && await until(bro, 'r', want), 'reloading right after a save: every save counts exactly once');

  await dan.evaluate(() => { Store.addLoose({ partNumber: 'r', partName: 'Reload', quantity: 1 }); location.reload(); }).catch(() => {});
  want++;
  check(await until(bro, 'r', want), 'even in the same instant');
  await dan.waitForFunction(() => window.Cloud && Cloud.sync === 'saved' && !Object.keys(localStorage).some(k => k.includes('unsent')));
  check(true, 'and nothing is left waiting');

  // Taking the same pieces out at once goes below zero between them; counting on from there is right
  await Promise.all([dan, bro].map(p => p.evaluate(() => { const h = Store.data.holdings.find(h => h.partNumber === 'r'); Store.updateHolding(h.id, { quantity: h.quantity - 80 }); })));
  check(await until(dan, 'r', 0) && await until(bro, 'r', 0), 'both taking out the same pieces: shows none, not less');
  await saved(dan); await saved(bro);
  await dan.evaluate(() => { Store.addLoose({ partNumber: 'r', partName: 'Reload', quantity: 7 }); });
  check(await until(bro, 'r', 7) && await until(dan, 'r', 7), 'and adding 7 then makes 7');

  // One person's edit form is open while the other adds
  await dan.click('#parts-list .row:has-text("Brick 2 x 4")'); await dan.click('#dock #part-places .row');
  await dan.fill('#f-notes', 'sorted'); await dan.fill('#f-qty', '1110');
  await add(bro, 50); await until(dan, '3001', 1165);
  check(await dan.inputValue('#f-notes') === 'sorted', 'an open form keeps what was typed');
  await dan.click('#part-form button[type=submit]');
  check(await until(bro, '3001', 1160) && await bro.evaluate(() => Store.data.holdings.find(h => h.id === 'H1').notes) === 'sorted', "saving it keeps the other person's addition");

  // Half-typed text on a screen survives the other person's change
  await bro.click('#tabs a[href="#locations"]'); await bro.fill('#loc-name', 'Garage sh');
  await dan.evaluate(() => { Store.addLocation('Bin B'); });
  await bro.waitForSelector('#loc-list .row:has-text("Bin B")');
  await bro.keyboard.type('elf');
  check(await bro.inputValue('#loc-name') === 'Garage shelf', 'typing goes on while the list updates');

  // Offline, on both sides, then back
  await dan.context().setOffline(true); await bro.context().setOffline(true);
  await add(dan, 5); await add(bro, 7);
  await dan.evaluate(() => { Store.updateHolding('H1', { notes: 'from Dan' }); });
  await bro.evaluate(() => { Store.updateHolding('H1', { isEstimate: true }); });
  check(await qty(dan, '3001') === 1165, 'offline changes show right away');
  await dan.context().setOffline(false); await bro.context().setOffline(false);
  check(await until(dan, '3001', 1172) && await until(bro, '3001', 1172), 'back online: both offline additions count');
  await saved(dan); await saved(bro);
  await dan.waitForFunction(() => { const h = Store.data.holdings.find(x => x.id === 'H1'); return h.isEstimate && h.notes === 'from Dan'; });
  check(true, 'different fields of one entry changed offline both stay');

  // Deleting while the other edits: stays deleted, and leaves nothing odd behind
  await Promise.all([dan.evaluate(() => Store.deleteHolding(Store.data.holdings.find(h => h.partNumber === '3003').id)),
    bro.evaluate(() => { Store.updateHolding(Store.data.holdings.find(h => h.partNumber === '3003').id, { notes: 'x' }); })]);
  await dan.waitForTimeout(800);
  check(await qty(dan, '3003') === 0 && await qty(bro, '3003') === 0 && await bro.evaluate(() => Store.data.holdings.every(h => h.partNumber !== '?')), 'deleted while being edited: gone for both');

  // Reload, a second tab, and few reads
  await dan.reload(); await saved(dan);
  check(await qty(dan, '3001') === 1172, 'still signed in after a reload');
  const tab = await dan.context().newPage(); await tab.goto(url); await saved(tab);
  await add(tab, 1);
  check(await until(dan, '3001', 1173), 'a second tab stays in step');
  await tab.close();

  // A big set: every part arrives, in few documents
  await dan.evaluate(() => { Store.importSet({ setNumber: '9-1', name: 'Big' }, Array.from({ length: 3000 }, (_, i) =>
    ({ partNumber: 'p' + i, partName: 'Part number ' + i, colorID: 1, colorName: 'Blue', colorRGB: '0055BF', imageURL: 'https://cdn.rebrickable.com/media/parts/x' + i + '.jpg', quantity: 2 })), false, {}); });
  await bro.waitForFunction(() => Store.data.holdings.length > 3000);
  check(await bro.evaluate(() => Store.data.sets.some(s => s.setNumber === '9-1')), 'a set of 3,000 kinds arrives whole');
  const docs = await bro.evaluate(() => firebase.firestore().collection('catalog').doc('main').collection('shards').get().then(s => [s.size, Math.max(...s.docs.map(d => JSON.stringify(d.data()).length))]));
  check(docs[0] <= 64 && docs[1] < 200000, 'stored in ' + docs[0] + ' documents, the biggest ' + Math.round(docs[1] / 1000) + ' KB');

  // A set in pieces: both log the same part at the same moment, and nothing counts twice
  await dan.evaluate(() => { window.pieced = Store.importSet({ setNumber: '5-1', name: 'Mixed in' }, [{ partNumber: 'm1', partName: 'M', colorID: 1, colorName: 'Blue', quantity: 10 }], false, { status: 'parted' }).set.id; });
  await bro.waitForFunction(() => Store.data.sets.some(s => s.setNumber === '5-1'));
  const m1 = page => page.waitForFunction(() => {
    const s = Store.data.sets.find(s => s.setNumber === '5-1'), r = Store.setSummary(s.id);
    return [r.found, r.missing, r.lost, Store.entries().filter(h => h.partNumber === 'm1').reduce((a, h) => a + h.quantity, 0)].join() === window.want;
  }).then(() => true, () => false);
  const expect = async want => { for (const p of [dan, bro]) await p.evaluate(w => { window.want = w; }, want); return await m1(dan) && await m1(bro); };
  check(await expect('0,10,0,10'), 'a set in pieces arrives with its parts list');
  const logged = (page, n) => page.evaluate(n => { Store.addLoose({ partNumber: 'm1', partName: 'M', colorID: 1, colorName: 'Blue', quantity: n, locationID: 'L1' }); }, n);
  await Promise.all([logged(dan, 3), logged(bro, 4)]);
  check(await expect('7,3,0,10'), 'both log found pieces at once: all count, the total stays');
  await Promise.all([dan, bro].map(p => p.evaluate(() => Store.markGone([{ setID: Store.data.sets.find(s => s.setNumber === '5-1').id, key: 'm1|1', count: 1 }]))));
  check(await expect('7,1,2,8'), 'both report a lost piece at once: both count');
  await bro.evaluate(() => { Store.deleteSet(Store.data.sets.find(s => s.setNumber === '5-1').id, false); });
  await dan.waitForFunction(() => !Store.data.needs.length);
  check(await qty(dan, 'm1') === 7, 'deleted: its parts list goes too, and found pieces stay');

  // Restore replaces it for everyone
  await dan.evaluate(d => Store.importJSON(d), JSON.stringify(own));
  await bro.waitForFunction(() => Store.data.holdings.length === 2);
  check(await qty(bro, '3001') === 10, 'restoring a backup replaces the shared collection');

  await saved(dan);

  // Signing out
  await dan.click('#account'); await dan.screenshot({ path: out + '/cloud-settings.png' });
  await dan.click('#sign-out'); await state(dan, 'signedOut');
  check(await dan.evaluate(() => Store.data.holdings.length) === 0, "signed out: the shared parts aren't shown");
  await add(dan, 6);
  check(await qty(bro, '3001') === 10, 'parts added while signed out stay in this browser');
  await signIn(dan, DAN); await state(dan, 'deciding');
  await dan.click('#jn-skip'); await saved(dan);
  check(await qty(dan, '3001') === 10, 'choosing only the shared collection adds nothing');

  await dan.setViewportSize({ width: 390, height: 844 }); await dan.click('#tabs a[href="#parts"]');
  check(!await dan.evaluate(() => document.documentElement.scrollWidth > innerWidth), 'fits a phone');
  await dan.screenshot({ path: out + '/cloud-narrow.png' });
  check(!errors.length, 'no JS errors ' + JSON.stringify(errors));
  await done();
})().catch(e => { console.error(e); process.exit(1); });
