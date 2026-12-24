// Test that a published update arrives, from a server that lets browsers keep files for 10 minutes like GitHub Pages.
// Run from the repository's folder: node web/test/update.js [folder for screenshots]   (needs the playwright package)
const { chromium } = require('playwright');
const { execFileSync } = require('child_process');
const http = require('http'), fs = require('fs'), os = require('os'), path = require('path');
const out = process.argv[2] || os.tmpdir();
const check = (ok, msg) => { console.log((ok ? 'ok: ' : 'FAIL: ') + msg); if (!ok) process.exitCode = 1; };
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.txt': 'text/plain' };
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'site-'));
let site = '';
const publish = version => {
  site = path.join(tmp, version);
  execFileSync('sh', ['.github/build-site.sh', site, version], { cwd: path.resolve(__dirname, '../..') });
  fs.writeFileSync(path.join(site, 'firebase-config.js'), 'var FIREBASE_CONFIG = null;');
  fs.appendFileSync(path.join(site, 'app.js'), `\nwindow.RUNNING = "${version}";`);
};
const server = http.createServer((req, res) => {
  const f = path.join(site, req.url.split('?')[0].replace(/^\/$/, '/index.html'));
  if (!fs.existsSync(f)) { res.statusCode = 404; return res.end(); }
  res.setHeader('Content-Type', types[path.extname(f)] || 'text/plain');
  res.setHeader('Cache-Control', 'max-age=600');
  res.end(fs.readFileSync(f));
});
(async () => {
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${server.address().port}/`;
  const browser = await chromium.launch(), page = await (await browser.newContext()).newPage(), errors = [];
  page.on('pageerror', e => errors.push(e.message));
  const running = () => page.evaluate(() => window.RUNNING);
  const go = f => f.catch(() => {}); // the fonts can't be reached in a cloud session
  publish('one'); await go(page.goto(url, { waitUntil: 'domcontentloaded' }));
  await page.waitForTimeout(500);
  check(await running() === 'one' && !(await page.isVisible('#new-version')), 'the newest version says nothing');
  publish('two');
  await go(page.goto('about:blank')); await go(page.goto(url, { waitUntil: 'domcontentloaded' }));
  check(await running() === 'one', 'opened again: the browser may still use the page it kept');
  await page.waitForSelector('#new-version:not([hidden])'); check(true, 'but then it says that a new version is ready');
  await page.screenshot({ path: out + '/80-new-version.png' });
  await page.click('#new-version-ok'); await page.waitForFunction(() => window.RUNNING === 'two'); check(true, 'and its button loads it');
  await page.waitForTimeout(500); check(!(await page.isVisible('#new-version')), 'after that, nothing more to say');
  publish('three'); await go(page.reload({ waitUntil: 'domcontentloaded' }));
  check(await running() === 'three', 'an ordinary refresh loads the new version: ' + await running());
  // What went wrong before: without the version in the addresses
  const plain = () => fs.writeFileSync(path.join(site, 'index.html'), fs.readFileSync(path.join(site, 'index.html'), 'utf8').replace(/\?v=\w+/g, ''));
  publish('four'); plain(); await go(page.reload({ waitUntil: 'domcontentloaded' })); const before = await running();
  publish('five'); plain(); await go(page.reload({ waitUntil: 'domcontentloaded' }));
  check(before === 'four' && await running() === 'four', 'without versioned addresses, a refresh keeps the old scripts');
  check(!errors.length, 'no JS errors ' + errors);
  await browser.close(); server.close(); fs.rmSync(tmp, { recursive: true });
})().catch(e => { console.error(e); process.exit(1); });
