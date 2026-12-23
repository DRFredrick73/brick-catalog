// What the sharing tests have in common: the app served over http, connected to Firebase's emulators.
const { chromium } = require('playwright');
const http = require('http');
const fs = require('fs');
const path = require('path');
const root = path.resolve(__dirname, '..');
const FIRESTORE = 'http://127.0.0.1:8085';
const check = (ok, msg) => { console.log((ok ? 'ok: ' : 'FAIL: ') + msg); if (!ok) process.exitCode = 1; };
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
const config = `var FIREBASE_CONFIG = { apiKey: "fake", authDomain: "localhost", projectId: "demo-brick" };
window.FIREBASE_TEST = function (auth, db) {
  auth.useEmulator("http://127.0.0.1:9099", { disableWarnings: true }); db.useEmulator("127.0.0.1", 8085);
};`;
const server = http.createServer((req, res) => {
  const f = req.url.split(/[?#]/)[0].replace(/^\/$/, '/index.html');
  if (f === '/firebase-config.js') { res.setHeader('Content-Type', types['.js']); return res.end(config); }
  const p = path.join(root, f);
  if (!p.startsWith(root) || !fs.existsSync(p)) { res.statusCode = 404; return res.end(); }
  res.setHeader('Content-Type', types[path.extname(p)] || 'text/plain');
  res.end(fs.readFileSync(p));
});

async function setUp() {
  await fetch(FIRESTORE + '/emulator/v1/projects/demo-brick/databases/(default)/documents', { method: 'DELETE' });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const url = `http://localhost:${server.address().port}/`;
  const browser = await chromium.launch();
  const errors = [];
  // Each person on their own computer. own: a collection already in that browser.
  const computer = async (own, settings) => {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    await ctx.route(/fonts\.g/, r => r.abort());
    const page = await ctx.newPage();
    page.setDefaultTimeout(15000);
    page.on('pageerror', e => errors.push(e.message));
    await page.addInitScript(([own, settings]) => {
      if (location.protocol === 'about:' || localStorage.getItem('seeded')) return;
      localStorage.setItem('seeded', '1');
      if (own) localStorage.setItem('brickcatalog.v1', JSON.stringify(own));
      if (settings) localStorage.setItem('brickcatalog.settings', JSON.stringify(settings));
    }, [own, settings]);
    await page.goto(url);
    await page.waitForFunction(() => window.firebase && firebase.apps.length && Cloud.state === 'signedOut');
    return page;
  };
  return { url, browser, errors, computer, done: async () => { await browser.close(); server.close(); } };
}
const signIn = (page, email) => page.evaluate(email => firebase.auth().signInWithCredential(
  firebase.auth.GoogleAuthProvider.credential(JSON.stringify({ sub: email, email, email_verified: true }))).then(() => {}, e => e.message), email);
const state = (page, s) => page.waitForFunction(s => Cloud.state === s, s);
const saved = page => page.waitForFunction(() => Cloud.state === 'ready' && Cloud.sync === 'saved');
const qty = (page, part) => page.evaluate(p => Store.data.holdings.filter(h => h.partNumber === p).reduce((s, h) => s + h.quantity, 0), part);
const until = (page, part, n) => page.waitForFunction(([p, n]) => Store.data.holdings.filter(h => h.partNumber === p).reduce((s, h) => s + h.quantity, 0) === n, [part, n])
  .then(() => true, () => false);
const setRules = async content => {
  const r = await fetch(FIRESTORE + '/emulator/v1/projects/demo-brick:securityRules', { method: 'PUT', body: JSON.stringify({ rules: { files: [{ name: 'r', content }] } }) });
  if (!r.ok) throw new Error('rules refused: ' + await r.text());
};
const newRules = fs.readFileSync(path.join(root, '..', 'firestore.rules'), 'utf8');
module.exports = { setUp, signIn, state, saved, qty, until, check, setRules, newRules };
