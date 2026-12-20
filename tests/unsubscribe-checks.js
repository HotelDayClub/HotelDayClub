const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { spawn } = require('child_process');
const Database = require('better-sqlite3');
const Unsubscribe = require('../unsubscribe');

const root = path.join(__dirname, '..');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hdc-unsub-'));
const dbPath = path.join(dir, 'daypass.db');
const port = 3393;
const SECRET = 'unsub-test-secret';

function get(urlPath, headers = {}) {
  return new Promise((resolve, reject) => {
    http.get({ hostname: '127.0.0.1', port, path: urlPath, headers }, res => {
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks).toString() }));
    }).on('error', reject);
  });
}
function post(urlPath, form, headers = {}) {
  const body = new URLSearchParams(form).toString();
  return new Promise((resolve, reject) => {
    const req = http.request({ hostname: '127.0.0.1', port, path: urlPath, method: 'POST', headers: { ...headers, 'Content-Type': 'application/x-www-form-urlencoded', 'Content-Length': Buffer.byteLength(body) } }, res => {
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks).toString() }));
    });
    req.on('error', reject);
    req.end(body);
  });
}
function cookie(res) { return (res.headers['set-cookie'] || []).map(c => c.split(';')[0]).join('; '); }
function start() {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['server.js'], {
      cwd: root,
      env: { ...process.env, PORT: String(port), DB_PATH: dbPath, DATA_DIR: '', ADMIN_PASSWORD: 'unsub-admin', COOKIE_SECRET: SECRET },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let log = '';
    const timer = setTimeout(() => reject(new Error('server did not start\n' + log)), 25000);
    child.stdout.on('data', c => { log += c; if (log.includes('Hotel Day Club demo')) { clearTimeout(timer); resolve(child); } });
    child.stderr.on('data', c => { log += c; });
    child.on('exit', code => reject(new Error('server exited ' + code + '\n' + log)));
  });
}

(async () => {
  // Helper builds a link whose token validates, and a changed token does not.
  const link = Unsubscribe.unsubscribeUrl('Person@Example.com', SECRET);
  assert.ok(link.startsWith('https://www.hoteldayclub.com.au/unsubscribe?e=person%40example.com&t='));
  const tok = new URL(link).searchParams.get('t');
  assert.ok(Unsubscribe.tokenOk('person@example.com', tok, SECRET));
  assert.ok(!Unsubscribe.tokenOk('other@example.com', tok, SECRET));
  assert.ok(!Unsubscribe.tokenOk('person@example.com', tok.slice(0, -1) + (tok.endsWith('0') ? '1' : '0'), SECRET));

  const child = await start();
  try {
    const email = 'leaver@example.com';
    const join = await post('/waitlist', { email, first_name: 'Lea', role: 'guest', marketing: '1' });
    assert.strictEqual(join.status, 303);
    const db = new Database(dbPath);
    assert.ok(db.prepare('SELECT 1 FROM waitlist WHERE email=?').get(email), 'joined');

    const t = Unsubscribe.tokenFor(email, SECRET);
    const bad = await get(`/unsubscribe?e=${encodeURIComponent(email)}&t=${t.slice(0, -2)}zz`);
    assert.strictEqual(bad.status, 400, 'tampered token rejected');
    assert.ok(bad.body.includes('not valid'));

    const page = await get(`/unsubscribe?e=${encodeURIComponent(email)}&t=${t}`);
    assert.strictEqual(page.status, 200);
    assert.ok(page.body.includes('Unsubscribe</button>'));
    assert.ok(!page.body.includes('\u2014'), 'no em dash');
    assert.ok(db.prepare('SELECT 1 FROM waitlist WHERE email=?').get(email), 'GET alone changes nothing');
    assert.ok(!db.prepare('SELECT 1 FROM email_suppression WHERE email=?').get(email), 'GET adds no suppression');

    const badPost = await post('/unsubscribe', { e: email, t: 'nope' });
    assert.strictEqual(badPost.status, 400);
    assert.ok(db.prepare('SELECT 1 FROM waitlist WHERE email=?').get(email));

    const done = await post('/unsubscribe', { e: email, t });
    assert.strictEqual(done.status, 200);
    assert.ok(done.body.includes('unsubscribed'));
    assert.ok(!db.prepare('SELECT 1 FROM waitlist WHERE email=?').get(email), 'unsubscribe removes the row');
    assert.ok(db.prepare('SELECT 1 FROM email_suppression WHERE email=?').get(email), 'suppression recorded');

    // One-click from a mail client: POST with the link query.
    const email2 = 'oneclick@example.com';
    await post('/waitlist', { email: email2, role: 'guest' });
    const oc = await post(`/unsubscribe?e=${encodeURIComponent(email2)}&t=${Unsubscribe.tokenFor(email2, SECRET)}`, { 'List-Unsubscribe': 'One-Click' });
    assert.strictEqual(oc.status, 200);
    assert.ok(db.prepare('SELECT 1 FROM email_suppression WHERE email=?').get(email2), 'one-click suppression');

    // Admin delete with suppress records it; CSV leaves suppressed emails out.
    const email3 = 'adminremoved@example.com';
    await post('/waitlist', { email: email3, role: 'guest' });
    const keep = 'stays@example.com';
    await post('/waitlist', { email: keep, role: 'guest' });
    const login = await post('/admin/login', { user: 'jason', pass: 'unsub-admin' });
    const jar = cookie(login);
    const id3 = db.prepare('SELECT id FROM waitlist WHERE email=?').get(email3).id;
    const del = await post('/admin/waitlist/delete', { id: String(id3), suppress: '1' }, { Cookie: jar });
    assert.strictEqual(del.status, 302);
    assert.ok(db.prepare('SELECT 1 FROM email_suppression WHERE email=?').get(email3), 'admin suppress');
    // A suppressed email that is re-imported into the table still stays out of the CSV.
    db.prepare("INSERT INTO waitlist(email, role) VALUES (?, 'guest')").run(email);
    const csv = await get('/admin/waitlist.csv', { Cookie: jar });
    assert.strictEqual(csv.status, 200);
    assert.ok(!csv.body.includes(email), 'csv excludes suppressed');
    assert.ok(!csv.body.includes(email3), 'csv excludes admin suppressed');
    assert.ok(csv.body.includes(keep), 'csv keeps others');
    const admin = await get('/admin/messages', { Cookie: jar });
    assert.ok(admin.body.includes('Unsubscribed or suppressed emails: 3'), 'suppressed count shown');
    assert.ok(!admin.body.includes(email), 'admin list hides suppressed');

    // A fresh sign-up clears the suppression.
    db.prepare('DELETE FROM waitlist WHERE email=?').run(email);
    await post('/waitlist', { email, role: 'guest' });
    assert.ok(!db.prepare('SELECT 1 FROM email_suppression WHERE email=?').get(email), 're-join clears suppression');
    assert.ok(db.prepare('SELECT 1 FROM waitlist WHERE email=?').get(email), 're-joined');
    db.close();
    console.log('unsubscribe checks passed');
  } finally {
    child.kill('SIGTERM');
  }
})().catch(err => { console.error(err); process.exit(1); });
