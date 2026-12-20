const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { spawn } = require('child_process');
const { HotelClock } = require('../calendar');
const { dayClosure } = require('../offering');
const { displayAddonName, labelAddonList, RETIRED_ADDONS } = require('../inclusions');
const { bookingMessage } = require('../notices');
const { TicketView } = require('../bookingPage');

assert.ok(RETIRED_ADDONS.has('cabana'));
assert.strictEqual(displayAddonName({ name: 'Cabana upgrade' }), 'Cabana (old extra)');
assert.strictEqual(displayAddonName({ name: 'Parking', code: 'parking' }), 'Parking');
assert.strictEqual(displayAddonName({ name: 'Cabana upgrade', code: 'cabana' }), 'Cabana (old extra)');
assert.strictEqual(labelAddonList('Cabana upgrade × 1, Parking × 1'), 'Cabana (old extra) × 1, Parking × 1');
assert.strictEqual(TicketView.addonName({ name: 'Cabana upgrade', qty: 1 }), 'Cabana (old extra)');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hdc-cabana-'));
const dbPath = path.join(dir, 'daypass.db');
process.env.DB_PATH = dbPath;
process.env.DATA_DIR = '';
process.env.ADMIN_PASSWORD = 'cabana-admin';
process.env.DEMO_HOTEL_PASSWORD = 'cabana-hotel';
delete process.env.RESEND_API_KEY;

const db = require('../db');
const { seed, ensureSchedules } = require('../seed');
seed(db);
ensureSchedules(db);

assert.strictEqual(db.prepare("SELECT COUNT(*) n FROM addons WHERE code='cabana' AND enabled=1").get().n, 0);

function nextOpen(db, hotel, passCode, qty) {
  const pass = db.prepare('SELECT * FROM pass_types WHERE hotel_id=? AND code=?').get(hotel.id, passCode);
  const sold = db.prepare("SELECT COALESCE(SUM(qty),0) n FROM bookings WHERE pass_type_id=? AND date=? AND status!='cancelled'");
  const blocked = db.prepare('SELECT 1 FROM blocked_dates WHERE hotel_id=? AND date=?');
  for (let n = 1; n <= 90; n++) {
    const date = HotelClock.offset(hotel, n);
    if (dayClosure(db, hotel, date)) continue;
    if (blocked.get(hotel.id, date)) continue;
    if (sold.get(pass.id, date).n + qty <= pass.daily_cap) return date;
  }
  throw new Error('no date for ' + hotel.slug + ' ' + passCode);
}

function get(port, urlPath) {
  return new Promise((resolve, reject) => {
    http.get({ hostname: '127.0.0.1', port, path: urlPath }, res => {
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks).toString() }));
    }).on('error', reject);
  });
}

function post(port, fields) {
  const body = new URLSearchParams(fields).toString();
  return new Promise((resolve, reject) => {
    const req = http.request({
      hostname: '127.0.0.1', port, path: '/book', method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'Content-Length': Buffer.byteLength(body) },
    }, res => {
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks).toString() }));
    });
    req.on('error', reject);
    req.end(body);
  });
}

function start(port) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['server.js'], {
      cwd: path.join(__dirname, '..'),
      env: { ...process.env, PORT: String(port), DB_PATH: dbPath, DATA_DIR: '', ADMIN_PASSWORD: 'cabana-admin', DEMO_HOTEL_PASSWORD: 'cabana-hotel' },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let log = '';
    const timer = setTimeout(() => reject(new Error('timeout\n' + log)), 25000);
    child.stdout.on('data', c => { log += c; if (log.includes('Hotel Day Club demo')) { clearTimeout(timer); resolve(child); } });
    child.stderr.on('data', c => { log += c; });
    child.on('exit', code => reject(new Error('exit ' + code + '\n' + log)));
  });
}

(async () => {
  const port = 3391;
  const child = await start(port);
  try {
    const slugs = ['saltwater-terrace', 'skyline-rooftop', 'bayview-spa', 'palm-court', 'manly-sands'];
    for (const slug of slugs) {
      const listing = await get(port, '/h/' + slug);
      assert.strictEqual(listing.status, 200, slug);
      assert.ok(!listing.body.includes('Cabana upgrade'), slug + ' listing');
      const hotel = db.prepare('SELECT * FROM hotels WHERE slug=?').get(slug);
      const pass = db.prepare("SELECT * FROM pass_types WHERE hotel_id=? AND featured=1").get(hotel.id)
        || db.prepare('SELECT * FROM pass_types WHERE hotel_id=? ORDER BY sort, id').get(hotel.id);
      const date = nextOpen(db, hotel, pass.code, 1);
      const checkout = await get(port, `/checkout?hotel=${slug}&date=${date}&pass=${pass.code}&qty=1`);
      assert.ok(![302, 303].includes(checkout.status) || checkout.body, slug + ' checkout status ' + checkout.status);
      const page = [302, 303].includes(checkout.status)
        ? await get(port, checkout.headers.location)
        : checkout;
      assert.ok(!page.body.includes('Cabana upgrade'), slug + ' checkout');
      if (slug === 'palm-court') {
        assert.ok(!/cabana/i.test(listing.body), 'Palm Court listing has no cabana');
        assert.ok(!/cabana/i.test(page.body), 'Palm Court checkout has no cabana');
      }
    }

    const salt = db.prepare("SELECT * FROM hotels WHERE slug='saltwater-terrace'").get();
    const loungerDate = nextOpen(db, salt, 'lounger', 1);
    // Even a stale enabled row cannot be booked as an add-on.
    const stale = db.prepare("SELECT id FROM addons WHERE hotel_id=? AND code='cabana'").get(salt.id);
    if (stale) db.prepare('UPDATE addons SET enabled=1 WHERE id=?').run(stale.id);
    else {
      db.prepare("INSERT INTO addons(hotel_id,code,name,blurb,price,daily_cap,per,enabled,sort) VALUES (?,?,?,?,?,?,?,?,?)")
        .run(salt.id, 'cabana', 'Cabana upgrade', 'A reserved cabana for your group.', 85, 6, 'booking', 1, 9);
    }
    const rejected = await post(port, {
      hotel: 'saltwater-terrace',
      date: loungerDate,
      pass: 'lounger',
      qty: '1',
      name: 'Sarah Lee',
      email: 'sarah@example.com',
      phone: '0412345678',
      arrival: 'unsure',
      accept: '1',
      addon: 'cabana',
    });
    assert.notStrictEqual(rejected.status, 303, 'cabana add-on must not book, got ' + rejected.status);
    assert.ok([400, 409].includes(rejected.status) || /not available/i.test(rejected.body || ''), 'rejected cabana add-on ' + rejected.status);
    if (stale) db.prepare('UPDATE addons SET enabled=0 WHERE id=?').run(stale.id);

    const cabanaDate = nextOpen(db, salt, 'cabana', 1);
    const cabanaPass = db.prepare("SELECT * FROM pass_types WHERE hotel_id=? AND code='cabana'").get(salt.id);
    const soldBefore = db.prepare("SELECT COALESCE(SUM(qty),0) n FROM bookings WHERE pass_type_id=? AND date=? AND status!='cancelled'").get(cabanaPass.id, cabanaDate).n;
    const seated = await post(port, {
      hotel: 'saltwater-terrace',
      date: cabanaDate,
      pass: 'cabana',
      qty: '1',
      name: 'Sarah Lee',
      guest_2: 'Tom Lee',
      guest_3: 'Mia Lee',
      guest_4: 'Jack Lee',
      email: 'sarah@example.com',
      phone: '0412345678',
      arrival: 'unsure',
      accept: '1',
    });
    assert.strictEqual(seated.status, 303, 'cabana seating should book');
    const soldAfter = db.prepare("SELECT COALESCE(SUM(qty),0) n FROM bookings WHERE pass_type_id=? AND date=? AND status!='cancelled'").get(cabanaPass.id, cabanaDate).n;
    assert.strictEqual(soldAfter, soldBefore + 1);

    // Old stored add-on stays readable as Cabana (old extra), amount unchanged.
    const oldDate = nextOpen(db, salt, 'lounger', 1);
    const lounger = db.prepare("SELECT * FROM pass_types WHERE hotel_id=? AND code='lounger'").get(salt.id);
    const addonRow = db.prepare("SELECT * FROM addons WHERE hotel_id=? AND code='cabana'").get(salt.id)
      || (() => {
        const id = db.prepare("INSERT INTO addons(hotel_id,code,name,blurb,price,daily_cap,per,enabled,sort) VALUES (?,?,?,?,?,?,?,?,?)")
          .run(salt.id, 'cabana', 'Cabana upgrade', 'stale', 85, 6, 'booking', 0, 9).lastInsertRowid;
        return db.prepare('SELECT * FROM addons WHERE id=?').get(id);
      })();
    const code = 'HDC-CABANAOLD1';
    const bid = db.prepare(`INSERT INTO bookings(code,hotel_id,pass_type_id,date,qty,unit_price,total,guest_name,email,phone,status,party,seeded)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,1)`).run(code, salt.id, lounger.id, oldDate, 1, lounger.price, lounger.price + 85, 'Old Guest', 'old@example.com', '0411111111', 'confirmed', 1).lastInsertRowid;
    db.prepare('INSERT INTO booking_addons(booking_id,addon_id,name,qty,unit_price,total) VALUES (?,?,?,?,?,?)')
      .run(bid, addonRow.id, 'Cabana upgrade', 1, 85, 85);
    const ticket = await get(port, '/booking/' + code);
    assert.strictEqual(ticket.status, 200);
    assert.ok(ticket.body.includes('Cabana (old extra)'), ticket.body.slice(0, 500));
    assert.ok(!ticket.body.includes('Cabana upgrade'));
    assert.ok(ticket.body.includes('$85') || ticket.body.includes('85'), 'amount kept');
    const mail = await bookingMessage(db, code);
    const mailText = (mail && (mail.text || mail.html || JSON.stringify(mail))) || '';
    assert.ok(/Cabana \(old extra\)/.test(mailText), 'confirmation email labels old extra');
    assert.ok(!/Cabana upgrade/.test(mailText));
    const stored = db.prepare('SELECT name, total FROM booking_addons WHERE booking_id=?').get(bid);
    assert.strictEqual(stored.name, 'Cabana upgrade');
    assert.strictEqual(stored.total, 85);
  } finally {
    child.kill('SIGTERM');
  }
  console.log('cabana-addon-retired checks passed');
})().catch(err => {
  console.error(err);
  process.exit(1);
});
