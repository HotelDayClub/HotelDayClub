const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { spawn } = require('child_process');
const { HotelClock } = require('../calendar');
const Retention = require('../retention');

assert.strictEqual(Retention.addCalendarMonths('2025-10-25', 12), '2026-10-25');
assert.ok(Retention.olderThanMonths('2025-10-25', 12, '2026-11-25'));
assert.ok(!Retention.olderThanMonths('2025-12-25', 12, '2026-11-25'));

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hdc-retain-'));
const dbPath = path.join(dir, 'daypass.db');
process.env.DB_PATH = dbPath;
process.env.DATA_DIR = '';
process.env.ADMIN_PASSWORD = 'retain-admin';
process.env.DEMO_HOTEL_PASSWORD = 'retain-hotel';
delete process.env.RESEND_API_KEY;

const db = require('../db');
const { seed, ensureSchedules } = require('../seed');
seed(db);
ensureSchedules(db);
Retention.ensureSchema(db);

const hotel = db.prepare('SELECT * FROM hotels WHERE slug=?').get('saltwater-terrace');
const pass = db.prepare('SELECT * FROM pass_types WHERE hotel_id=? ORDER BY sort, id').get(hotel.id);
const now = new Date('2026-11-25T04:00:00.000Z'); // 3pm Sydney
const today = HotelClock.today(hotel, now);
assert.strictEqual(today, '2026-11-25');

const visit11 = Retention.addCalendarMonths(today, -11);
const visit13 = Retention.addCalendarMonths(today, -13);
assert.strictEqual(visit11, '2025-12-25');
assert.strictEqual(visit13, '2025-10-25');

function insertBooking({ date, code, incident, name, email, phone, consentAt, ip }) {
  const id = db.prepare(`INSERT INTO bookings(code,hotel_id,pass_type_id,date,qty,unit_price,total,guest_name,email,phone,status,party,consent_at,consent_ip,seeded)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,1)`).run(
    code, hotel.id, pass.id, date, 1, pass.price, pass.price,
    name || 'Kept Person', email || 'kept@example.com', phone || '0410000000',
    'confirmed', 1, consentAt || null, ip || null
  ).lastInsertRowid;
  db.prepare('INSERT INTO booking_guests(booking_id, position, full_name) VALUES (?,?,?)').run(id, 1, name || 'Kept Person');
  db.prepare('INSERT INTO booking_guests(booking_id, position, full_name) VALUES (?,?,?)').run(id, 2, 'Other Guest');
  db.prepare("INSERT INTO consent_log(booking_id, kind, policy_version, consented_at, ip, guest_names) VALUES (?,?,?,?,?,?)")
    .run(id, 'acceptance', '1.2', consentAt || date + 'T00:00:00Z', ip || '203.0.113.10', JSON.stringify([name || 'Kept Person', 'Other Guest']));
  db.prepare("INSERT INTO guest_notes(booking_id,hotel_id,kind,note) VALUES (?,?,?,?)")
    .run(id, hotel.id, incident ? 'incident' : 'no_show', incident ? 'Pool incident' : 'Did not arrive');
  return id;
}

const id11 = insertBooking({ date: visit11, code: 'HDC-RET11' });
const id13 = insertBooking({ date: visit13, code: 'HDC-RET13' });
const idInc = insertBooking({ date: visit13, code: 'HDC-RETINC', incident: true, name: 'Incident Guest', email: 'inc@example.com', phone: '0412000000' });

const total13 = db.prepare('SELECT total FROM bookings WHERE id=?').get(id13).total;

db.prepare("INSERT INTO waitlist(email, first_name, role, hotel_name, created_at, updated_at, stay_in_touch) VALUES (?,?,?,?,?,?,?)")
  .run('old.hotel@example.com', 'Old', 'hotel', 'Old Hotel', '2025-10-01 00:00:00', '2025-10-01 00:00:00', 0);
db.prepare("INSERT INTO waitlist(email, first_name, role, hotel_name, created_at, updated_at, stay_in_touch) VALUES (?,?,?,?,?,?,?)")
  .run('fresh.hotel@example.com', 'Fresh', 'hotel', 'Fresh Hotel', '2025-12-25 00:00:00', '2025-12-25 00:00:00', 0);
db.prepare("INSERT INTO waitlist(email, first_name, role, hotel_name, created_at, updated_at, stay_in_touch) VALUES (?,?,?,?,?,?,?)")
  .run('stay.hotel@example.com', 'Stay', 'hotel', 'Stay Hotel', '2025-10-01 00:00:00', '2025-10-01 00:00:00', 1);
db.prepare("INSERT INTO waitlist(email, first_name, role, hotel_name, created_at, updated_at, stay_in_touch) VALUES (?,?,?,?,?,?,?)")
  .run('stay-old.hotel@example.com', 'StayOld', 'hotel', 'Stay Old', '2024-10-01 00:00:00', '2024-10-01 00:00:00', 1);
db.prepare("INSERT INTO waitlist(email, first_name, role, created_at, updated_at) VALUES (?,?,?,?,?)")
  .run('guest@example.com', 'Guest', 'guest', '2025-10-01 00:00:00', '2025-10-01 00:00:00');
db.prepare("INSERT INTO contact_messages(name,email,topic,message,created_at,stay_in_touch) VALUES (?,?,?,?,?,?)")
  .run('Partner Old', 'partner-old@example.com', 'partnership', 'Hello', '2025-10-01 00:00:00', 0);
db.prepare("INSERT INTO contact_messages(name,email,topic,message,created_at,stay_in_touch) VALUES (?,?,?,?,?,?)")
  .run('Booking Old', 'booking-old@example.com', 'booking', 'Help', '2025-10-01 00:00:00', 0);

const idIpOld = insertBooking({
  date: visit11, code: 'HDC-RETIPOLD', name: 'Ip Old', email: 'ipold@example.com',
  consentAt: '2026-08-20T00:00:00.000Z', ip: '203.0.113.80',
});
const idIpNew = insertBooking({
  date: visit11, code: 'HDC-RETIPNEW', name: 'Ip New', email: 'ipnew@example.com',
  consentAt: '2026-11-20T00:00:00.000Z', ip: '203.0.113.81',
});

const dry = Retention.tick(db, { now, dryRun: true, force: true });
assert.ok(dry.dryRun);
assert.ok(dry.bookings >= 1);
const still13 = db.prepare('SELECT guest_name, email, phone, deidentified_at, total FROM bookings WHERE id=?').get(id13);
assert.strictEqual(still13.guest_name, 'Kept Person');
assert.strictEqual(still13.email, 'kept@example.com');
assert.ok(!still13.deidentified_at);
assert.ok(db.prepare("SELECT 1 FROM waitlist WHERE email='old.hotel@example.com'").get());

const first = Retention.tick(db, { now, force: true });
assert.ok(!first.skipped);
assert.ok(first.bookings >= 1);
assert.ok(first.leads >= 2, 'old hotel lead and partnership message');

const kept11 = db.prepare('SELECT guest_name, email, phone, deidentified_at FROM bookings WHERE id=?').get(id11);
assert.strictEqual(kept11.guest_name, 'Kept Person');
assert.strictEqual(kept11.email, 'kept@example.com');
assert.ok(!kept11.deidentified_at);

const gone13 = db.prepare('SELECT guest_name, email, phone, deidentified_at, total FROM bookings WHERE id=?').get(id13);
assert.strictEqual(gone13.guest_name, 'Guest');
assert.strictEqual(gone13.email, '');
assert.strictEqual(gone13.phone, '');
assert.ok(gone13.deidentified_at);
assert.strictEqual(gone13.total, total13);
const names13 = db.prepare('SELECT full_name FROM booking_guests WHERE booking_id=?').all(id13);
assert.ok(names13.every(n => n.full_name === 'Guest'));
const consent13 = db.prepare('SELECT guest_names FROM consent_log WHERE booking_id=?').get(id13);
assert.ok(!consent13.guest_names);
const note13 = db.prepare('SELECT kind, note FROM guest_notes WHERE booking_id=?').get(id13);
assert.strictEqual(note13.kind, 'no_show');
assert.strictEqual(note13.note, '');

const keptInc = db.prepare('SELECT guest_name, email FROM bookings WHERE id=?').get(idInc);
assert.strictEqual(keptInc.guest_name, 'Incident Guest');
assert.strictEqual(keptInc.email, 'inc@example.com');

assert.ok(!db.prepare("SELECT 1 FROM waitlist WHERE email='old.hotel@example.com'").get());
assert.ok(db.prepare("SELECT 1 FROM waitlist WHERE email='fresh.hotel@example.com'").get());
assert.ok(db.prepare("SELECT 1 FROM waitlist WHERE email='stay.hotel@example.com'").get());
assert.ok(!db.prepare("SELECT 1 FROM waitlist WHERE email='stay-old.hotel@example.com'").get());
assert.ok(db.prepare("SELECT 1 FROM waitlist WHERE email='guest@example.com'").get());
assert.ok(!db.prepare("SELECT 1 FROM contact_messages WHERE email='partner-old@example.com'").get());
assert.ok(db.prepare("SELECT 1 FROM contact_messages WHERE email='booking-old@example.com'").get());

const ipOld = db.prepare('SELECT consent_ip FROM bookings WHERE id=?').get(idIpOld);
assert.strictEqual(ipOld.consent_ip, '');
const ipNew = db.prepare('SELECT consent_ip FROM bookings WHERE id=?').get(idIpNew);
assert.strictEqual(ipNew.consent_ip, '203.0.113.81');
const consentOld = db.prepare('SELECT ip FROM consent_log WHERE booking_id=?').get(idIpOld);
assert.strictEqual(consentOld.ip, '');

const second = Retention.tick(db, { now, force: true });
assert.strictEqual(second.bookings, 0);
assert.strictEqual(second.leads, 0);
assert.strictEqual(second.ips, 0);

const withoutForce = Retention.tick(db, { now });
assert.ok(withoutForce.skipped);

const line = Retention.adminLine(db);
assert.ok(/Retention last ran/.test(line));
assert.ok(/bookings de-identified/.test(line));
assert.ok(!line.includes('\u2014'));

function get(port, urlPath) {
  return new Promise((resolve, reject) => {
    http.get({ hostname: '127.0.0.1', port, path: urlPath }, res => {
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks).toString() }));
    }).on('error', reject);
  });
}
function start(port) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['server.js'], {
      cwd: path.join(__dirname, '..'),
      env: { ...process.env, PORT: String(port), DB_PATH: dbPath, DATA_DIR: '', ADMIN_PASSWORD: 'retain-admin', DEMO_HOTEL_PASSWORD: 'retain-hotel' },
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
  const port = 3393;
  const child = await start(port);
  try {
    const privacy = await get(port, '/privacy');
    assert.strictEqual(privacy.status, 200);
    assert.ok(privacy.body.includes('12 months after the visit date'));
    assert.ok(privacy.body.includes('Hotels stop seeing guest names and contact details on their screens and lists 30 days after the visit.'));
    assert.ok(!privacy.body.includes('no automatic deletion period'));
    assert.ok(privacy.body.includes('13.5 We only state deletion timeframes that we will actually run as operational processes.'));
    assert.ok(!privacy.body.includes('13.6 '));
    const fh = await get(port, '/for-hotels');
    assert.ok(fh.body.includes('Guests pay online when they book. We pay your share to your nominated bank account each month through Stripe, with a statement of every booking.'));
    assert.ok(!/75%|25%/.test(fh.body));
  } finally {
    child.kill('SIGTERM');
  }
  console.log('retention checks passed');
})().catch(err => {
  console.error(err);
  process.exit(1);
});
