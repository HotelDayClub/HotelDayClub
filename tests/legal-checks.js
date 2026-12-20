const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { spawn } = require('child_process');
const Database = require('better-sqlite3');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hdc-legal-'));
const dbPath = path.join(dir, 'daypass.db');
process.env.DB_PATH = dbPath;
process.env.ADMIN_PASSWORD = 'legal-admin-test';
process.env.DEMO_HOTEL_PASSWORD = 'legal-hotel-test';
delete process.env.SHOW_ABN;
delete process.env.ABN;
delete process.env.CONTACT_EMAIL;

const db = require('../db');
const { legalDateLabel, LEGAL_EFFECTIVE } = require('../consent');
const { seed, ensureSchedules, DEMO_INTROS } = require('../seed');
const offering = require('../offering');
const { zoneToUtc, hotelZone, HotelClock } = require('../calendar');
const { ListingPanel } = require('../listingView');
const { TicketView } = require('../bookingPage');
const { bookingNotice } = require('../notices');

const childHoursAdult = { age_policy: '18+', kids_hours: 'Children until 2pm', lifeguard: 0 };
assert.strictEqual(offering.childrenAllowed(childHoursAdult), true);
assert.ok(TicketView.safetyLine(childHoursAdult).includes('Supervise children at all times.'));
const noChildrenAdult = { age_policy: '18+', kids_hours: 'No children', lifeguard: 0 };
assert.strictEqual(offering.childrenAllowed(noChildrenAdult), false);
assert.ok(!TicketView.safetyLine(noChildrenAdult).includes('Supervise children at all times.'));
assert.ok(offering.swimNote(noChildrenAdult).includes('Supervise children at all times.'));
const adultConfirm = bookingNotice({
  demo: true,
  to: 'guest@example.com',
  code: 'HDC-ADULT',
  hotelName: 'Adults Only Demo',
  area: 'Demo',
  dateLabel: '1 Jan 2026',
  hours: '10am–4pm',
  passLabel: 'Pool pass × 1',
  guests: '1',
  included: 'Pool access',
  totalLabel: '$50',
  cancel: 'Free until 9am',
  risk: offering.swimNote(noChildrenAdult),
  contact: 'hello@hoteldayclub.com.au',
  link: 'https://www.hoteldayclub.com.au/booking/HDC-ADULT',
});
assert.ok(adultConfirm.text.includes('Supervise children at all times.'));

seed(db);
ensureSchedules(db);

assert.strictEqual(offering.FOOD_RULE, 'Food and drink are not sold through Hotel Day Club. You buy and pay for them at the venue.');
assert.strictEqual(offering.blankJoin().hotel.food_rule, offering.FOOD_RULE);
for (const slug of Object.keys(DEMO_INTROS)) {
  assert.strictEqual(db.prepare('SELECT food_rule FROM hotels WHERE slug=?').get(slug).food_rule, offering.FOOD_RULE, slug);
}
assert.strictEqual(db.prepare("SELECT COUNT(*) n FROM addons WHERE code IN ('food','welcome','poolside')").get().n, 0);

for (const [slug, intro] of Object.entries(DEMO_INTROS)) {
  const row = db.prepare('SELECT tagline, blurb, is_demo FROM hotels WHERE slug=?').get(slug);
  assert.strictEqual(row.is_demo, 1, slug);
  assert.strictEqual(row.tagline, intro.tagline, slug);
  assert.strictEqual(row.blurb, intro.blurb, slug);
  assert.ok(row.tagline.length <= 140 && row.blurb.length <= 500, slug);
}

const bayRow = db.prepare("SELECT * FROM hotels WHERE slug='bayview-spa'").get();
assert.strictEqual(bayRow.setting, 'both');
assert.strictEqual(bayRow.heated, 1);
assert.strictEqual(offering.policyFacts(bayRow).pool, 'Indoor bathhouse and outdoor pool');
assert.strictEqual(offering.policyFacts(bayRow).heated, 'Yes');
assert.ok(offering.rulesText(bayRow).includes('Heated · Indoor bathhouse and outdoor pool'));
assert.ok(offering.riskText(bayRow).includes('Pool: Indoor bathhouse and outdoor pool · Heated.'));
assert.strictEqual(offering.policyFacts({ slug: 'other-hotel', setting: 'both', heated: 1, lifeguard: 0 }).pool, 'Indoor and outdoor');

db.prepare("UPDATE hotels SET blurb=?, kids_hours=? WHERE slug='manly-sands'").run(
  'Canopy daybeds right on the water line, a magnesium pool, and a kiosk selling food and drinks.',
  'Until 2pm'
);
db.prepare("UPDATE hotels SET tagline=?, blurb=? WHERE slug='skyline-rooftop'").run(
  'Heated rooftop pool with city views',
  'Swim above the office towers. A heated rooftop pool, cabana daybeds and a bar that opens at noon. Quietest Mon to Thu.'
);
db.prepare("UPDATE hotels SET tagline=?, blurb=? WHERE slug='harbourside-lido'").run(
  'Glass-roofed pool and day spa in the city',
  'A light-filled pool under a glass roof, with steam room, sauna and a spa menu. Year-round, rain or shine.'
);
db.prepare("UPDATE hotels SET tagline=?, blurb=? WHERE slug='palm-court'").run(
  'Lagoon pool in leafy palm gardens',
  'A big lagoon pool ringed by palms, with plenty of shade and a family-friendly shallow end. Easy parking.'
);
db.prepare("UPDATE hotels SET tagline=?, blurb=? WHERE slug='bayview-spa'").run(
  'Bathhouse, plunge pools and poolside cabanas',
  'A calm bathhouse with hot and cold plunge, a heated outdoor pool and draped cabanas. 18+ on weekdays.'
);
db.prepare("UPDATE hotels SET blurb=? WHERE slug='saltwater-terrace'").run('A custom saltwater intro that the hotel wrote.');
db.prepare("UPDATE hotels SET food_rule=? WHERE slug='palm-court'").run(
  'Food and drink are not included. Buy them at the café, or add the optional food and drink credit. Packed lunches are welcome.'
);
db.prepare("UPDATE hotels SET kids_hours='Children welcome until 4pm' WHERE slug='saltwater-terrace'").run();
const realId = db.prepare(`INSERT INTO hotels(slug,name,area,tagline,blurb,kids_hours,food_rule,login,status,is_demo)
  VALUES ('real-pool','Real Pool','Sydney',?,?,?,?, 'real-pool','active',0)`).run(
  'Heated rooftop pool with city views',
  'Canopy daybeds right on the water line, a magnesium pool, and a kiosk selling food and drinks.',
  'Until 2pm',
  'Café on site. Packed lunches welcome.'
).lastInsertRowid;
ensureSchedules(db);
const manlyFixed = db.prepare("SELECT tagline, blurb, age_policy, kids_hours FROM hotels WHERE slug='manly-sands'").get();
assert.strictEqual(manlyFixed.tagline, DEMO_INTROS['manly-sands'].tagline);
assert.strictEqual(manlyFixed.blurb, DEMO_INTROS['manly-sands'].blurb);
assert.ok(!manlyFixed.blurb.includes('water line'));
assert.strictEqual(manlyFixed.age_policy, 'All ages');
assert.strictEqual(manlyFixed.kids_hours, 'Children welcome until 2pm');
for (const slug of ['skyline-rooftop', 'harbourside-lido', 'palm-court', 'bayview-spa']) {
  const row = db.prepare('SELECT tagline, blurb FROM hotels WHERE slug=?').get(slug);
  assert.strictEqual(row.tagline, DEMO_INTROS[slug].tagline, slug);
  assert.strictEqual(row.blurb, DEMO_INTROS[slug].blurb, slug);
}
assert.strictEqual(db.prepare("SELECT blurb FROM hotels WHERE slug='saltwater-terrace'").get().blurb, 'A custom saltwater intro that the hotel wrote.');
db.prepare("UPDATE hotels SET blurb=? WHERE slug='saltwater-terrace'").run(DEMO_INTROS['saltwater-terrace'].blurb);
assert.ok(!/adults only/i.test(offering.rulesText(db.prepare("SELECT * FROM hotels WHERE slug='manly-sands'").get())));
const palmFixed = db.prepare("SELECT food_rule FROM hotels WHERE slug='palm-court'").get();
assert.strictEqual(palmFixed.food_rule, offering.FOOD_RULE);
assert.strictEqual(db.prepare("SELECT kids_hours FROM hotels WHERE slug='saltwater-terrace'").get().kids_hours, 'Children welcome until 4pm');
const real = db.prepare('SELECT tagline, blurb, kids_hours, food_rule FROM hotels WHERE id=?').get(realId);
assert.strictEqual(real.tagline, 'Heated rooftop pool with city views');
assert.ok(real.blurb.includes('right on the water line'));
assert.strictEqual(real.kids_hours, 'Until 2pm');
assert.strictEqual(real.food_rule, 'Café on site. Packed lunches welcome.');
db.prepare("UPDATE hotels SET kids_hours='All open hours' WHERE slug='saltwater-terrace'").run();

const access = require('../access');
const accessCount = db.prepare('SELECT COUNT(*) n FROM access_areas').get().n;
access.ensureAccess(db);
assert.strictEqual(db.prepare('SELECT COUNT(*) n FROM access_areas').get().n, accessCount);
assert.strictEqual(db.prepare('SELECT COUNT(*) n FROM access_areas WHERE hotel_id=?').get(realId).n, 0);
const skyHotelId = db.prepare("SELECT id FROM hotels WHERE slug='skyline-rooftop'").get().id;
const gym = db.prepare("SELECT id FROM access_areas WHERE hotel_id=? AND name='Gym'").get(skyHotelId);
assert.ok(gym);
assert.strictEqual(db.prepare('SELECT COUNT(*) n FROM pass_access WHERE area_id=?').get(gym.id).n, 0);
const roof = db.prepare("SELECT id FROM access_areas WHERE hotel_id=? AND name='Heated rooftop pool'").get(skyHotelId);
assert.strictEqual(db.prepare('SELECT COUNT(*) n FROM pass_access WHERE area_id=?').get(roof.id).n, 3);
const swId = db.prepare("SELECT id FROM hotels WHERE slug='saltwater-terrace'").get().id;
const swPasses = db.prepare('SELECT id, code FROM pass_types WHERE hotel_id=?').all(swId);
const swAreas = db.prepare('SELECT * FROM access_areas WHERE hotel_id=? ORDER BY sort, id').all(swId);
const kept = {
  area_id: swAreas.map(a => String(a.id)),
  area_key: swAreas.map(a => String(a.id)),
  area_name: swAreas.map(a => a.name),
  area_blurb: swAreas.map(a => a.blurb),
  area_hours: swAreas.map(a => a.hours),
  area_photo: swAreas.map(a => a.photo),
  area_food: swAreas.filter(a => a.serves_food).map(a => String(a.id)),
};
for (const pass of swPasses) kept['access_' + pass.id] = swAreas.map(a => String(a.id));
const badPhoto = access.saveAccess(db, swId, { ...kept, area_photo: swAreas.map((a, i) => i === 1 ? '../secret.jpg' : a.photo) });
assert.ok(badPhoto.err && /photo/i.test(badPhoto.err), badPhoto.err);
const badFood = access.saveAccess(db, swId, { ...kept, area_blurb: swAreas.map(a => a.serves_food ? 'Drinks included.' : a.blurb) });
assert.ok(badFood.err && /not included/i.test(badFood.err), badFood.err);
assert.strictEqual(db.prepare('SELECT blurb FROM access_areas WHERE hotel_id=? AND name=?').get(swId, 'Pool bar').blurb, 'The pool bar sells drinks from 11.');
const daybed = swPasses.find(p => p.code === 'daybed');
const lounger = swPasses.find(p => p.code === 'lounger');
const added = access.saveAccess(db, swId, {
  ...kept,
  area_id: kept.area_id.concat(['']),
  area_key: kept.area_key.concat(['n9']),
  area_name: kept.area_name.concat(['Lawn <b>']),
  area_blurb: kept.area_blurb.concat(['A lawn beside the pool.']),
  area_hours: kept.area_hours.concat(['Daily 10am–4pm']),
  area_photo: kept.area_photo.concat(['not-a-file.png']),
});
assert.ok(added.err && /photo/i.test(added.err), added.err);
const saved = access.saveAccess(db, swId, {
  ...kept,
  area_id: kept.area_id.concat(['']),
  area_key: kept.area_key.concat(['n9']),
  area_name: kept.area_name.concat(['Lawn <b>']),
  area_blurb: kept.area_blurb.concat(['A lawn\nbeside the pool.']),
  area_hours: kept.area_hours.concat(['Daily 10am–4pm']),
  area_photo: kept.area_photo.concat(['']),
  ['access_' + daybed.id]: ['n9'],
});
assert.ok(!saved.err, saved.err);
const lawn = db.prepare('SELECT * FROM access_areas WHERE hotel_id=? AND name=?').get(swId, 'Lawn <b>');
assert.ok(lawn);
assert.strictEqual(lawn.blurb, 'A lawn beside the pool.');
assert.strictEqual(db.prepare('SELECT COUNT(*) n FROM pass_access WHERE area_id=? AND pass_type_id=?').get(lawn.id, daybed.id).n, 1);
assert.strictEqual(db.prepare('SELECT COUNT(*) n FROM pass_access WHERE area_id=? AND pass_type_id=?').get(lawn.id, lounger.id).n, 0);
const html = access.accessDetail([lawn], { demo: true });
assert.ok(html.includes('Included access'));
assert.ok(html.includes('Lawn &lt;b&gt;'));
assert.ok(!html.includes('Lawn <b>'));
assert.ok(!html.includes('not-a-file'));
db.prepare('DELETE FROM access_areas WHERE id=?').run(lawn.id);

function nextOpen(slug, start = 1) {
  const h = db.prepare('SELECT * FROM hotels WHERE slug=?').get(slug);
  for (let i = start; i < 21; i++) {
    const date = HotelClock.offset(h, i);
    const plan = offering.dayPlan(db, h, date);
    if (plan && plan.open && !db.prepare('SELECT 1 FROM blocked_dates WHERE hotel_id=? AND date=?').get(h.id, date)) return { h, date, plan };
  }
  throw new Error('no open day for ' + slug);
}

const sky = nextOpen('skyline-rooftop');
assert.strictEqual(sky.plan.effective, '16:00', 'day pass ends when room guests only starts');
assert.strictEqual(sky.plan.closes, '17:00', 'facility still closes at 5pm');
const [y, m, d] = sky.date.split('-').map(Number);
const skyZone = hotelZone(sky.h);
assert.ok(offering.dayClosure(db, sky.h, sky.date, zoneToUtc(skyZone, y, m, d, 16, 0)), 'not sellable at room-only start');
assert.ok(!offering.dayClosure(db, sky.h, sky.date, zoneToUtc(skyZone, y, m, d, 10, 0)), 'morning is still sellable');
assert.strictEqual(offering.lateWindow(db, sky.h, sky.date), null, 'late access must not cover the 4–5pm room-guests-only hour');
assert.strictEqual(offering.latePossible({
  hours: [{ weekday: 1, open: 1, opens: '11:00', closes: '17:00' }],
  room_only_from: '16:00', room_only_to: '17:00',
}), false);
assert.strictEqual(offering.latePossible({
  hours: [{ weekday: 1, open: 1, opens: '11:00', closes: '20:00' }],
  room_only_from: '16:00', room_only_to: '17:00',
}), true, 'late access can start after room guests only ends');

const skyId = sky.h.id;
db.prepare('UPDATE hotel_hours SET closes=? WHERE hotel_id=? AND open=1').run('20:00', skyId);
const widened = offering.lateWindow(db, db.prepare('SELECT * FROM hotels WHERE id=?').get(skyId), sky.date);
assert.deepStrictEqual(widened, { end: '17:00', until: '20:00' });
db.prepare('UPDATE hotel_hours SET closes=? WHERE hotel_id=? AND open=1').run('17:00', skyId);
assert.strictEqual(offering.lateWindow(db, db.prepare('SELECT * FROM hotels WHERE id=?').get(skyId), sky.date), null);

const salt = nextOpen('saltwater-terrace');
const freeSky = nextOpen('skyline-rooftop', 3);
const insideDay = nextOpen('skyline-rooftop', 0);
const insideWindow = /can't be cancelled for free/.test(offering.cancelNote(db, insideDay.h, insideDay.date));
assert.ok(/^Free cancellation until 11 am, .+\(hotel time\)\.$/.test(offering.cancelNote(db, freeSky.h, freeSky.date)), offering.cancelNote(db, freeSky.h, freeSky.date));
assert.strictEqual(offering.lateWindow(db, salt.h, salt.date), null);
assert.strictEqual(offering.hotelLatePossible(db, salt.h), false);
assert.strictEqual(offering.hotelLatePossible(db, sky.h), false);
const lateRows = db.prepare("SELECT h.slug, a.enabled FROM addons a JOIN hotels h ON h.id=a.hotel_id WHERE a.code='late' ORDER BY h.slug").all();
for (const row of lateRows) assert.strictEqual(row.enabled, 0, row.slug);
assert.ok(offering.hoursView(db, sky.h, sky.date).hoursLine.includes('Mon–Thu'), offering.hoursView(db, sky.h, sky.date).hoursLine);
assert.ok(offering.hoursView(db, salt.h, salt.date).hoursLine.includes('Daily · 10am–4pm'), offering.hoursView(db, salt.h, salt.date).hoursLine);
assert.ok(offering.hoursView(db, sky.h, sky.date).hoursLine.includes('Sat–Sun'), offering.hoursView(db, sky.h, sky.date).hoursLine);
const joinHours = offering.blankJoin().hours;
assert.ok(joinHours.find(r => r.weekday === 0).open && joinHours.find(r => r.weekday === 6).open, 'new hotels start with Saturday and Sunday open');

const earlyRoom = offering.readForm({
  hotel_name: 'Test', area: 'CBD', spot_name: 'Sun lounger', kind: 'lounger', holds: '1', price: '40', cap: '10',
  day_open: '1', cutoff_hours: '2', opens_1: '10:00', closes_1: '16:00', room_only_from: '09:00', room_only_to: '12:00',
});
assert.ok(earlyRoom.err && /can't be sold past/.test(earlyRoom.err), earlyRoom.err);

db.prepare("UPDATE addons SET enabled=1 WHERE code='late' AND hotel_id=?").run(sky.h.id);
const blockedLate = offering.saveOffering(db, sky.h.id, {
  hotel_name: sky.h.name, area: sky.h.area, spot_name: 'Pool chair', kind: 'chair', holds: '1', price: '55', cap: '20',
  day_open: ['1', '2', '3', '4'], cutoff_hours: '1', heated: '1', setting: 'outdoor', age_policy: '18+', towels: '1', id_required: '1', lifeguard: '0',
  opens_1: '11:00', closes_1: '17:00', opens_2: '11:00', closes_2: '17:00', opens_3: '11:00', closes_3: '17:00', opens_4: '11:00', closes_4: '17:00',
  room_only_from: '16:00', room_only_to: '17:00',
});
assert.ok(blockedLate.err && /overlap room guests only/.test(blockedLate.err), blockedLate.err);
assert.strictEqual(db.prepare('SELECT room_only_from FROM hotels WHERE id=?').get(sky.h.id).room_only_from, '16:00');
db.prepare("UPDATE addons SET enabled=0 WHERE code='late' AND hotel_id=?").run(sky.h.id);

const freeAt = new Date(y, m - 1, d, 10, 0, 0);
freeAt.setDate(freeAt.getDate() - 2);
const future = offering.cancelNote(db, sky.h, sky.date, freeAt);
assert.ok(/^Free cancellation until 11 am, .+\(hotel time\)\.$/.test(future), future);
const inside = offering.cancelNote(db, sky.h, sky.date, new Date(y, m - 1, d, 10, 0, 0));
assert.ok(/can't be cancelled for free/.test(inside), inside);
assert.ok(!/hotel terms apply/.test(offering.rulesText(sky.h)));
assert.ok(offering.riskText(sky.h).includes('No lifeguard is on duty'));
const palmRow = db.prepare("SELECT * FROM hotels WHERE slug='palm-court'").get();
assert.ok(offering.riskText(palmRow).includes('A lifeguard is on duty'));
assert.ok(offering.guardFacts(palmRow).watch.includes('actively supervise each child'));
assert.ok(offering.riskText(palmRow).includes('actively supervise each child'));
require('../inclusions').ensureInclusions(db);
db.prepare("UPDATE addons SET name='Spa treatment discount', blurb='A discount on a spa treatment booked at the hotel.' WHERE code='discount'").run();
db.prepare("UPDATE hotels SET blurb=? WHERE slug='bayview-spa'").run(
  'A calm bathhouse with hot and cold plunge, a heated outdoor pool and draped cabanas. 18+ on weekdays.'
);
db.alignStoredCopy(db);
const repaired = db.prepare("SELECT blurb FROM hotels WHERE slug='bayview-spa'").get();
assert.strictEqual(repaired.blurb, 'A calm bathhouse with hot and cold plunge, a heated outdoor pool and draped cabanas. Adults only (18+).');
assert.ok(!repaired.blurb.includes('18+ on weekdays'));
ensureSchedules(db);
const bayview = db.prepare("SELECT blurb, age_policy, kids_hours FROM hotels WHERE slug='bayview-spa'").get();
assert.strictEqual(bayview.blurb, DEMO_INTROS['bayview-spa'].blurb);
assert.ok(!bayview.blurb.includes('Adults only (18+).'));
assert.ok(!bayview.blurb.includes('18+ on weekdays'));
assert.strictEqual(bayview.age_policy, '18+');
assert.strictEqual(bayview.kids_hours, 'No children');
const spa = db.prepare("SELECT name, blurb, price FROM addons WHERE code='discount' AND hotel_id=(SELECT id FROM hotels WHERE slug='bayview-spa')").get();
assert.strictEqual(spa.name, 'Spa treatment credit');
assert.ok(!/discount/i.test(spa.name + spa.blurb));
assert.strictEqual(spa.price, 30);
const pendingId = db.prepare("INSERT INTO hotels(slug,name,area,status,is_demo) VALUES ('pending-blank','Blank Pool','Melbourne','pending',0)").run().lastInsertRowid;
assert.ok(offering.venueMissing(db.prepare('SELECT * FROM hotels WHERE id=?').get(pendingId)).length);
const savedBlank = offering.saveOffering(db, pendingId, {
  hotel_name: 'Blank Pool', area: 'Melbourne', spot_name: 'Sun lounger', kind: 'lounger', holds: '1', price: '40', cap: '8',
  day_open: '1', cutoff_hours: '2', opens_1: '10:00', closes_1: '16:00', heated: '', setting: '', lifeguard: '',
});
assert.ok(!savedBlank.err, savedBlank.err);
assert.strictEqual(db.prepare('SELECT heated, setting, lifeguard FROM hotels WHERE id=?').get(pendingId).heated, null);
db.prepare("UPDATE hotels SET status='active' WHERE id=?").run(pendingId);
const blockedLive = offering.saveOffering(db, pendingId, {
  hotel_name: 'Blank Pool', area: 'Melbourne', spot_name: 'Sun lounger', kind: 'lounger', holds: '1', price: '40', cap: '8',
  day_open: '1', cutoff_hours: '2', opens_1: '10:00', closes_1: '16:00', heated: '', setting: '', lifeguard: '',
});
assert.ok(blockedLive.err && /heated/.test(blockedLive.err), blockedLive.err);
db.prepare('DELETE FROM hotel_hours WHERE hotel_id=?').run(pendingId);
db.prepare('DELETE FROM pass_types WHERE hotel_id=?').run(pendingId);
db.prepare('DELETE FROM hotels WHERE id=?').run(pendingId);
assert.ok(!db.prepare("SELECT blurb FROM hotels WHERE slug='harbourside-lido'").get().blurb.includes('rain or shine'));

db.close();

function get(port, urlPath, headers = {}) {
  return new Promise((resolve, reject) => {
    http.get({ hostname: '127.0.0.1', port, path: urlPath, headers }, res => {
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks).toString() }));
    }).on('error', reject);
  });
}
function post(port, urlPath, form) {
  const body = new URLSearchParams(form).toString();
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
function start(port, extra = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['server.js'], {
      cwd: path.join(__dirname, '..'),
      env: { ...process.env, ...extra, PORT: String(port), DB_PATH: dbPath, DATA_DIR: '' },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let log = '';
    const timer = setTimeout(() => reject(new Error('server did not start\n' + log)), 15000);
    child.stdout.on('data', c => { log += c; if (log.includes('Hotel Day Club demo')) { clearTimeout(timer); resolve(child); } });
    child.stderr.on('data', c => { log += c; });
    child.on('exit', code => reject(new Error('server exited ' + code + '\n' + log)));
  });
}

(async () => {
  const port = 3191;
  const child = await start(port);
  try {
    const home = await get(port, '/');
    assert.strictEqual(home.status, 200);
    assert.ok(home.body.includes('All of Australia'));
    assert.ok(!home.body.includes('All of Sydney') && !home.body.includes('around Sydney') && !home.body.includes('across Sydney'));
    assert.ok(home.body.includes('href="/faq"'));
    assert.ok(!home.body.includes('00 000 000 000'));
    assert.ok(!home.body.includes('(sample)'));
    assert.ok(!home.body.includes('ABN'));
    assert.ok(!home.body.includes('98 227 458 028'));
    assert.ok(home.body.includes('Demo site: listings are examples, no real bookings or payments.'));
    assert.ok(!home.body.includes('\u2014'));
    assert.ok(!home.body.includes('ABN: to be added'));
    assert.ok(!home.body.includes('Jason Baranov') && !home.body.includes('registration pending'));
    assert.ok(!/usually sells out|partners with Sydney hotels|star rating/i.test(home.body));

    const faq = await get(port, '/faq');
    assert.strictEqual(faq.status, 200);
    assert.ok(!faq.body.includes('gift card') && !faq.body.includes('at least 3 years'));
    assert.ok(!faq.body.includes('5-pass pack is not offered'));
    assert.ok(faq.body.includes('24 hours before'));
    assert.ok(!faq.body.includes('A free date change may be available once, subject to availability.'));
    assert.ok(faq.body.includes('Cancel in your booking link or email <a href="mailto:hello@hoteldayclub.com.au">hello@hoteldayclub.com.au</a> with your booking code.'));
    assert.ok(!faq.body.includes('contact form'));
    assert.ok(faq.body.includes('content="index, follow"'));
    assert.ok(!faq.body.includes('noindex'));

    const robots = await get(port, '/robots.txt');
    assert.strictEqual(robots.status, 200);
    assert.ok(/^User-agent:\s*\*/m.test(robots.body), robots.body);
    assert.ok(/^Allow:\s*\/$/m.test(robots.body), robots.body);
    for (const line of ['Disallow: /admin', 'Disallow: /hotel', 'Disallow: /checkout', 'Disallow: /api', 'Disallow: /booking/', 'Disallow: /healthz']) {
      assert.ok(robots.body.includes(line), robots.body);
    }
    assert.ok(robots.body.includes('Sitemap: https://www.hoteldayclub.com.au/sitemap.xml'), robots.body);
    assert.ok(!/^Disallow:\s*\/\s*$/m.test(robots.body), robots.body);

    const publishedAbn = '98 227 458 028';
    for (const pathName of ['/terms', '/privacy', '/refunds', '/risk']) {
      const doc = await get(port, pathName);
      assert.strictEqual(doc.status, 200, pathName);
      assert.ok(!doc.body.includes('Draft terms for demo purposes, pending legal review.'), pathName);
      assert.ok(!doc.body.includes('(draft)'), pathName);
      const publishedOn = legalDateLabel(LEGAL_EFFECTIVE);
      assert.strictEqual(LEGAL_EFFECTIVE, '2026-11-15');
      assert.strictEqual(publishedOn, '15 November 2026');
      if (pathName === '/refunds') {
        assert.ok(doc.body.includes('Version 1.0'), pathName);
        assert.ok(doc.body.includes('Effective 12 November 2026'), pathName);
        assert.ok(!doc.body.includes('Version 1.1'), pathName);
      } else if (pathName === '/terms') {
        assert.ok(doc.body.includes('Version 1.2'), pathName);
        assert.ok(doc.body.includes('Effective ' + publishedOn), pathName);
        assert.ok(doc.body.includes('A clean pool towel is included for each guest unless the listing says &quot;Bring your own towel&quot;.'), pathName);
        assert.ok(!doc.body.includes('Version 1.0'), pathName);
      } else if (pathName === '/privacy') {
        assert.ok(doc.body.includes('Version 1.2'), pathName);
        assert.ok(doc.body.includes('Effective 17 November 2026'), pathName);
        assert.ok(!doc.body.includes('Version 1.0'), pathName);
        assert.ok(!doc.body.includes('[publish date]'), pathName);
      } else {
        assert.ok(doc.body.includes('Version 1.1'), pathName);
        assert.ok(doc.body.includes('Effective ' + publishedOn), pathName);
        assert.ok(!doc.body.includes('Version 1.0'), pathName);
        assert.ok(!doc.body.includes('[publish date]'), pathName);
      }
      const docFooter = doc.body.slice(doc.body.indexOf('<footer'));
      assert.ok(docFooter.startsWith('<footer'), pathName);
      assert.ok(!docFooter.includes('ABN'), pathName);
      assert.ok(!doc.body.includes('00 000 000 000'), pathName);
      assert.ok(!doc.body.includes('(sample)'), pathName);
      const abnHits = doc.body.split(publishedAbn).length - 1;
      assert.strictEqual(abnHits, pathName === '/terms' || pathName === '/privacy' ? 1 : 0, pathName);
      assert.ok(!/booking agent/i.test(doc.body), pathName);
      assert.ok(!/food and drink credit/i.test(doc.body), pathName);
      assert.ok(!doc.body.includes('[TO FILL]'), pathName);
      assert.ok(doc.body.includes('content="noindex, follow"'), pathName);
      assert.ok(!doc.body.includes('noindex, nofollow'), pathName);
      assert.ok(doc.body.includes('rel="canonical" href="https://www.hoteldayclub.com.au' + pathName + '"'), pathName);
      assert.ok(!doc.body.includes('DRAFT: NOT FOR PUBLICATION'), pathName);
      assert.ok(!/LAWYER/.test(doc.body), pathName);
      assert.ok(!/partner hotels?/i.test(doc.body), pathName);
      const stripeDocLink = '<a href="https://docs.stripe.com/radar/how-radar-works">https://docs.stripe.com/radar/how-radar-works</a>';
      assert.ok(!doc.body.split(stripeDocLink).join('').includes('">http'), pathName);
      assert.ok(!doc.body.includes('Jason Baranov') && !doc.body.includes('registration pending'), pathName);
      assert.ok(!doc.body.includes('{{ABN}}') && !doc.body.includes('{{CONTACT_EMAIL}}'), pathName);
      const navAt = doc.body.indexOf('<nav class="legal-toc" aria-label="On this page">');
      const articleAt = doc.body.indexOf('<article class="legal-doc">');
      assert.ok(navAt !== -1 && articleAt !== -1 && navAt < articleAt, pathName);
      const nav = doc.body.slice(navAt, doc.body.indexOf('</nav>', navAt));
      const article = doc.body.slice(articleAt, doc.body.indexOf('</article>', articleAt));
      assert.ok(!article.includes('<nav'), pathName);
      assert.ok(!article.includes('aria-label="On this page"'), pathName);
      const mdFile = { '/privacy': 'privacy-policy.md', '/terms': 'customer-terms.md', '/refunds': 'cancellation-refund-policy.md', '/risk': 'guest-risk-acknowledgement.md' }[pathName];
      const sections = fs.readFileSync(path.join(__dirname, '..', 'legal', mdFile), 'utf8').split('\n').map(line => line.trim()).filter(line => line.startsWith('## ')).map(line => line.slice(3).trim());
      assert.ok(sections.length > 0, pathName);
      const navLinks = [...nav.matchAll(/<a href="#([^"]+)">([^<]+)<\/a>/g)];
      assert.strictEqual(navLinks.length, sections.length, pathName);
      sections.forEach((section, i) => {
        assert.strictEqual(navLinks[i][2], section, pathName);
        assert.ok(article.includes(`id="${navLinks[i][1]}"`), pathName + ' ' + section);
        assert.strictEqual(article.split(section).length - 1, 1, pathName + ' ' + section);
      });
      const visible = doc.body.replace(/<script[\s\S]*?<\/script>/gi, '').replace(/<[^>]+>/g, '');
      assert.ok(!/\[[^\]]+\]/.test(visible), pathName + ' still has a placeholder');
    }
    const terms = await get(port, '/terms');
    const legalCss = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.css'), 'utf8');
    assert.ok(legalCss.includes('.legal-doc{max-width:720px}'));
    assert.match(legalCss, /@media\(min-width:860px\)\{\.legal-grid\{[^}]*\}\.legal-toc\{position:sticky/);
    assert.ok(!legalCss.slice(legalCss.indexOf('.legal-toc a{'), legalCss.indexOf('}', legalCss.indexOf('.legal-toc a{'))).includes('position:sticky'));
    assert.ok(terms.body.includes('Customer terms'));
    assert.ok(!terms.body.includes('(draft)'));
    assert.ok(!/booking agent/i.test(terms.body));
    assert.ok(terms.body.includes('Hotel Day Club is a registered business name (ABN 98 227 458 028) (&quot;<strong>Hotel Day Club</strong>&quot;, &quot;<strong>we</strong>&quot;, &quot;<strong>us</strong>&quot;).'));
    assert.ok(terms.body.includes('We do not publish a home address.'));
    assert.ok(terms.body.includes('operates an online booking platform'));
    assert.strictEqual((terms.body.match(/Stripe/g) || []).length, 1);
    assert.ok(terms.body.includes('Payment is taken by our payment provider Stripe when you book.'));
    assert.ok(terms.body.includes('ticking the acceptance box'));
    assert.ok(!terms.body.includes('ticking the boxes'));
    assert.ok(!terms.body.includes('A free date change may be available once, subject to availability.'));
    assert.ok(terms.body.includes('17. Complaints'));
    assert.ok(!terms.body.includes('Gift cards') && !terms.body.includes('food and drink credit'));
    const risk = await get(port, '/risk');
    assert.ok(risk.body.includes('actively supervised by a named adult'));
    assert.ok(risk.body.includes('>Risk warning</h1>'));
    assert.ok(!risk.body.includes('(draft)'));
    assert.ok(!risk.body.includes('NOT LEGAL ADVICE'));
    assert.strictEqual((risk.body.match(/Stripe/g) || []).length, 0);
    assert.ok(risk.body.includes('pool access pass or wristband'));
    assert.ok(risk.body.includes('Look after your own belongings.'));
    const privacy = await get(port, '/privacy');
    assert.ok(privacy.body.includes('Hotel Day Club is a registered business name (ABN 98 227 458 028) (&quot;we&quot;, &quot;us&quot;).'));
    assert.ok(privacy.body.includes('Last updated 17 November 2026'));
    assert.ok(privacy.body.includes('Effective 17 November 2026'));
    assert.ok(!privacy.body.includes('Last updated 15 November 2026'));
    assert.ok(privacy.body.includes('online booking platform'));
    assert.ok(!/booking agent/i.test(privacy.body));
    assert.ok(privacy.body.includes('do not take payment on this site yet'));
    assert.ok(privacy.body.includes('we store the time you accepted the terms'));
    assert.ok(privacy.body.includes('It does not see other hotels&#39; guests'));
    assert.ok(privacy.body.includes('Your name is shortened and your email is masked'));
    assert.ok(privacy.body.includes('no-show or an incident'));
    assert.ok(privacy.body.includes('We do not send marketing email or SMS yet'));
    assert.ok(!privacy.body.includes('two-factor authentication'));
    assert.ok(!privacy.body.includes('no automatic deletion period'));
    assert.ok(privacy.body.includes('12 months after the visit date'));
    assert.ok(privacy.body.includes('Hotels stop seeing guest names and contact details on their screens and lists 30 days after the visit.'));
    assert.ok(privacy.body.includes('13.5 We only state deletion timeframes that we will actually run as operational processes.'));
    assert.ok(!privacy.body.includes('13.6 '));
    assert.ok(privacy.body.includes('the full name of each person attending'));
    assert.ok(privacy.body.includes('the names of people attending'));
    assert.ok(privacy.body.includes('What we tell you at checkout'));
    assert.ok(privacy.body.includes('What we tell you on the waitlist and enquiry forms'));
    assert.ok(!privacy.body.includes('Short form, shown'));
    assert.ok(privacy.body.includes('Optional: you can choose to get hot-day alerts and offers by email or SMS, and unsubscribe at any time.'));
    const riskPage = await get(port, '/risk');
    assert.ok(riskPage.body.includes('The short safety reminder we send before your visit'));
    assert.ok(!riskPage.body.includes('Short version for the confirmation email'));
    const termsNoShow = await get(port, '/terms');
    assert.ok(termsNoShow.body.includes('no refund for change of mind, or if you don&#39;t turn up'));

    assert.ok(privacy.body.includes('Server logs and backups'));
    assert.ok(!privacy.body.includes('Payment is processed by Stripe'));
    assert.ok(!privacy.body.includes('your IP address'));
    assert.ok(privacy.body.includes('Google Analytics 4 (measurement ID G-9F5ZH1T4YN)'));
    assert.ok(privacy.body.includes('You can block cookies in your browser.'));
    assert.ok(privacy.body.includes('We do not run advertising pixels'));
    assert.ok(privacy.body.includes('We do not sell your information'));
    assert.ok(!home.body.includes('googletagmanager.com'));
    const mail = 'mailto:hello@hoteldayclub.com.au';
    function onlyThisMail(body, where) {
      const found = [...body.matchAll(/mailto:([^"'?\s]+)/g)].map(m => m[1]);
      assert.ok(found.length >= 1 && found.every(m => m === 'hello@hoteldayclub.com.au'), where + ' ' + found.join(','));
    }
    const link = '<a href="' + mail + '">hello@hoteldayclub.com.au</a>';
    onlyThisMail(terms.body, 'terms');
    assert.ok(terms.body.includes('17. Complaints') && terms.body.includes('Contact ' + link));
    onlyThisMail(privacy.body, 'privacy');
    assert.ok(privacy.body.includes('Access, correction and complaints') && privacy.body.includes('emailing ' + link) && privacy.body.includes('email ' + link));
    const refunds = await get(port, '/refunds');
    onlyThisMail(refunds.body, 'refunds');
    assert.ok(refunds.body.includes('Contact and complaints') && refunds.body.includes('Contact ' + link));
    assert.strictEqual((refunds.body.match(/Stripe/g) || []).length, 0);
    assert.ok(refunds.body.includes('This policy does not itself promise a free date change'));
    assert.ok(!refunds.body.includes('A free date change may be available once, subject to availability.'));
    assert.ok(terms.body.includes('You can also contact NSW Fair Trading.'));
    assert.ok(refunds.body.includes('you can contact NSW Fair Trading.'));
    onlyThisMail(faq.body, 'faq');
    assert.ok(faq.body.includes('How do I contact you?') && faq.body.includes('Email ' + link));
    assert.ok(!faq.body.includes('Jason Baranov') && !faq.body.includes('registration pending'));
    onlyThisMail(home.body, 'home');
    const forHotels = await get(port, '/for-hotels');
    assert.strictEqual(forHotels.status, 200);
    onlyThisMail(forHotels.body, 'for-hotels');
    assert.ok(forHotels.body.includes('mailto:hello@hoteldayclub.com.au?subject=Hotel%20Day%20Club%20-%20partnership%20enquiry'));
    assert.ok(!/75%|25%/.test(forHotels.body));
    assert.ok(forHotels.body.includes('Free to list, no monthly fee. You set the seating, prices, numbers and hours. Guests pay online when they book. We pay your share to your nominated bank account each month through Stripe, with a statement of every booking. The terms are set out in your hotel agreement.'));
    assert.ok(forHotels.body.includes('Your in-house guests always come first.'));
    assert.ok(forHotels.body.includes('Guests pay online when they book. We pay your share to your nominated bank account each month through Stripe, with a statement of every booking.'));
    assert.ok(!/75%|25%|commission/i.test(forHotels.body));
    assert.ok(!forHotels.body.includes('You stay in control. You stay in control.'));
    const publicPaths = ['/', '/for-hotels', '/how-it-works', '/faq', '/contact', '/privacy', '/terms', '/refunds', '/risk', '/guides', '/h/saltwater-terrace', '/destinations/sydney', '/destinations/melbourne', '/hotel/login', '/checkout?hotel=skyline-rooftop&date=' + encodeURIComponent(freeSky.date) + '&pass=chair&qty=1'];
    const legalPaths = new Set(['/privacy', '/terms', '/refunds', '/risk']);
    for (const pathName of publicPaths) {
      const doc = await get(port, pathName);
      assert.strictEqual(doc.status, 200, pathName);
      assert.ok(!/\bcommission\b/i.test(doc.body), pathName + ' mentions commission');
      const visibleCopy = doc.body.replace(/<script[\s\S]*?<\/script>/gi, '').replace(/<style[\s\S]*?<\/style>/gi, '').replace(/<[^>]+>/g, ' ');
      assert.ok(!/\d+\s*%/.test(visibleCopy), pathName + ' shows a percent');
      if (!legalPaths.has(pathName)) {
        if (pathName !== '/for-hotels') {
          assert.ok(!/stripe/i.test(doc.body), pathName + ' mentions Stripe');
        }
        assert.ok(!doc.body.includes('98 227 458 028'), pathName);
      }
      const footerAt = doc.body.indexOf('<footer');
      if (footerAt === -1) {
        assert.ok(!doc.body.includes('00 000 000 000') && !doc.body.includes('(sample)'), pathName + ' prints a sample ABN');
      } else {
        const footer = doc.body.slice(footerAt);
        assert.ok(!footer.includes('ABN') && !footer.includes('00 000 000 000'), pathName + ' footer prints an ABN');
      }
    }
    const prosePaths = ['/', '/how-it-works', '/faq', '/for-hotels', '/guides', '/guides/what-is-a-hotel-day-pass', '/guides/how-to-choose-a-hotel-pool-day-pass', '/terms', '/privacy', '/refunds', '/risk'];
    for (const pathName of prosePaths) {
      const doc = await get(port, pathName);
      assert.strictEqual(doc.status, 200, pathName);
      const prose = doc.body.replace(/<script[\s\S]*?<\/script>/gi, '').replace(/<t[dh][^>]*>[\s\S]*?<\/t[dh]>/gi, '');
      assert.ok(!prose.includes('\u2014'), pathName + ' has an em dash in prose');
      assert.ok(!/booking agent/i.test(prose), pathName);
      assert.ok(!/food and drink credit/i.test(prose), pathName);
      assert.ok(!prose.includes('[TO FILL]'), pathName);
      assert.ok(!prose.includes('Jason'), pathName);
    }
    const how = await get(port, '/how-it-works');
    assert.strictEqual(how.status, 200);
    assert.ok(!how.body.includes('Your share is set out in your hotel agreement'));
    assert.ok(!/\bshare\b/i.test(how.body.replace(/<footer[\s\S]*/i, '')));
    assert.ok(!/%|commission/i.test(how.body.replace(/<footer[\s\S]*/i, '')));
    assert.ok(how.body.includes('href="/for-hotels"'));
    assert.ok(!how.body.includes('A free date change may be available once, subject to availability.'));
    assert.ok(how.body.includes('A day pass has no hotel room, and you can&#39;t charge anything to a room.'));
    assert.ok(how.body.includes('pool access pass or wristband'));
    assert.ok(!/75%|25%/.test(how.body));
    const join = await get(port, '/hotel/join');
    assert.strictEqual(join.status, 302);
    assert.strictEqual(join.headers.location, '/for-hotels');
    assert.ok(home.body.includes('Contact ' + link));
    assert.ok(!risk.body.includes('{{CONTACT_EMAIL}}'));

    const factsDb = new Database(dbPath, { readonly: true });
    const listing = await get(port, `/h/skyline-rooftop?date=${freeSky.date}`);
    const skyStart = listing.body.indexOf('class="d2-hours-band"');
    const skyEnd = listing.body.indexOf('class="d2-hb-park"', skyStart);
    const skyBand = skyEnd > skyStart ? listing.body.slice(skyStart, skyEnd) : listing.body.slice(skyStart, skyStart + 2500);
    assert.ok(skyBand.includes('<dt>Sat to Thu</dt><dd>11am\u20134pm</dd>'), skyBand);
    assert.ok(skyBand.includes('<dt>Fri</dt><dd>Closed</dd>'), skyBand);
    assert.ok(!listing.body.includes('Wed ·'));
    const saltListing = await get(port, `/h/saltwater-terrace?date=${salt.date}`);
    const saltBand = saltListing.body.slice(saltListing.body.indexOf('class="d2-hours-band"'), saltListing.body.indexOf('</div>', saltListing.body.indexOf('class="d2-hb-park"')));
    assert.ok(saltBand.includes('10am\u20134pm'), saltBand);
    assert.ok(saltBand.includes('Monday to Sunday'), saltBand);
    const palmListing = await get(port, '/h/palm-court');
    const palmPol = palmListing.body.slice(palmListing.body.indexOf('class="d2-pol"'), palmListing.body.indexOf('id="before"'));
    const lifeguardRow = palmPol.match(/<dt>Lifeguard<\/dt><dd>([\s\S]*?)<\/dd>/);
    assert.ok(lifeguardRow && lifeguardRow[1].includes('replace adult supervision'), 'palm supervision in Lifeguard row');
    const skylineListing = await get(port, '/h/skyline-rooftop');
    assert.ok(!skylineListing.body.includes('replace adult supervision'));
    factsDb.close();

    const avail = await get(port, `/api/availability?hotel=skyline-rooftop&date=${freeSky.date}`);
    const data = JSON.parse(avail.body);
    assert.ok(!data.addons.some(a => a.code === 'late'), JSON.stringify(data.addons));
    assert.ok(/Free cancellation until 11 am, .+\(hotel time\)\.$/.test(data.cancel), data.cancel);
    if (insideWindow) {
      const soon = JSON.parse((await get(port, `/api/availability?hotel=skyline-rooftop&date=${insideDay.date}`)).body);
      assert.ok(/can't be cancelled for free/.test(soon.cancel), soon.cancel);
    }
    const saltAvail = JSON.parse((await get(port, `/api/availability?hotel=saltwater-terrace&date=${salt.date}`)).body);
    assert.ok(!saltAvail.addons.some(a => a.code === 'late'));

    const checkout = await get(port, `/checkout?hotel=skyline-rooftop&date=${freeSky.date}&pass=chair&qty=1`);
    assert.strictEqual(checkout.status, 200);
    assert.ok(checkout.body.includes('name="accept"') && checkout.body.includes('href="/terms"'));
    assert.ok(checkout.body.includes('href="/refunds"') && checkout.body.includes('href="/privacy"'));
    assert.ok(checkout.body.includes('Cancellation &amp; Refund Policy'));
    assert.ok(checkout.body.includes('Risk warning'));
    assert.ok(!checkout.body.includes('name="risk"'));
    assert.ok(!checkout.body.includes('name="rules"'));
    assert.ok(!checkout.body.includes('name="group"') && checkout.body.includes('Group and children'));
    assert.ok(!checkout.body.includes('name="share"'));
    assert.ok(checkout.body.includes('We share them, with your booking details, with Skyline Rooftop Hotel so it can check you in'));
    assert.ok(!checkout.body.includes('I agree to Hotel Day Club sharing'));
    assert.ok(checkout.body.includes('Send me hot-day alerts and offers by email. I can unsubscribe at any time.'));
    assert.ok(!checkout.body.includes('email/SMS'));
    assert.ok(!/name="marketing"[^>]*checked/.test(checkout.body));
    assert.ok(!checkout.body.includes('Card number') && !checkout.body.includes('4242'));
    assert.ok(!/stripe/i.test(checkout.body));
    assert.ok(!/fbq\(|facebook\.net|googleadservices|doubleclick|hotjar/i.test(checkout.body));
    assert.ok(!checkout.body.includes('(draft)'));
    assert.ok(checkout.body.includes('<summary>Read the full risk warning, hotel rules and group rules</summary>'));
    const consentBlock = checkout.body.slice(checkout.body.indexOf('id="co-consent"'), checkout.body.indexOf('class="co-decide"'));
    assert.ok(consentBlock.includes('<h3>Risk warning</h3>'));
    assert.ok(!consentBlock.includes('>Risk warning</a>'));
    assert.ok(checkout.body.includes('No lifeguard is on duty'));
    assert.ok(!checkout.body.includes('hotel terms apply'));
    assert.ok(checkout.body.includes(data.cancel));
    assert.ok(checkout.body.includes('Demo site. No card is collected and nothing is charged.'));
    assert.ok(checkout.body.includes('Some providers may store data overseas.'));
    assert.ok(checkout.body.includes('noindex'));

    const missing = await post(port, '/book', { hotel: 'skyline-rooftop', date: freeSky.date, pass: 'chair', qty: '1', name: 'Alex Citizen', email: 'alex@example.com', phone: '0412345678', rules: '1' });
    assert.strictEqual(missing.status, 400);
    assert.ok(missing.body.includes('Tick the box above to continue.'));

    const live = new Database(dbPath);
    live.prepare("UPDATE addons SET enabled=1 WHERE code='late' AND hotel_id IN (SELECT id FROM hotels WHERE slug IN ('saltwater-terrace','skyline-rooftop'))").run();
    live.close();
    const lateBook = await post(port, '/book', { hotel: 'saltwater-terrace', date: salt.date, pass: 'lounger', qty: '1', addon: 'late', name: 'Alex Citizen', email: 'alex@example.com', phone: '0412345678', rules: '1', terms: '1', risk: '1', group: '1', share: '1', accept: '1' });
    assert.strictEqual(lateBook.status, 409);
    assert.ok(/closing time/.test(lateBook.body), lateBook.body.slice(0, 400));

    const skyLate = await post(port, '/book', { hotel: 'skyline-rooftop', date: freeSky.date, pass: 'chair', qty: '1', addon: 'late', name: 'Alex Citizen', email: 'alex@example.com', phone: '0412345678', rules: '1', terms: '1', risk: '1', group: '1', share: '1', accept: '1' });
    assert.strictEqual(skyLate.status, 409, skyLate.body.slice(0, 300));
    assert.ok(/room guests|closing time/.test(skyLate.body), skyLate.body.slice(0, 400));

    const { sign } = require('cookie-signature');
    const liveHotel = new Database(dbPath);
    const skyRow = liveHotel.prepare("SELECT id FROM hotels WHERE slug='skyline-rooftop'").get();
    const lateAddon = liveHotel.prepare("SELECT id FROM addons WHERE hotel_id=? AND code='late'").get(skyRow.id);
    liveHotel.close();
    const hotelCookie = 'hotel=' + encodeURIComponent('s:' + sign(String(skyRow.id), 'hdc-demo-secret'));
    const addonSave = await new Promise((resolve, reject) => {
      const body = new URLSearchParams({ on: String(lateAddon.id), ['aprice_' + lateAddon.id]: '40', ['acap_' + lateAddon.id]: '10' }).toString();
      const req = http.request({ hostname: '127.0.0.1', port, path: '/hotel/addons', method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'Content-Length': Buffer.byteLength(body), Cookie: hotelCookie } }, res => {
        const chunks = [];
        res.on('data', c => chunks.push(c));
        res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks).toString() }));
      });
      req.on('error', reject);
      req.end(body);
    });
    assert.strictEqual(addonSave.status, 303, addonSave.body.slice(0, 200));
    assert.ok(decodeURIComponent(addonSave.headers.location || '').includes("can't overlap room guests only"));
    const preview = await new Promise((resolve, reject) => {
      http.get({ hostname: '127.0.0.1', port, path: '/hotel/email-preview', headers: { Cookie: hotelCookie } }, res => {
        const chunks = [];
        res.on('data', c => chunks.push(c));
        res.on('end', () => resolve({ status: res.statusCode, body: Buffer.concat(chunks).toString() }));
      }).on('error', reject);
    });
    assert.strictEqual(preview.status, 200);
    assert.ok(preview.body.includes("Tonight's email"));
    assert.ok(!preview.body.includes('Jason Baranov') && !preview.body.includes('registration pending'));
    const stillOff = new Database(dbPath, { readonly: true });
    assert.strictEqual(stillOff.prepare("SELECT enabled FROM addons WHERE id=?").get(lateAddon.id).enabled, 0);
    stillOff.close();

    const booked = await post(port, '/book', { hotel: 'skyline-rooftop', date: freeSky.date, pass: 'chair', qty: '1', name: 'Alex Citizen', email: 'alex@example.com', phone: '0412345678', rules: '1', terms: '1', risk: '1', group: '1', share: '1', accept: '1' });
    assert.strictEqual(booked.status, 303, booked.body.slice(0, 300));
    const loc = booked.headers.location;
    const page = await get(port, loc);
    assert.ok(!page.body.includes('Late access until'));
    assert.ok(page.body.includes(data.cancel));
    assert.ok(page.body.includes(', Australia'));
    assert.ok(!page.body.includes(', Sydney'));
    assert.ok(page.body.includes('Before you swim'));
    assert.ok(page.body.includes('Look after your own belongings.'));
    assert.ok(page.body.includes(offering.GuestCheckIn.line().replace(/'/g, '&#39;')));
    assert.ok(page.body.includes('A day pass has no hotel room, and you can&#39;t charge anything to a room.'));
    assert.ok(/Terms, Cancellation &amp; Refund Policy, hotel rules and risk warning: accepted at checkout \d{1,2} \w+ \d{4}, \d{1,2}:\d{2} (am|pm)\./.test(page.body));
    assert.ok(page.body.includes('>Privacy policy</a>'));
    assert.ok(page.body.includes('>Customer terms</a>'));
    assert.ok(page.body.includes('>Risk warning</a>'));
    assert.ok(page.body.includes('>Cancellation and refunds</a>'));
    assert.ok(!page.body.includes('(draft)'));
    assert.ok(page.body.includes('A confirmation email is sent to the address you gave.'));
    assert.ok(page.body.includes('This is a demo booking. No payment was taken and no real booking exists.'));
    assert.ok(!page.body.includes('No email is sent'));
    assert.strictEqual((page.body.match(/accepted at checkout/g) || []).length, 1);
    assert.ok(!page.body.includes('<dt>Rules</dt>'));
    const confirmFooter = page.body.slice(page.body.indexOf('<footer'));
    assert.ok(confirmFooter.startsWith('<footer'));
    assert.ok(!confirmFooter.includes('ABN') && !page.body.includes('00 000 000 000') && !page.body.includes('(sample)'));
    assert.ok(!page.body.includes('98 227 458 028'));
    assert.ok(!page.body.includes('Jason Baranov') && !page.body.includes('registration pending'));
    assert.ok(!page.body.includes('googletagmanager.com') && !/stripe/i.test(page.body));
    const { LegalVersions, ConsentLog } = require('../consent');
    const versions = LegalVersions.current();
    assert.deepStrictEqual(versions, {
      terms: '1.2',
      refunds: '2026-11-12',
      privacy: '2026-11-15',
      risk: '2026-11-15',
    });
    const code = String(loc || '').split('/').pop();
    const savedBook = new Database(dbPath, { readonly: true });
    const stored = savedBook.prepare('SELECT id, terms_version, refunds_version, privacy_version, risk_version, consent_at, consent_ip, marketing_opt_in, rules_text FROM bookings WHERE code=?').get(code);
    assert.deepStrictEqual({
      terms: stored.terms_version,
      refunds: stored.refunds_version,
      privacy: stored.privacy_version,
      risk: stored.risk_version,
    }, versions);
    assert.ok(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(stored.consent_at), stored.consent_at);
    assert.ok(stored.consent_ip);
    assert.strictEqual(stored.marketing_opt_in, 0);
    const logs = savedBook.prepare('SELECT kind, policy_version, consented_at, ip, terms_version, refunds_version, rules_version, risk_version, privacy_version, marketing FROM consent_log WHERE booking_id=?').all(stored.id);
    assert.strictEqual(logs.length, 1);
    const event = logs[0];
    assert.strictEqual(event.kind, 'acceptance');
    assert.strictEqual(event.terms_version, versions.terms);
    assert.strictEqual(event.refunds_version, versions.refunds);
    assert.strictEqual(event.privacy_version, versions.privacy);
    assert.strictEqual(event.risk_version, versions.risk);
    assert.strictEqual(event.rules_version, ConsentLog.rulesVersion(stored.rules_text));
    assert.strictEqual(event.marketing, 0);
    assert.strictEqual(event.consented_at, stored.consent_at);
    assert.strictEqual(event.ip, stored.consent_ip);
    assert.ok(!event.consented_at.includes('localtime'));
    savedBook.close();
    const adminCookie = 'admin=' + encodeURIComponent('s:' + sign('jason', 'hdc-demo-secret'));
    const adminPage = await get(port, '/admin/bookings?q=' + encodeURIComponent('alex@example.com'), { Cookie: adminCookie });
    assert.strictEqual(adminPage.status, 200);
    assert.ok(adminPage.body.includes(`Agreed: terms ${versions.terms}, refunds ${versions.refunds}, privacy ${versions.privacy}, risk ${versions.risk}.`));
    const csv = await get(port, '/admin/export/bookings.csv', { Cookie: adminCookie });
    assert.ok(csv.body.split('\r\n')[0].includes('terms_version,refunds_version,privacy_version,risk_version,consent_at,consent_ip'));
    assert.ok(csv.body.includes(versions.terms));
    assert.ok(csv.body.includes(stored.consent_at));
    assert.ok(!page.body.includes('googletagmanager.com'));
  } finally {
    child.kill('SIGTERM');
  }

  const abnPort = 3192;
  const abn = await start(abnPort, { ABN: '11222333444', CONTACT_EMAIL: 'desk@example.com' });
  try {
    const home = await get(abnPort, '/');
    assert.ok(!home.body.includes('00 000 000 000'));
    assert.ok(!home.body.includes('(sample)'));
    assert.ok(!home.body.includes('ABN'));
    assert.ok(!home.body.includes('11 222 333 444'));
    assert.ok(!home.body.includes('98 227 458 028'));
    assert.ok(home.body.includes('mailto:desk@example.com'));
    assert.ok(!home.body.includes('hello@hoteldayclub.com.au'));
    const terms = await get(abnPort, '/terms');
    const found = [...terms.body.matchAll(/mailto:([^"'?\s]+)/g)].map(m => m[1]);
    assert.ok(found.length >= 2 && found.every(m => m === 'desk@example.com'), found.join(','));
    assert.ok(!terms.body.includes('00 000 000 000'));
    assert.ok(!terms.body.includes('(sample)'));
    assert.ok(!terms.body.slice(terms.body.indexOf('<footer')).includes('ABN'));
    assert.strictEqual(terms.body.split('98 227 458 028').length - 1, 1);
    assert.ok(!terms.body.includes('11 222 333 444'));
    assert.ok(!terms.body.includes('{{CONTACT_EMAIL}}') && !terms.body.includes('{{ABN}}'));
    assert.ok(!terms.body.includes('Jason Baranov'));
  } finally {
    abn.kill('SIGTERM');
  }
  const badPort = 3193;
  const bad = await start(badPort, { ABN: 'not-an-abn' });
  try {
    const home = await get(badPort, '/');
    assert.ok(!home.body.includes('00 000 000 000'));
    assert.ok(!home.body.includes('(sample)'));
    assert.ok(!home.body.includes('ABN'));
    assert.ok(!home.body.includes('98 227 458 028'));
  } finally {
    bad.kill('SIGTERM');
  }
  for (const [flagPort, flag] of [[3196, '0'], [3197, '1']]) {
    const flagged = await start(flagPort, { SHOW_ABN: flag });
    try {
      const terms = await get(flagPort, '/terms');
      const privacy = await get(flagPort, '/privacy');
      assert.strictEqual(terms.body.split('98 227 458 028').length - 1, 1, 'SHOW_ABN=' + flag);
      assert.strictEqual(privacy.body.split('98 227 458 028').length - 1, 1, 'SHOW_ABN=' + flag);
      assert.ok(!terms.body.includes('00 000 000 000'), 'SHOW_ABN=' + flag);
      assert.ok(!terms.body.includes('(sample)'), 'SHOW_ABN=' + flag);
      assert.ok(!terms.body.slice(terms.body.indexOf('<footer')).includes('ABN'), 'SHOW_ABN=' + flag);
      assert.ok(!terms.body.includes('{{ABN}}'));
    } finally {
      flagged.kill('SIGTERM');
    }
  }
  const gaSnippet = '<script async src="https://www.googletagmanager.com/gtag/js?id=G-9F5ZH1T4YN"></script><script>window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}gtag(\'js\',new Date());gtag(\'config\',\'G-9F5ZH1T4YN\');</script>';
  const gaPort = 3194;
  const ga = await start(gaPort, { NODE_ENV: 'production' });
  try {
    const home = await get(gaPort, '/');
    assert.ok(home.body.includes(gaSnippet), 'homepage should include the standard gtag snippet');
    assert.ok(home.body.indexOf(gaSnippet) < home.body.indexOf('</head>'));
    const guestPages = ['/for-hotels', '/how-it-works', '/faq', '/contact', '/privacy', '/terms', '/refunds', '/risk', '/h/saltwater-terrace'];
    for (const pathName of guestPages) {
      const doc = await get(gaPort, pathName);
      assert.strictEqual(doc.status, 200, pathName);
      assert.ok(doc.body.includes(gaSnippet), pathName);
    }
    const quietCheckout = '/checkout?hotel=skyline-rooftop&date=' + encodeURIComponent(freeSky.date) + '&pass=chair&qty=1';
    const checkoutDoc = await get(gaPort, quietCheckout);
    assert.strictEqual(checkoutDoc.status, 200);
    assert.ok(!checkoutDoc.body.includes('googletagmanager.com'), 'checkout');
    assert.ok(!checkoutDoc.body.includes('G-9F5ZH1T4YN'), 'checkout');
    const missing = await get(gaPort, '/booking/HDC-99999');
    assert.ok(!missing.body.includes('googletagmanager.com'));
    assert.ok(!missing.body.includes('G-9F5ZH1T4YN'));
    const gaBooked = await post(gaPort, '/book', { hotel: 'skyline-rooftop', date: freeSky.date, pass: 'chair', qty: '1', name: 'Alex Citizen', email: 'ga-guest@example.com', phone: '0412345678', rules: '1', terms: '1', risk: '1', group: '1', share: '1', accept: '1' });
    assert.strictEqual(gaBooked.status, 303, gaBooked.body.slice(0, 200));
    const gaConfirm = await get(gaPort, gaBooked.headers.location);
    assert.strictEqual(gaConfirm.status, 200);
    assert.ok(!gaConfirm.body.includes('googletagmanager.com'));
    assert.ok(!gaConfirm.body.includes('G-9F5ZH1T4YN'));
    assert.ok(/You(?:&#39;|'|')re booked/.test(gaConfirm.body));
    for (const pathName of ['/hotel/login', '/admin/login']) {
      const doc = await get(gaPort, pathName);
      assert.strictEqual(doc.status, 200, pathName);
      assert.ok(!doc.body.includes('googletagmanager.com'), pathName);
      assert.ok(!doc.body.includes('G-9F5ZH1T4YN'), pathName);
    }
    const joinRedirect = await get(gaPort, '/hotel/join');
    assert.strictEqual(joinRedirect.status, 302);
    assert.strictEqual(joinRedirect.headers.location, '/for-hotels');
    assert.ok(!String(joinRedirect.body || '').includes('googletagmanager.com'));
    const login = await post(gaPort, '/hotel/login', { user: 'demo-saltwater', pass: 'legal-hotel-test' });
    assert.strictEqual(login.status, 302);
    const cookie = (login.headers['set-cookie'] || []).map(c => c.split(';')[0]).join('; ');
    for (const pathName of ['/hotel', '/hotel/analytics']) {
      const doc = await get(gaPort, pathName, { Cookie: cookie });
      assert.strictEqual(doc.status, 200, pathName);
      assert.ok(!doc.body.includes('googletagmanager.com'), pathName);
      assert.ok(!doc.body.includes('G-9F5ZH1T4YN'), pathName);
    }
  } finally {
    ga.kill('SIGTERM');
  }
  const offPort = 3195;
  const off = await start(offPort, { NODE_ENV: 'production', GA_MEASUREMENT_ID: '' });
  try {
    const home = await get(offPort, '/');
    assert.strictEqual(home.status, 200);
    assert.ok(!home.body.includes('googletagmanager.com'));
    assert.ok(!home.body.includes('G-9F5ZH1T4YN'));
  } finally {
    off.kill('SIGTERM');
  }
  console.log('legal checks passed');
})().catch(err => {
  console.error(err);
  process.exit(1);
});
