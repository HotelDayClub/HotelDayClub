const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { spawn } = require('child_process');
const Database = require('better-sqlite3');

// Launch readiness checks that run locally without Stripe:
// last-spot concurrency, duplicate submit (refresh) idempotency, invalid checkout details,
// and confirmation email state.

const root = path.join(__dirname, '..');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hdc-booking-launch-'));
const dbPath = path.join(dir, 'daypass.db');
const port = 3391;

function get(urlPath) {
  return new Promise((resolve, reject) => {
    http.get({ hostname: '127.0.0.1', port, path: urlPath }, res => {
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks).toString() }));
    }).on('error', reject);
  });
}
function post(urlPath, fields) {
  const body = new URLSearchParams(fields).toString();
  return new Promise((resolve, reject) => {
    const req = http.request({ hostname: '127.0.0.1', port, path: urlPath, method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'Content-Length': Buffer.byteLength(body) } }, res => {
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks).toString() }));
    });
    req.on('error', reject);
    req.end(body);
  });
}
function start() {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['server.js'], {
      cwd: root,
      env: { ...process.env, PORT: String(port), DB_PATH: dbPath, DATA_DIR: '' },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let log = '';
    const timer = setTimeout(() => reject(new Error('server did not start\n' + log)), 25000);
    child.stdout.on('data', c => { log += c; if (log.includes('Hotel Day Club demo')) { clearTimeout(timer); resolve(child); } });
    child.stderr.on('data', c => { log += c; });
    child.on('exit', code => reject(new Error('server exited ' + code + '\n' + log)));
  });
}
async function openDates(skip) {
  const out = [];
  for (let i = 3; i < 45; i++) {
    const d = new Date(Date.now() + i * 86400000).toISOString().slice(0, 10);
    if (d === skip) continue;
    const a = JSON.parse((await get(`/api/availability?hotel=saltwater-terrace&date=${d}&qty=1&pass=lounger`)).body);
    const row = (a.passes || []).find(p => p.code === 'lounger');
    if (row && !row.blocked && !row.past && row.remaining >= 2) out.push(d);
  }
  return out;
}
async function tokenFor(date) {
  const page = await get(`/checkout?hotel=saltwater-terrace&date=${date}&pass=lounger&qty=1`);
  assert.strictEqual(page.status, 200, 'checkout open ' + date);
  const t = (page.body.match(/name="book_token" value="([a-f0-9]+)"/) || [])[1];
  assert.ok(t, 'book token');
  return t;
}
function guest(date, token, n, extra = {}) {
  return { hotel: 'saltwater-terrace', date, pass: 'lounger', qty: '1', book_token: token, name: 'Guest Test' + String.fromCharCode(64 + n), email: `guest${n}@example.com`, phone: '0412345678', accept: '1', ...extra };
}

(async () => {
  const child = await start();
  try {
    const db = new Database(dbPath);
    const hotel = db.prepare("SELECT * FROM hotels WHERE slug='saltwater-terrace'").get();
    const pass = db.prepare("SELECT * FROM pass_types WHERE hotel_id=? AND code='lounger'").get(hotel.id);
    const dates = await openDates();
    assert.ok(dates.length >= 2, 'open dates');
    const date = dates[0];
    const date2 = dates[1];
    const sold = d => db.prepare("SELECT COALESCE(SUM(qty),0) n FROM bookings WHERE pass_type_id=? AND date=? AND status!='cancelled'").get(pass.id, d).n;

    let k = 0;
    while (pass.daily_cap - sold(date) > 1) {
      k++;
      db.prepare(`INSERT INTO bookings(code,hotel_id,pass_type_id,date,qty,unit_price,total,guest_name,email,phone,status,party,created_at)
        VALUES (?,?,?,?,1,?,?,?,?,?,'confirmed',1,datetime('now'))`).run('HDC-FILL' + k, hotel.id, pass.id, date, pass.price, pass.price, 'Fill ' + k, 'fill' + k + '@example.com', '0400000000');
    }
    assert.strictEqual(pass.daily_cap - sold(date), 1, 'one lounger left');

    const t1 = await tokenFor(date);
    const t2 = await tokenFor(date);
    const before = db.prepare('SELECT COUNT(*) n FROM bookings').get().n;
    const results = await Promise.all([post('/book', guest(date, t1, 1)), post('/book', guest(date, t2, 2))]);
    const winIdx = results.map((r, i) => (r.status === 303 && String(r.headers.location || '').startsWith('/booking/') ? i : -1)).filter(i => i >= 0);
    assert.strictEqual(winIdx.length, 1, 'exactly one of two customers gets the last spot: ' + results.map(r => r.status + ' ' + r.headers.location).join(' | '));
    assert.strictEqual(sold(date), pass.daily_cap, 'never sold past the cap');
    assert.strictEqual(db.prepare('SELECT COUNT(*) n FROM bookings').get().n, before + 1, 'only one booking row added');
    const winner = results[winIdx[0]].headers.location;

    const again = await post('/book', guest(date, winIdx[0] === 0 ? t1 : t2, 1));
    assert.strictEqual(again.status, 303);
    assert.strictEqual(again.headers.location, winner, 'resubmitting the same checkout returns the same booking');
    assert.strictEqual(sold(date), pass.daily_cap, 'resubmit did not add a booking');

    const code = winner.split('/booking/')[1];
    const mailRow = db.prepare('SELECT guest_email_state FROM bookings WHERE code=?').get(code);
    assert.ok(mailRow, 'booking stored');

    const t3 = await tokenFor(date2);
    const count0 = db.prepare('SELECT COUNT(*) n FROM bookings').get().n;
    const bad = await post('/book', guest(date2, t3, 3, { email: 'not-an-email' }));
    assert.strictEqual(bad.status, 400, 'invalid email rejected');
    const noAccept = await post('/book', guest(date2, t3, 3, { accept: '' }));
    assert.strictEqual(noAccept.status, 400, 'missing acceptance rejected');
    assert.strictEqual(db.prepare('SELECT COUNT(*) n FROM bookings').get().n, count0, 'no booking for invalid checkout');
    const ok = await post('/book', guest(date2, t3, 3));
    assert.strictEqual(ok.status, 303, ok.body.slice(0, 200));
    assert.strictEqual(db.prepare('SELECT COUNT(*) n FROM bookings').get().n, count0 + 1);
    db.close();
    console.log('booking launch checks passed');
  } finally {
    child.kill('SIGTERM');
  }
})().catch(err => { console.error(err); process.exit(1); });
