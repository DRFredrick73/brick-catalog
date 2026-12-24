// Several collections, each with its own members, and a Rebrickable key per person. Starts on the
// first version of the rules, like the live site did. Run it the way cloud.js says.
const { setUp, signIn, state, saved, qty, until, check, setRules, newRules } = require('./cloud-helpers');
const out = process.argv[2] || require('os').tmpdir();
const DAN = 'your.address@gmail.com', BROTHER = 'brother.address@gmail.com', ALICE = 'alice@gmail.com';
const oldRules = `rules_version = '2';
service cloud.firestore { match /databases/{database}/documents { match /catalog/{document=**} {
  allow read, write: if request.auth != null && request.auth.token.email_verified == true
    && request.auth.token.email in ['${DAN}', '${BROTHER}']; } } }`;
const add = (page, part, n) => page.evaluate(([p, n]) => { Store.addLoose({ partNumber: p, partName: 'Part ' + p, quantity: n }); }, [part, n]);
const current = page => page.evaluate(() => Cloud.current.name);
const names = page => page.evaluate(() => Cloud.projects.map(p => p.name).join());
const settings = async page => { await page.click('#tabs a[href="#settings"]'); await page.waitForSelector('#collections'); };
// Tries something straight against the database, past the app.
const attempt = (page, code) => page.evaluate(code => new Function('db', 'V', 'return ' + code)(firebase.firestore(), firebase.firestore.FieldValue)
  .then(r => 'allowed', e => e.code), code);

(async () => {
  await setRules(oldRules);
  const { errors, computer, done } = await setUp();

  // ---- Before Dan pastes the new rules: everything works as it did
  const dan = await computer(null, { apiKey: 'dankey' });
  await signIn(dan, DAN); await saved(dan);
  await add(dan, '3001', 10); await saved(dan);
  const bro = await computer(null);
  await signIn(bro, BROTHER);
  check(await until(bro, '3001', 10), 'old rules: the shared collection still works for both');
  await settings(dan); await dan.waitForSelector('#old-rules');
  check(!await dan.$('#new-collection') && await dan.evaluate(() => Store.browserKey()) === 'dankey', "old rules: new things wait, and the key stays in the browser");

  // ---- The rules change while both have the app open
  await setRules(newRules);
  await add(dan, '3001', 1);
  check(await until(bro, '3001', 11), 'new rules, app still open: nobody is locked out');
  await dan.reload(); await saved(dan);
  check(await qty(dan, '3001') === 11, 'new rules, after a reload: same parts');
  await bro.reload(); await saved(bro);

  // ---- Keys
  await dan.waitForFunction(() => Store.browserKey() === '' && Store.getSetting('apiKey', '') === 'dankey');
  check(true, "Dan's key moved from the browser to the account");
  const danWork = await computer(null);
  await signIn(danWork, DAN); await saved(danWork);
  await danWork.waitForFunction(() => Store.getSetting('apiKey', '') === 'dankey');
  await settings(danWork);
  check(await danWork.inputValue('#api-key') === 'dankey', 'and is there on another computer');
  await danWork.fill('#api-key', 'dankey2');
  await dan.waitForFunction(() => Store.getSetting('apiKey', '') === 'dankey2');
  check(await danWork.evaluate(() => !/dankey/.test(localStorage.getItem('brickcatalog.settings'))), "a changed key follows, and isn't in the browser's own settings");
  check(await bro.evaluate(() => Store.getSetting('apiKey', '')) === '', "the brother doesn't get Dan's key");
  const danID = await dan.evaluate(() => firebase.auth().currentUser.uid);
  check(await attempt(bro, `db.doc('users/${danID}').get({source:'server'})`) === 'permission-denied' &&
    await attempt(bro, `db.doc('users/${danID}').set({apiKey:'x'})`) === 'permission-denied' &&
    await attempt(bro, `db.collection('users').get({source:'server'})`) === 'permission-denied', 'and cannot read or change it');

  // ---- A collection of Dan's own
  await settings(dan);
  check(/Everyone who can sign in/.test(await dan.textContent('#collections')) && !await dan.isVisible('#switcher'), 'one collection: listed, no switcher');
  await dan.fill('#nc-name', 'My house'); await dan.click('#new-collection button');
  await dan.waitForFunction(() => Cloud.current.name === 'My house' && Cloud.state === 'ready');
  check(await qty(dan, '3001') === 0 && await dan.isVisible('#switcher'), 'a new collection opens empty, and the switcher appears');
  await add(dan, '9999', 5); await dan.evaluate(() => { Store.addLocation('Desk'); }); await saved(dan);
  const mine = await dan.evaluate(() => Cloud.project);
  await dan.waitForTimeout(500);
  check(await names(bro) === 'Shared collection' && await qty(bro, '9999') === 0, "the brother doesn't see it");
  const tries = [`db.doc('catalog/${mine}').get({source:'server'})`, `db.collection('catalog/${mine}/shards').get({source:'server'})`,
    `db.doc('catalog/${mine}/shards/00').set({r:{}})`, `db.doc('catalog/${mine}').update({members:['${DAN}','${BROTHER}']})`,
    `db.doc('catalog/${mine}').update({members:V.arrayUnion('${BROTHER}')})`, `db.doc('catalog/${mine}').delete()`,
    `db.doc('catalog/${mine}').set({name:'x',owner:'${BROTHER}',members:['${BROTHER}']})`, `db.collection('catalog').get({source:'server'})`,
    `db.collectionGroup('shards').get({source:'server'})`,
    `db.collection('catalog').where('members','array-contains','${DAN}').get({source:'server'})`,
    `db.collection('catalog').add({name:'x',owner:'${DAN}',members:['${DAN}']})`];
  const results = [];
  for (const t of tries) results.push(await attempt(bro, t));
  check(results.every(r => r === 'permission-denied'), 'going around the app, the brother cannot read, change, join, delete or list it: ' + results.filter(r => r !== 'permission-denied').length + ' got through');

  // Switching
  await dan.click('#tabs a[href="#parts"]'); await dan.click('#side-bins a:has-text("Desk")');
  await dan.selectOption('#project', { label: 'Shared collection' }); await saved(dan);
  check(await qty(dan, '3001') === 11 && await qty(dan, '9999') === 0 && /^11 parts/.test(await dan.textContent('#parts-title')), 'switching shows the other one, with the bin filter cleared');
  await add(dan, '3001', 1); await dan.selectOption('#project', { label: 'My house' });
  check(await until(bro, '3001', 12) && await until(dan, '9999', 5), 'a change made right before switching still arrives, in the right collection');
  await dan.reload(); await saved(dan);
  check(await current(dan) === 'My house', 'a reload opens the same one');
  await dan.screenshot({ path: out + '/collections-parts.png' });

  // Offline: both collections open from the browser's copy
  await dan.context().setOffline(true);
  await dan.selectOption('#project', { label: 'Shared collection' }); await state(dan, 'ready');
  check(await qty(dan, '3001') === 12, 'offline, switching works');
  await add(dan, '3001', 3);
  await dan.context().setOffline(false);
  check(await until(bro, '3001', 15), 'and changes made there arrive later');
  await saved(dan);

  // ---- Build lists: shared, and looking in a second collection
  const tiles = page => page.$$eval('#list-stats .value', v => v.map(x => x.textContent).join());
  const want = (partNumber, quantity) => ({ partNumber, quantity, partName: 'Part ' + partNumber, colorID: -1, colorName: 'Unknown', colorRGB: '', imageURL: '' });
  const listID = await dan.evaluate(lines => Store.addList({ name: 'Castle' }, lines).id, [want('3001', 20), want('9999', 7)]);
  await bro.waitForFunction(() => Store.data.lists.length === 1 && Store.data.wants.length === 2);
  for (const p of [dan, bro]) { await p.evaluate(id => { location.hash = 'list-' + id; }, listID); await p.waitForSelector('#list-stats'); }
  check(await tiles(bro) === '27,0,15,12', 'a build list reaches the other person: ' + await tiles(bro));
  await dan.check(`[data-coll="${mine}"]`); await dan.waitForFunction(() => /My house/.test(document.querySelector('#want-list').textContent));
  check(await tiles(dan) === '27,0,20,7', 'it can look in a second collection too: ' + await tiles(dan));
  check(await qty(dan, '9999') === 0 && await current(dan) === 'Shared collection', 'without opening it or copying from it');
  await dan.screenshot({ path: out + '/collections-list.png' });
  await bro.waitForFunction(() => /1 collection you aren't in/.test(document.querySelector('#main').textContent));
  check(await tiles(bro) === '27,0,15,12' && !/My house/.test(await bro.textContent('#main')), "someone who isn't in it sees neither its pieces nor its name");
  await Promise.all([dan, bro].map(p => p.evaluate(([id, line]) => { Store.addWants(id, [line]); }, [listID, want('3001', 2)])));
  for (const p of [dan, bro]) await p.waitForFunction(() => Store.data.wants.find(w => w.partNumber === '3001').quantity === 24);
  check(true, 'two people adding to a list at once both count');
  await Promise.all([[dan, '1-1'], [bro, '2-1']].map(([p, n]) => p.evaluate(([id, n]) => { Store.addWants(id, [], { setNumber: n, name: 'Set ' + n }); }, [listID, n])));
  for (const p of [dan, bro]) await p.waitForFunction(id => Store.listSets(id).length === 2, listID);
  await bro.evaluate(id => { Store.addWants(id, [], { setNumber: '1-1', name: 'Set 1-1' }); }, listID);
  await dan.waitForFunction(id => Store.listSets(id).find(s => s.setNumber === '1-1').copies === 2, listID);
  check(true, 'two people adding a set each: both see both');
  await dan.evaluate(id => Store.updateList(id, { picture: 'data:image/jpeg;base64,' + 'A'.repeat(59000) }), listID);
  await bro.waitForFunction(id => Store.list(id).picture.length > 59000 && document.querySelector('.collage.own'), listID);
  check(true, 'a picture of your own reaches the others');
  await bro.evaluate(id => Store.deleteList(id), listID);
  await dan.waitForFunction(() => !Store.data.lists.length && !Store.data.wants.length && !Store.data.listSets.length && /List not found/.test(document.querySelector('#main').textContent));
  check(await qty(dan, '3001') === 15, 'deleting it leaves the parts alone');
  // ---- Many pieces at once: one person's upload, undone by the other while the first adds more
  const up = await dan.evaluate(lines => Store.addUpload({ name: 'photo.csv' }, lines, null).upload.id, [want('3001', 6), want('8888', 4)]);
  await bro.waitForFunction(() => Store.uploads().length === 1 && Store.data.holdings.some(h => h.partNumber === '8888'));
  check(await qty(bro, '8888') === 4 && await qty(bro, '3001') === 21, 'an upload reaches the other person');
  await Promise.all([bro.evaluate(id => { Store.undoUpload(id); }, up), dan.evaluate(line => { Store.addUpload({ name: 'more' }, [line], null); }, want('7777', 3))]);
  for (const p of [dan, bro]) await p.waitForFunction(() => Store.uploads().length === 1 && Store.uploads()[0].name === 'more' && !Store.data.holdings.some(h => h.partNumber === '8888'));
  check(await qty(dan, '3001') === 15 && await qty(bro, '7777') === 3, 'and can be undone by them, without touching what was added meanwhile');
  await dan.evaluate(() => { Store.undoUpload(Store.uploads()[0].id); }); await bro.waitForFunction(() => !Store.uploads().length);
  await saved(dan); await saved(bro);

  // ---- Members
  await dan.selectOption('#project', { label: 'My house' }); await saved(dan); await settings(dan);
  await dan.click('#collections .row:has-text("My house") [data-edit]');
  await dan.fill('#ec-email', 'nonsense'); await dan.click('#ec-add');
  check(await dan.isVisible('#ec-error'), 'an address with a mistake is refused');
  await dan.fill('#ec-email', 'Brother.Address@gmail.com'); await dan.screenshot({ path: out + '/collections-people.png' });
  await dan.click('#ec-form button[type=submit]');
  await bro.waitForFunction(() => Cloud.projects.length === 2);
  check(await current(bro) === 'Shared collection', 'added to a collection: it appears without interrupting');
  await bro.selectOption('#project', { label: 'My house' });
  check(await until(bro, '9999', 5), 'and opens');
  await add(bro, '9999', 2);
  check(await until(dan, '9999', 7), 'members can change parts');
  await settings(bro);
  check(!await bro.$('#collections .row:has-text("My house") [data-edit]') && !!await bro.$('#collections .row:has-text("My house") [data-leave]'), "but aren't offered the owner's buttons");
  check(await attempt(bro, `db.doc('catalog/${mine}').update({name:'x'})`) === 'permission-denied' &&
    await attempt(bro, `db.doc('catalog/${mine}').update({members:['${BROTHER}']})`) === 'permission-denied' &&
    await attempt(bro, `db.doc('catalog/${mine}').update({members:V.arrayUnion('${ALICE}')})`) === 'permission-denied', 'or allowed to do what they do');
  await dan.screenshot({ path: out + '/collections-settings.png' });

  // Taken off while it's open
  await dan.click('#collections .row:has-text("My house") [data-edit]'); await dan.click('[data-out]'); await dan.click('#ec-form button[type=submit]');
  await bro.waitForFunction(() => Cloud.projects.length === 1 && Cloud.state === 'ready');
  check(await current(bro) === 'Shared collection' && await until(bro, '3001', 15) && await qty(bro, '9999') === 0, 'taken off while it was open: moved to the other one');
  check(await attempt(bro, tries[1]) === 'permission-denied', 'and shut out');

  // Taken off while away
  await dan.evaluate(([id, m]) => Cloud.update(id, { members: m }), [mine, [DAN, BROTHER]]);
  await bro.waitForFunction(() => Cloud.projects.length === 2);
  await bro.selectOption('#project', { label: 'My house' }); await saved(bro);
  await bro.goto('about:blank');
  await dan.evaluate(([id, m]) => Cloud.update(id, { members: m }), [mine, [DAN]]);
  await bro.goBack(); await bro.waitForFunction(() => window.Cloud && Cloud.state === 'ready' && Cloud.projects.length === 1 && Cloud.current.name === 'Shared collection');
  check(await until(bro, '3001', 15), 'taken off while away: opens the other one next time');

  // Leaving
  await dan.evaluate(([id, m]) => Cloud.update(id, { members: m }), [mine, [DAN, BROTHER]]);
  await bro.waitForFunction(() => Cloud.projects.length === 2);
  await settings(bro); await bro.click('[data-leave]'); await bro.click('#cf-ok');
  await dan.waitForFunction(id => Cloud.projects.find(p => p.id === id).members.length === 1, mine);
  check(await names(bro) === 'Shared collection', 'a member can leave');

  // ---- Members for the first collection, which was open to everyone
  await dan.click('#collections .row:has-text("Shared collection") [data-edit]');
  check(/only the people listed here can/.test(await dan.textContent('#dialog-body')), 'the first collection: warned before it closes to others');
  await dan.fill('#ec-name', 'Family bricks'); await dan.fill('#ec-email', BROTHER); await dan.click('#ec-form button[type=submit]');
  await bro.waitForFunction(() => Cloud.current.name === 'Family bricks');
  await dan.selectOption('#project', { label: 'Family bricks' });
  await saved(dan); await saved(bro); await add(bro, '3001', 5);
  check(await until(dan, '3001', 20), 'it keeps its parts, and both people');

  // A third person, once let in to the app: sees nobody else's collections
  await setRules(newRules.replace(`'${BROTHER}'`, `'${BROTHER}', '${ALICE}'`));
  const alice = await computer({ version: 1, locations: [], sets: [], holdings: [{ id: 'A1', partNumber: 'a', partName: 'A', quantity: 4 }] });
  await signIn(alice, ALICE); await state(alice, 'none');
  check(/aren't in a collection yet/.test(await alice.textContent('#main')), 'someone new starts with none');
  check(await attempt(alice, `db.doc('catalog/main').get({source:'server'})`) === 'permission-denied' &&
    await attempt(alice, `db.collection('catalog/main/shards').get({source:'server'})`) === 'permission-denied', "and can't open the family's");
  await alice.fill('#nc-name', "Alice's"); await alice.click('#new-collection button');
  check(await until(alice, 'a', 4), 'their own parts go into the one they start');
  await saved(alice);

  // Own parts in the browser, and two collections to choose from
  const danOld = await computer({ version: 1, locations: [], sets: [], holdings: [{ id: 'B1', partNumber: 'b', partName: 'B', quantity: 6 }] });
  await signIn(danOld, DAN); await state(danOld, 'deciding');
  await danOld.selectOption('#project', { label: 'My house' });
  await danOld.waitForFunction(() => Cloud.state === 'deciding' && Cloud.current.name === 'My house');
  check(/Choose what to do with them in My house/.test(await danOld.textContent('#main')), 'parts from before: asks which collection');
  await danOld.screenshot({ path: out + '/collections-deciding.png' });
  await danOld.click('#jn-add'); await saved(danOld);
  await dan.selectOption('#project', { label: 'My house' });
  check(await until(dan, 'b', 6), 'and puts them there');

  // ---- Who's using the app: only for its owner, the first address in the rules
  await settings(dan); await dan.waitForSelector('#people-now li:has-text("alice")');
  const rows = await dan.$$eval('#people-now li', e => e.map(x => x.textContent).sort());
  check(rows.length === 3 && rows.every(t => /Active now/.test(t)) && /\(you\)/.test(rows[2]), 'the owner sees who is active: ' + rows.length);
  check(/2 others are active/.test(await dan.textContent('#active-now')), 'also under the menu');
  await dan.screenshot({ path: out + '/collections-active.png' });
  await settings(bro);
  check(!await bro.$('#people-now') && !await bro.isVisible('#active-now') && /can see when you last used it/.test(await bro.textContent('#main')), "others don't get the list, and are told about it");
  const broID = await bro.evaluate(() => firebase.auth().currentUser.uid), now = 'V.serverTimestamp()';
  const fakes = [`db.collection('presence').get({source:'server'})`, `db.doc('presence/${danID}').get({source:'server'})`, `db.doc('presence/${broID}').get({source:'server'})`,
    `db.doc('presence/${danID}').set({email:'${BROTHER}',seen:${now}})`, `db.doc('presence/${broID}').set({email:'${DAN}',seen:${now}})`,
    `db.doc('presence/${broID}').set({email:'${BROTHER}',seen:new Date(2030,1,1)})`, `db.doc('presence/${broID}').delete()`];
  const got = [];
  for (const t of fakes) got.push(await attempt(bro, t));
  check(got.every(r => r === 'permission-denied'), "nor can they read it, or fake anyone's: " + got.filter(r => r !== 'permission-denied').length + ' got through');
  check(await attempt(bro, `db.doc('presence/${broID}').set({email:'${BROTHER}',seen:${now}})`) === 'allowed', 'their own, with the real time, is fine');
  await dan.evaluate(() => { const real = Date.now; Date.now = () => real() + 20 * 60000; Cloud.people = Cloud.people.slice(); location.hash = '#parts'; });
  await settings(dan); await dan.waitForSelector('#people-now');
  check(/alice.*Last active (19|20|21) minutes ago/.test(await dan.$$eval('#people-now li', e => e.map(x => x.textContent).join('|'))) && !await dan.isVisible('#active-now'), 'later on: shows when they were last active');
  await dan.reload(); await saved(dan);

  // Deleting
  await settings(dan);
  check(!await dan.$('#collections .row:has-text("Family bricks") [data-remove]'), "the first collection can't be deleted");
  await dan.click('#collections .row:has-text("My house") [data-remove]'); await dan.click('#cf-ok');
  await dan.waitForFunction(() => Cloud.projects.length === 1 && Cloud.state === 'ready' && Cloud.current.name === 'Family bricks');
  await danOld.waitForFunction(() => Cloud.state === 'ready' && Cloud.current.name === 'Family bricks');
  check(await until(danOld, '3001', 20), 'deleting one: every computer moves to the other');

  // Signing out leaves nothing of the account behind
  await dan.waitForTimeout(500); await saved(dan); await dan.click('#sign-out'); await state(dan, 'signedOut');
  check(await dan.evaluate(() => Store.getSetting('apiKey', '') === '' && !Store.data.holdings.length), 'signed out: no key, no parts');
  await signIn(dan, BROTHER); await saved(dan);
  check(await dan.evaluate(() => Store.getSetting('apiKey', '')) === '', "someone else signing in on that computer doesn't get the key");

  await dan.setViewportSize({ width: 390, height: 844 }); await settings(dan);
  check(!await dan.evaluate(() => document.documentElement.scrollWidth > innerWidth), 'fits a phone');
  await dan.screenshot({ path: out + '/collections-narrow.png' });
  check(!errors.length, 'no JS errors ' + JSON.stringify(errors));
  await done();
})().catch(e => { console.error(e); process.exit(1); });
