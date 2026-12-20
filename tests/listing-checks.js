const assert = require('assert');
const { DEMO_INTROS } = require('../seed');
const { ListingPanel, listingHtml, DetailsAlias } = require('../listingView');
const { hoursLines, cancelNote, FOOD_RULE } = require('../offering');
const { ListingD2, LATE_NOTE } = require('../listingDir2');
const { HotelClock } = require('../calendar');
const { ymd, addDays, nice } = require('../util');
const { DateHold } = require('../dateHold');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { spawn } = require('child_process');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hdc-list-'));
const dbPath = path.join(dir, 'daypass.db');

function get(port, urlPath) {
  return new Promise((resolve, reject) => {
    http.get({ hostname: '127.0.0.1', port, path: urlPath }, res => {
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks).toString() }));
    }).on('error', reject);
  });
}
function post(port, urlPath, fields, headers = {}) {
  const body = fields instanceof URLSearchParams ? fields.toString() : new URLSearchParams(fields).toString();
  return new Promise((resolve, reject) => {
    const req = http.request({
      hostname: '127.0.0.1', port, path: urlPath, method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'Content-Length': Buffer.byteLength(body), ...headers },
    }, res => {
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks).toString() }));
    });
    req.on('error', reject);
    req.end(body);
  });
}
function leadAndMeta(body, slug, name, area) {
  const intro = DEMO_INTROS[slug];
  assert.ok(body.includes(`${intro.tagline}.`) && body.includes(intro.blurb), slug);
  const meta = body.match(/<meta name="description" content="([^"]*)">/);
  const og = body.match(/<meta property="og:description" content="([^"]*)">/);
  const tw = body.match(/<meta name="twitter:description" content="([^"]*)">/);
  const expected = `${name} is a fictional example in ${area}. Stock photos. No real booking is taken on this demo.`.replace(/&/g, '&amp;');
  assert.ok(meta && meta[1].length <= 155, slug);
  assert.strictEqual(meta[1], expected, slug);
  assert.strictEqual(og[1], expected, slug);
  assert.strictEqual(tw[1], expected, slug);
  assert.ok(!meta[1].includes(intro.blurb.slice(0, 24)), slug);
  const ld = body.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
  assert.ok(ld && !ld[1].includes(intro.blurb.slice(0, 24)), slug);
}

function venueRow(body, name) {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const at = body.indexOf('class="d2-os"');
  if (at >= 0) {
    const end = body.indexOf('</ul>', at);
    if (end > at) {
      const m = new RegExp('<li>(?:<svg[^>]*>.*?</svg>)?(?:<a href="#explore">)?' + escaped + '(?:</a>)?</li>').exec(body.slice(at, end));
      if (m) return m[0];
    }
  }
  const exStart = body.indexOf('id="explore"');
  if (exStart < 0) return null;
  const exEnd = body.indexOf('id="d2-explore-sheet"', exStart);
  const slice = body.slice(exStart, exEnd > exStart ? exEnd : exStart + 12000);
  const h3 = new RegExp('<h3>' + escaped + '</h3>').exec(slice);
  if (!h3) return null;
  const artClose = slice.indexOf('</article>', h3.index);
  return artClose > h3.index ? slice.slice(h3.index, artClose) : h3[0];
}

function start(port, extraEnv = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['server.js'], {
      cwd: path.join(__dirname, '..'),
      env: { ...process.env, PORT: String(port), DB_PATH: dbPath, DATA_DIR: '', ADMIN_PASSWORD: 'list-admin', DEMO_HOTEL_PASSWORD: 'list-hotel', ...extraEnv },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let log = '';
    const timer = setTimeout(() => reject(new Error('server did not start\n' + log)), 20000);
    child.stdout.on('data', c => { log += c; if (log.includes('Hotel Day Club demo')) { clearTimeout(timer); resolve(child); } });
    child.stderr.on('data', c => { log += c; });
    child.on('exit', code => reject(new Error('server exited ' + code + '\n' + log)));
  });
}

function hourCell(day, time, today) {
  const label = day === today ? `${day} (today)` : day;
  return `<th scope="row">${label}</th><td>${time}</td>`;
}
function listingFacts(db, slug) {
  const hotel = db.prepare('SELECT * FROM hotels WHERE slug=?').get(slug);
  const wd = new Date(HotelClock.today(hotel) + 'T12:00:00').getDay();
  return { line: ListingPanel.titleLine(hotel.area, hoursLines(db, hotel), wd), today: ListingPanel.DAY[wd] };
}

assert.strictEqual(ListingPanel.leftText(10), '10 left');
assert.strictEqual(ListingPanel.leftText(11), '');
assert.strictEqual(ListingPanel.leftText(0), '');
assert.strictEqual(ListingPanel.towelText(1), 'Towels included');
assert.strictEqual(ListingPanel.towelText(4), 'Towels included');
assert.strictEqual(ListingPanel.towelFor([], 2), '');
assert.strictEqual(ListingPanel.viewAllLabel(4), '');
assert.strictEqual(ListingPanel.viewAllLabel(7), 'View all 7 photos');
const daily = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'].map(day => ({ day, time: '10am\u20134pm' }));
assert.strictEqual(ListingPanel.titleLine('Eastern Beaches', daily, 5), 'Daily 10am\u20134pm · Eastern Beaches');
const mixed = daily.map(row => (row.day === 'Friday' ? { day: 'Friday', time: 'Closed' } : { day: row.day, time: '11am\u20134pm' }));
assert.strictEqual(ListingPanel.titleLine('North Sydney', mixed, 5), 'Closed today · North Sydney');
assert.strictEqual(ListingPanel.titleLine('North Sydney', mixed, 1), 'Today 11am\u20134pm · North Sydney');
assert.ok(ListingPanel.hoursTable(mixed, 1).includes('<tr class="is-today"><th scope="row">Monday (today)</th><td>11am\u20134pm</td></tr>'));
assert.ok(ListingPanel.hoursTable(mixed, 1).includes('<th scope="row">Friday</th><td>Closed</td>'));
const appCss = fs.readFileSync(path.join(__dirname, '..', 'public/app.css'), 'utf8');
assert.ok(appCss.includes('.listing .hours-table{width:100%;max-width:340px'));
assert.ok(appCss.includes('.listing .hours-table tr.is-today th,.listing .hours-table tr.is-today td{font-weight:700}'));
const pickerCss = fs.readFileSync(path.join(__dirname, '..', 'public/pickers.css'), 'utf8');
assert.ok(pickerCss.includes('min-height:44px;min-width:44px'));
assert.ok(pickerCss.includes('minmax(44px,1fr)'));
const pickerJs = fs.readFileSync(path.join(__dirname, '..', 'public/pickers.js'), 'utf8');
assert.ok(pickerJs.includes('aria-label="Calendar key"'));
for (const word of [' Open</li>', ' Closed</li>', ' Selected</li>']) assert.ok(pickerJs.includes(word), word);
assert.ok(!pickerJs.includes('Sold out</li>'), 'the key does not include Sold out');
assert.ok(!pickerJs.includes('is-sold'));
assert.ok(pickerJs.includes('class="pk-day pk-key is-on"'), 'selected mark uses the selected cell class');
assert.ok(pickerJs.includes("b.classList.add('is-on')"), 'selected cells use is-on');
assert.ok(pickerJs.includes('class="pk-day pk-key" disabled'), 'closed mark is a disabled day cell');
assert.ok(pickerJs.includes('b.disabled = true'), 'closed cells are disabled day buttons');
assert.ok(!pickerCss.includes('.pk-key-sel') && !pickerCss.includes('.pk-key-sold') && !pickerCss.includes('.pk-key-open'));
const selectedRule = pickerCss.match(/\.pk-day\.is-on\{[^}]*\}/);
assert.ok(selectedRule && selectedRule[0].includes('background:var(--hdc-rose)'), selectedRule && selectedRule[0]);
assert.ok(!/#FF6B57/i.test(pickerCss));
assert.ok(!/#0A1428/i.test(pickerCss));
assert.strictEqual(DetailsAlias.replacement('#details'), '');
assert.strictEqual(DetailsAlias.replacement('#inclusions'), '#details');
assert.strictEqual(DetailsAlias.replacement('#location'), '#details');
assert.strictEqual(DetailsAlias.replacement('#policies'), '#details');
assert.strictEqual(DetailsAlias.replacement('#seating'), '#passes');
const closedRule = pickerCss.match(/\.pk-day:disabled\{[^}]*\}/);
assert.ok(closedRule && closedRule[0].includes('text-decoration:line-through') && closedRule[0].includes('background:var(--hdc-tint)'), closedRule && closedRule[0]);
assert.ok(pickerCss.includes('.pk-legend{display:flex;flex-wrap:nowrap'));
assert.ok(pickerCss.includes('.pk-inline{') && pickerCss.includes('overflow:visible'));
assert.ok(pickerCss.includes('.pk-cal-note{') && pickerCss.includes('padding:0 0 4px'));
assert.strictEqual(ListingPanel.stepDay('', '2026-11-13', '2027-02-11', -1), '');
assert.strictEqual(ListingPanel.stepDay('', '2026-11-13', '2027-02-11', 1), '2026-11-13');
assert.strictEqual(ListingPanel.stepDay('2026-11-13', '2026-11-13', '2027-02-11', -1), '');
assert.strictEqual(ListingPanel.stepDay('2026-11-13', '2026-11-13', '2027-02-11', 1), '2026-11-14');
assert.strictEqual(ListingPanel.stepDay('2026-11-10', '2026-11-13', '2027-02-11', 1), '2026-11-13');
assert.strictEqual(ListingPanel.stepDay('2027-02-11', '2026-11-13', '2027-02-11', 1), '');
assert.strictEqual(ListingPanel.stepDay('2026-11-20', '2026-11-13', '2027-02-11', -1), '2026-11-19');
const soldCopy = DateHold.offerCopy('soldout', 'Sat, 14 Nov', 'Sun, 15 Nov');
assert.strictEqual(soldCopy.line, 'Sold out on Sat, 14 Nov.');
assert.strictEqual(soldCopy.tryLabel, 'Try Sun, 15 Nov');
assert.strictEqual(soldCopy.see, 'See Sun, 15 Nov');
assert.strictEqual(soldCopy.button, 'Sold out on Sat, 14 Nov');
assert.strictEqual(soldCopy.empty, '');
assert.ok(!soldCopy.line.includes('\u2014') && !soldCopy.see.includes('\u2014'));
const closedCopy = DateHold.offerCopy('closed', 'Mon, 2 Nov', '');
assert.strictEqual(closedCopy.word, 'Closed');
assert.strictEqual(closedCopy.empty, 'No open dates in the next 90 days.');
function readOpen(hotelId, day) {
  if (day < '2026-11-16') return [{ id: 7, remaining: 0, past: false, blocked: null }, { id: 8, remaining: 0, past: false, blocked: null }];
  if (day === '2026-11-16') return [{ id: 7, remaining: 0, past: false, blocked: null }, { id: 8, remaining: 4, past: false, blocked: null }];
  return [{ id: 7, remaining: 2, past: false, blocked: null }, { id: 8, remaining: 4, past: false, blocked: null }];
}
assert.strictEqual(DateHold.earliestOpen(readOpen, 1, [{ id: 7 }, { id: 8 }], 2, '2026-11-13', '2026-11-14'), '2026-11-16');
assert.ok(appCss.includes('@keyframes price-tick{from{opacity:0;transform:translateY(-8px)}'));
assert.ok(appCss.includes('html.js .book-bar{transform:translateY(110%);transition:transform 300ms cubic-bezier(.2,.7,.2,1)}'));
assert.ok(appCss.includes('.price-num.is-tick{animation:none}'));
assert.ok(appCss.includes('html.js .book-bar{transition:none}'));
assert.ok(appCss.includes('.day-step-btn{display:inline-flex') && appCss.includes('min-width:44px;min-height:44px'));
assert.ok(appCss.includes('.listing .l-layout{display:flex;flex-direction:column;gap:0;padding-top:0;align-items:stretch}'));
assert.ok(appCss.includes('.listing .l-main>section,.listing .book-slot,.listing .day-how{align-self:stretch;width:auto;min-width:0}'));
assert.ok(appCss.includes('.listing #amenities{order:4;margin-top:40px;margin-bottom:0}'));
assert.ok(/@media \(max-width:380px\)\{\s*\.listing \.l-tabs nav\{gap:8px\}/.test(appCss));
function sampleListing(photos, remaining) {
  return listingHtml({
    h: { name: 'Gallery Check (Demo)', slug: 'gallery-check', area: 'Eastern Beaches', tagline: 'Pool', blurb: 'A pool.', photos, is_demo: 1 },
    date: '2026-11-20', minDate: '2026-11-13', maxDate: '2027-02-01', closed: '',
    passes: [{ id: 1, code: 'lounger', name: 'Sun lounger', kind: 'lounger', holds: 1, price: 45, description: '' }],
    av: [{ id: 1, code: 'lounger', remaining, holds: 1, price: 45, featured: 1 }],
    from: 45, cancel: 'Pick a date.', know: 'Free cancellation until 24 hours before access hours start.',
    included: [], addonList: '', policy: { body: '', note: '' }, accessByPass: {}, foodLine: '', passCode: 'lounger', qty: 1,
  });
}
const fourPhotos = sampleListing(['a.jpg', 'b.jpg', 'c.jpg', 'd.jpg'], 4);
assert.ok(fourPhotos.includes('id="g-count"'));
assert.ok(fourPhotos.includes('g-wrap'));
assert.ok(fourPhotos.includes('1 / 4'));
assert.ok(!fourPhotos.includes('pc-chip'));
const sevenPhotos = sampleListing(['a.jpg', 'b.jpg', 'c.jpg', 'd.jpg', 'e.jpg', 'f.jpg', 'g.jpg'], 24);
assert.ok(sevenPhotos.includes('1 / 7'));

(async () => {
  const port = 3217;
  const child = await start(port);
  try {
    const home = await get(port, '/');
    assert.ok(home.body.includes('class="hdc-date"'));
    assert.ok(home.body.includes('class="hdc-pick"'));
    assert.ok(home.body.includes('name="want"'));
    assert.ok(home.body.includes('>What</label>'));
    assert.ok(!home.body.includes('Any seat'));
    assert.ok(home.body.includes('id="wl-dest"'));
    const poolHop = await get(port, '/?want=pool');
    assert.strictEqual(poolHop.status, 301);
    assert.ok(String(poolHop.headers.location).includes('/search?want=pool'));
    const pool = await get(port, '/search?want=pool');
    assert.ok(pool.body.includes('Saltwater Terrace'));
    assert.ok(!home.body.includes(DEMO_INTROS['bayview-spa'].blurb));
    assert.ok(!pool.body.includes(DEMO_INTROS['saltwater-terrace'].blurb));
    const spaHop = await get(port, '/?want=spa');
    assert.strictEqual(spaHop.status, 301);
    const spa = await get(port, '/search?want=spa');
    assert.ok(spa.body.includes('Bayview Spa'));
    assert.ok(spa.body.includes('Harbourside Lido'));
    assert.ok(!spa.body.includes('Saltwater Terrace'));
    assert.ok(!spa.body.includes(DEMO_INTROS['harbourside-lido'].blurb));
    const gymHop = await get(port, '/?want=gym');
    assert.strictEqual(gymHop.status, 301);
    const gym = await get(port, '/search?want=gym');
    assert.ok(gym.body.includes('Skyline Rooftop'));
    assert.ok(!gym.body.includes('Palm Court'));
    const bothHop = await get(port, '/?want=pool-spa');
    assert.strictEqual(bothHop.status, 301);
    const both = await get(port, '/search?want=pool-spa');
    assert.ok(both.body.includes('Bayview Spa'));
    assert.ok(!both.body.includes('Manly Sands'));

    const salt = await get(port, '/h/saltwater-terrace');
    assert.strictEqual(salt.status, 200);
    leadAndMeta(salt.body, 'saltwater-terrace', 'The Saltwater Terrace', 'Eastern Beaches');
    assert.ok(salt.body.includes('id="passes"'));
    assert.ok(!salt.body.includes('id="included"'));
    assert.ok(!salt.body.includes('class="inc-grid"'));
    assert.ok(!salt.body.includes('class="pass-filter"'));
    assert.ok(salt.body.includes('aria-expanded="false"'));
    assert.ok(!salt.body.includes('>View details</summary>'));
    assert.ok(!salt.body.includes('class="pass-detail"'));
    assert.ok(salt.body.includes('type="button"'));
    const incAt = salt.body.indexOf('class="d2-inc"');
    const incList = incAt >= 0 ? salt.body.slice(incAt, salt.body.indexOf('</ul>', incAt)) : '';
    assert.ok(!/\d+\s*towels|Towels:\s*\d/i.test(incList));
    assert.ok(!/food|drink|café|cafe|\bbar\b/i.test(incList));
    assert.ok(salt.body.includes('Towels included'));
    assert.ok(salt.body.includes('Fits 1'));
    assert.ok(salt.body.includes('Fits 2, price per booking'));
    assert.ok(salt.body.includes('Fits 4, price per booking'));
    assert.ok(!salt.body.includes('2 towels'));
    assert.ok(!salt.body.includes('Towels: 1 per person'));
    assert.ok(!salt.body.includes('4 towels'));
    const passNames = ['lounger', 'daybed', 'cabana'];
    const amenityLists = [];
    for (const code of passNames) {
      const at = salt.body.indexOf(`data-pass="${code}"`);
      assert.ok(at >= 0, code);
      const card = salt.body.slice(at, salt.body.indexOf('</a>', at));
      const fit = (card.match(/<p class="fit">([^<]*)<\/p>/) || [])[1] || '';
      assert.ok(/^Fits \d+, price per (person|booking)$/.test(fit.trim()), code + ' ' + fit);
      assert.ok(!/\d+ towel/i.test(card), code);
      amenityLists.push(card);
    }
    assert.strictEqual(amenityLists.length, 3);
    assert.ok(!salt.body.includes('1 × Towels'));
    assert.ok(!salt.body.includes('2 × Towels'));
    assert.ok(!salt.body.includes('4 × Towels'));
    const towelDb = new (require('better-sqlite3'))(dbPath);
    towelDb.prepare('UPDATE hotels SET towels=0 WHERE slug=?').run('palm-court');
    towelDb.close();
    const noTowel = await get(port, '/h/palm-court');
    assert.ok(noTowel.body.includes('Bring your own towel'));
    assert.ok(!noTowel.body.includes('>Towels included<'));
    const towelDb2 = new (require('better-sqlite3'))(dbPath);
    towelDb2.prepare('UPDATE hotels SET towels=1 WHERE slug=?').run('palm-court');
    towelDb2.close();
    assert.ok(salt.body.includes('Each price is for the guests that pass fits') || salt.body.includes('From $'));
    assert.ok(!salt.body.includes('1 guest'));
    assert.ok(!salt.body.includes('Pool access'));
    const seatLounger = await get(port, '/h/saltwater-terrace');
    const seatDaybed = await get(port, '/h/saltwater-terrace');
    const seatCabana = await get(port, '/h/saltwater-terrace');
    assert.ok(!seatLounger.body.includes('× Towels'));
    assert.ok(!seatLounger.body.includes('Towels: 1 per person'));
    assert.ok(!seatLounger.body.includes('Pay the venue directly. Menus, prices and opening hours are set by the venue.'));
    assert.ok(!salt.body.includes('<summary>Parking</summary>'));
    assert.ok(!salt.body.includes('Train and bus'));
    assert.ok(!salt.body.includes('value="food"'));
    assert.ok(!salt.body.includes('value="welcome"'));
    assert.ok(!salt.body.includes('value="poolside"'));
    assert.ok(salt.body.includes('Fitness centre access'));
    assert.ok(!salt.body.includes('Prepaid food and drink credit'));
    assert.ok(!salt.body.includes('Welcome drink'));
    assert.ok(!salt.body.includes('Poolside food and drink'));
    assert.ok(salt.body.includes('Food and drink are not sold through Hotel Day Club. You buy and pay for them at the venue.'));
    assert.ok(!salt.body.includes('extra-static'));
    assert.ok(salt.body.includes('Parking'));
    assert.ok(salt.body.includes('$18'));
    assert.ok(!salt.body.includes('Train and bus'));
    assert.ok(!salt.body.includes('Bondi Junction'));
    assert.ok(!salt.body.includes('Day guests check in'));
    assert.ok(!salt.body.includes('30 a day'));
    assert.ok(!/\b\d+ a day\b/.test(salt.body));
    const saltHoursBlock = salt.body.slice(salt.body.indexOf('id="hours"'), salt.body.indexOf('id="getting-there"'));
    const saltDb = new (require('better-sqlite3'))(dbPath, { readonly: true });
    const saltFacts = listingFacts(saltDb, 'saltwater-terrace');
    saltDb.close();
    const saltMeta = salt.body.slice(salt.body.indexOf('class="muted l-meta"'), salt.body.indexOf('day-lead'));
    assert.ok(!saltMeta.includes('Sun lounger'));
    assert.ok(!saltMeta.includes('New ·'));
    assert.ok(salt.body.includes('18 Demo Terrace'));
    const saltPass = salt.body.indexOf('id="passes"');
    const saltExtras = salt.body.indexOf('id="addons-list"');
    const saltHours = salt.body.indexOf('id="hours"');
    const saltThere = salt.body.indexOf('id="getting-there"');
    const saltPolicy = salt.body.indexOf('id="policy"');
    const saltCancel = salt.body.indexOf('id="cancel-fold"');
    const saltKnow = salt.body.indexOf('id="before"');
    const saltBook = salt.body.indexOf('aria-label="Before you book"');
    const saltHead = salt.body.slice(salt.body.indexOf('listing-head'), salt.body.indexOf('day-kicker'));
    assert.ok(!saltHead.includes('18 Demo Terrace'));
    assert.ok(!saltHead.includes('View map'));
    assert.ok(!salt.body.includes('Get directions'));
    assert.ok(!salt.body.includes('Apple Maps'));
    assert.ok(!salt.body.includes("can't be cancelled for free"));
    assert.ok(salt.body.includes('>Lifeguard</dt><dd>Not on duty</dd>'));
    assert.ok(salt.body.includes('>Pool</dt><dd>Outdoor</dd>'));
    assert.ok(salt.body.includes('>Heated</dt><dd>Yes</dd>'));
    assert.ok(salt.body.includes('Example information for a fictional hotel.'));
    assert.ok(!salt.body.includes('<iframe'));
    assert.ok(!salt.body.includes('export/embed.html'));
    assert.ok(!salt.body.includes('<script src="/vendor/leaflet/leaflet.js">'));
    assert.ok(!salt.body.includes('Most popular'));
    assert.ok(salt.body.includes('Food and drink are not sold through Hotel Day Club. You buy and pay for them at the venue.'));
    assert.ok(!salt.body.includes('optional food and drink credit'));
    const whyAt = salt.body.indexOf('class="why-no"');
    const why = salt.body.slice(whyAt, salt.body.indexOf('</p>', whyAt));
    assert.ok(!/[★☆]|\bstars?\b|\/\s*5\b|\d/.test(why));
    const notInc = salt.body.slice(salt.body.indexOf('<ul class="not-inc">'), salt.body.indexOf('</ul>', salt.body.indexOf('<ul class="not-inc">')));
    assert.ok(!notInc.includes(FOOD_RULE));
    const goodToKnow = salt.body.slice(salt.body.indexOf('id="before"'));
    assert.strictEqual(goodToKnow.split(FOOD_RULE).length - 1, 1, 'food rule once in good to know');
    const exSheetEnd = salt.body.indexOf('</dialog>', salt.body.indexOf('id="d2-explore-sheet"'));
    const exSheet = salt.body.slice(salt.body.indexOf('id="d2-explore-sheet"'), exSheetEnd > 0 ? exSheetEnd : undefined);
    assert.strictEqual(exSheet.split(FOOD_RULE).length - 1, 0, 'no food rule in explore sheet');
    const saltBand = salt.body.slice(salt.body.indexOf('class="d2-hours-band"'), salt.body.indexOf('class="d2-hb-park"'));
    assert.ok(saltBand.includes('<dt>Mon to Sun</dt><dd>10am\u20134pm</dd>'), 'saltwater hours label and time');
    assert.ok(saltBand.includes('10am\u20134pm'), saltBand.slice(0, 400));
    assert.ok(!salt.body.includes('id="season"'));
    assert.ok(!salt.body.includes('Season and closed dates'));
    assert.ok(salt.body.includes('Free cancellation up to 24 hours before your access hours start.'));
    assert.ok(!salt.body.includes('before the day starts'));
    assert.ok(salt.body.includes('The Saltwater Terrace day pass'));
    assert.ok(salt.body.includes('a confirmation email is sent to the address you give'));
    assert.ok(salt.body.includes('This demo does not take a payment and is not a reservation at a real hotel.'));
    assert.ok(!salt.body.includes('24 hours to cancel'));
    const slugs = ['saltwater-terrace', 'skyline-rooftop', 'harbourside-lido', 'palm-court', 'manly-sands', 'bayview-spa'];
    for (const slug of slugs) {
      const page = slug === 'saltwater-terrace' ? salt : await get(port, '/h/' + slug);
      assert.strictEqual(page.status, 200, slug);
      assert.ok(!page.body.includes('Season and closed dates'), slug);
      assert.ok(!page.body.includes('id="season"'), slug);
      assert.ok(page.body.includes('id="before"'), slug + ' good to know section');
      const gtkBlock = page.body.slice(page.body.indexOf('id="before"'));
      assert.strictEqual(gtkBlock.split(FOOD_RULE).length - 1, 1, slug + ' food rule once in good to know');
      const exSec = page.body.slice(page.body.indexOf('id="explore"'), page.body.indexOf('id="details"'));
      assert.strictEqual(exSec.split(FOOD_RULE).length - 1, 0, slug + ' no food rule in explore');
      assert.ok(!/your pass|During pass hours/i.test(exSec), slug + ' place-only explore');
      const amenityAt = page.body.indexOf('id="amenities"');
      if (amenityAt >= 0) {
        assert.ok(page.body.indexOf('id="passes"') < amenityAt, slug + ' amenities after passes');
        assert.ok(page.body.indexOf('class="l-title"') < amenityAt, slug + ' title before amenities');
      }
      if (page.body.includes('>Pay the venue</b>')) assert.ok(page.body.includes('On site (not included)'), slug);
    }
    const closedDb = new (require('better-sqlite3'))(dbPath, { readonly: true });
    const closedHotel = closedDb.prepare("SELECT id FROM hotels WHERE slug='saltwater-terrace'").get();
    const closedRow = closedDb.prepare('SELECT date, reason FROM blocked_dates WHERE hotel_id=? ORDER BY date').get(closedHotel.id);
    closedDb.close();
    assert.ok(closedRow && closedRow.date);
    assert.ok(salt.body.includes('data-closed="'));
    assert.ok(salt.body.includes(closedRow.date));
    const closedCheckout = await get(port, `/checkout?hotel=saltwater-terrace&date=${closedRow.date}&pass=lounger&qty=1`);
    assert.strictEqual(closedCheckout.status, 303);
    const closedLoc = String(closedCheckout.headers.location || '');
    assert.ok(closedLoc.startsWith('/h/saltwater-terrace'), closedLoc);
    assert.ok(closedLoc.includes(closedRow.date), closedLoc);
    assert.ok(!closedLoc.includes('/checkout'));
    const closedListing = await get(port, closedLoc.split('#')[0]);
    assert.strictEqual(closedListing.status, 200);
    assert.ok(salt.body.includes('Show your QR code at check-in.'));
    assert.ok(salt.body.includes('Help when you need it'));
    assert.ok(salt.body.includes('href="/contact"'));
    assert.ok(salt.body.includes('href="#explore">Pool bar'), 'pool bar links to explore');
    const poolBar = venueRow(salt.body, 'Pool bar');
    assert.ok(poolBar, 'pool bar venue row or explore card');
    assert.ok(poolBar.includes('From 11am'), 'pool bar card shows it opens from 11am');
    assert.ok(!poolBar.includes('Food and drink available to purchase'));
    assert.ok(!/included in your pass/i.test(poolBar));
    assert.match(poolBar, /class="d2-ex-chip">Not included<\/span>/, 'pool bar Not included chip on explore card');
    assert.ok(!seatLounger.body.includes('looking straight out to the Pacific'));
    assert.ok(seatLounger.body.includes('On site (not included)'));
    assert.ok(seatLounger.body.includes('/assets/photos/infinity-ocean.jpg'));
    assert.ok(!salt.body.includes("$('#qty').value"));
    assert.ok(!salt.body.includes('spots left'), 'listing without date must not show scarcity');
    assert.ok(!salt.body.includes('Wed ·'));
    assert.ok(!/>\s*Seat\s*</.test(salt.body));
    assert.ok(!salt.body.includes('quietest'));
    assert.ok(salt.body.includes('href="#passes"'));
    assert.ok(salt.body.includes('id="explore"'));
    assert.ok(!salt.body.includes('id="overview"'));
    assert.ok(salt.body.includes('hashchange'));
    assert.ok(!/id="day-prev"[^>]*href=/.test(salt.body));
    assert.ok(salt.body.includes('aria-live="polite"'));
    assert.ok(salt.body.includes('aria-label="Previous photo"'));
    assert.ok(salt.body.includes('aria-label="Next photo"'));
    assert.ok(salt.body.includes('aria-label="Close"'));
    assert.ok(!salt.body.includes('class="view-all"'));
    assert.ok(salt.body.includes('IntersectionObserver'));
    assert.ok(salt.body.includes("matchMedia('(prefers-reduced-motion: reduce)')"));
    assert.ok(salt.body.includes("behavior:reduce?'auto':'smooth'"));
    assert.ok(!salt.body.includes('class="pc-chip"'));
    assert.ok(!salt.body.includes("What's included in the price?"));
    const gtk = salt.body.slice(salt.body.indexOf('class="gtk-band"'), salt.body.indexOf('class="book-bar"'));
    assert.ok(!gtk.includes('Complimentary Wi-Fi'));
    assert.ok(!gtk.includes('Luggage storage'));
    assert.ok(!/>\s*Reviews\s*</.test(salt.body));
    assert.ok(!/star rating|\b5 star\b|★|aggregateRating|class="stars"|class="rate"/i.test(salt.body));
    assert.ok(!/\bbed\s*#?\s*\d+\b/i.test(salt.body));
    assert.ok(!salt.body.includes('ResortPass'));
    assert.ok(!salt.body.includes('for="qty">Guests'));
    assert.ok(salt.body.includes('action="/checkout"'));
    assert.ok(!salt.body.includes('class="pass-continue"'));
    assert.ok(salt.body.includes('Food and drink are not sold through Hotel Day Club. You buy and pay for them at the venue.'));
    assert.ok(!salt.body.includes('Sold out for this date - pick another date'));
    assert.ok(salt.body.includes('showModal'));
    assert.ok(salt.body.includes("location.hash"));
    assert.ok(!salt.body.includes('seat_detail_open'));
    assert.ok(!salt.body.includes('seat_select'));
    assert.ok(!salt.body.includes('seat_continue'));

    const pre = await get(port, '/h/saltwater-terrace?pass=daybed');
    assert.strictEqual(pre.status, 200);
    assert.ok(/<input type="radio" name="pass" value="daybed"[^>]*\schecked>/.test(pre.body));
    assert.ok(!/<input type="radio" name="pass" value="lounger"[^>]*\schecked>/.test(pre.body));
    assert.ok(/<input type="radio" name="pass" value="lounger"[^>]*\schecked>/.test(salt.body) === false || salt.body.includes('id="book"'));

    const Sqlite = require('better-sqlite3');
    const clockDb = new Sqlite(dbPath, { readonly: true });
    const clockHotel = clockDb.prepare("SELECT id, timezone FROM hotels WHERE slug='saltwater-terrace'").get();
    const listToday = HotelClock.today({ timezone: clockHotel.timezone });
    clockDb.close();
    const listMax = ymd(addDays(new Date(listToday + 'T12:00:00'), 90));
    assert.ok(salt.body.includes(`max="${listMax}"`), 'calendar max is today plus 90');
    const edge = await get(port, `/h/saltwater-terrace?date=${listMax}&qty=1`);
    assert.strictEqual(edge.status, 200);
    const pastDay = ymd(addDays(new Date(listToday + 'T12:00:00'), -3));
    const pastPage = await get(port, `/h/saltwater-terrace?date=${pastDay}&pass=lounger&qty=1&notice=1`);
    assert.strictEqual(pastPage.status, 200);
    assert.ok(pastPage.body.includes('id="d2-hold"'));

    const soldDay = ymd(addDays(new Date(listToday + 'T12:00:00'), 12));
    const soldNext = ymd(addDays(new Date(soldDay + 'T12:00:00'), 1));
    const shutDay = ymd(addDays(new Date(listToday + 'T12:00:00'), 20));
    const shutNext = ymd(addDays(new Date(shutDay + 'T12:00:00'), 1));
    const offerDb = new Sqlite(dbPath);
    const offerPasses = offerDb.prepare('SELECT id, daily_cap, price FROM pass_types WHERE hotel_id=?').all(clockHotel.id);
    assert.ok(offerPasses.some(p => p.daily_cap > 0));
    const insertBooking = offerDb.prepare(`INSERT INTO bookings (code, hotel_id, pass_type_id, date, qty, unit_price, total, guest_name, email, phone, status)
      VALUES (?, ?, ?, ?, ?, ?, ?, 'Sold Guest', 'sold@example.com', '0412000000', 'confirmed')`);
    for (const pass of offerPasses) {
      if (pass.daily_cap > 0) insertBooking.run(`B7S${pass.id}`, clockHotel.id, pass.id, soldDay, pass.daily_cap, pass.price, pass.price * pass.daily_cap);
    }
    offerDb.prepare('INSERT INTO blocked_dates (hotel_id, date, reason) VALUES (?, ?, ?)').run(clockHotel.id, shutDay, 'Private event');
    offerDb.close();
    try {
      const soldPage = await get(port, `/h/saltwater-terrace?date=${soldDay}&qty=1`);
      assert.strictEqual(soldPage.status, 200);
      const shutPage = await get(port, `/h/saltwater-terrace?date=${shutDay}&qty=1`);
      assert.strictEqual(shutPage.status, 200);
      assert.ok(shutPage.body.includes(shutDay) && shutPage.body.includes('Private event'), 'closed dates and reasons reach the booking sheet');
      assert.ok(shutPage.body.includes('id="date-alert"') === false);
    } finally {
      const cleanup = new Sqlite(dbPath);
      cleanup.prepare("DELETE FROM bookings WHERE code LIKE 'B7S%'").run();
      cleanup.prepare('DELETE FROM blocked_dates WHERE hotel_id=? AND date=?').run(clockHotel.id, shutDay);
      cleanup.close();
    }

    const bay = await get(port, '/h/bayview-spa');
    leadAndMeta(bay.body, 'bayview-spa', 'Bayview Spa Hotel', 'Eastern Suburbs');
    assert.ok(bay.body.includes('>Ages</dt><dd>18+</dd>'));
    assert.ok(bay.body.includes('>Children</dt><dd>No children</dd>'));
    assert.ok(!bay.body.includes('18+ on weekdays'));
    assert.ok(!bay.body.includes('Adults only (18+).'));
    assert.ok(bay.body.includes('Spa treatment credit'));
    assert.ok(bay.body.includes('$30'));
    assert.ok(!bay.body.includes('Spa treatment discount'));
    assert.ok(bay.body.includes('>Pool</dt><dd>Indoor bathhouse and outdoor pool</dd>'));
    assert.ok(!bay.body.includes('>Pool</dt><dd>Indoor and outdoor</dd>'));
    assert.ok(bay.body.includes('>Heated</dt><dd>Yes</dd>'));
    assert.ok(bay.body.includes('heated outdoor pool'));
    const baySeat = await get(port, '/h/bayview-spa');
    assert.strictEqual(baySeat.status, 200);
    assert.ok(!baySeat.body.includes('during the visit'));
    assert.ok(!baySeat.body.includes('<b>Café</b>'));
    assert.ok(!baySeat.body.includes('<b>Bar</b>'));

    const manly = await get(port, '/h/manly-sands');
    leadAndMeta(manly.body, 'manly-sands', 'Manly Sands House', 'Northern Beaches');
    assert.ok(manly.body.includes('steps from the beach'));
    assert.ok(!manly.body.includes('water line'));
    assert.ok(manly.body.includes('>Ages</dt><dd>All ages</dd>'));
    assert.ok(manly.body.includes('>Children</dt><dd>Children welcome until 2pm</dd>'));
    assert.ok(!manly.body.includes('>Children</dt><dd>Until 2pm</dd>'));
    assert.ok(!/adults only after 2pm/i.test(manly.body));
    const manlySeat = await get(port, '/h/manly-sands');
    assert.strictEqual(manlySeat.status, 200);
    const kiosk = venueRow(manlySeat.body, 'Kiosk');
    assert.ok(kiosk, 'kiosk venue or explore card');
    assert.ok(manlySeat.body.includes('On site (not included)'));
    assert.ok(!manlySeat.body.includes('Pay the venue directly. Menus, prices and opening hours are set by the venue.'));
    assert.ok(!kiosk.includes('From'));
    assert.ok(!/included in your pass/i.test(kiosk));

    const palm = await get(port, '/h/palm-court');
    leadAndMeta(palm.body, 'palm-court', 'Palm Court Resort', 'Parramatta');
    assert.ok(palm.body.includes("Lifeguards don&#39;t replace adult supervision: an adult on the booking must actively supervise each child at all times."));
    assert.ok(!palm.body.includes('during day-pass hours'));
    assert.ok(palm.body.includes('>Heated</dt><dd>No</dd>'));
    assert.ok(!palm.body.includes('kids-float.jpg'));
    assert.ok(palm.body.includes('sea-terrace-pool.jpg'));
    assert.ok(palm.body.includes('clifftop-ocean.jpg'));
    assert.ok(palm.body.includes('coastal-deck-pool.jpg'));
    assert.ok(palm.body.includes('On-site parking is included'));
    assert.ok(!palm.body.includes('Parking is not offered'));
    assert.ok(palm.body.includes('Food and drink are not sold through Hotel Day Club. You buy and pay for them at the venue.'));
    assert.ok(!palm.body.includes('optional food and drink credit'));
    assert.ok(!palm.body.includes('The optional food and drink credit stays an extra.'));
    const palmInc = palm.body.slice(palm.body.indexOf('<ul class="inc">'), palm.body.indexOf('</ul>', palm.body.indexOf('<ul class="inc">')));
    assert.ok(!/food|drink|café|cafe|\bbar\b/i.test(palmInc));
    const palmSeat = await get(port, '/h/palm-court');
    assert.strictEqual(palmSeat.status, 200);
    assert.ok(palmSeat.body.includes('On site (not included)'));
    assert.ok(!palmSeat.body.includes('Pay the venue directly. Menus, prices and opening hours are set by the venue.'));
    const cafe = venueRow(palmSeat.body, 'Café') || venueRow(palmSeat.body, 'Pool café');
    assert.ok(cafe, 'café venue or explore card');
    assert.ok(!/included in your pass/i.test(cafe));
    assert.ok(!cafe.includes('From'));
    assert.ok(!palm.body.includes('Prepaid food and drink credit'));
    assert.ok(!palm.body.includes('Welcome drink'));
    assert.ok(!palm.body.includes('part of the visit'));
    assert.ok(!palm.body.includes('Poolside food and drink'));
    assert.ok(palm.body.includes('7 Demo Avenue'));

    const harbour = await get(port, '/h/harbourside-lido');
    leadAndMeta(harbour.body, 'harbourside-lido', 'Harbourside Lido', 'CBD & Harbour');
    assert.ok(harbour.body.includes('>Pool</dt><dd>Indoor</dd>'));
    assert.ok(harbour.body.includes('>Heated</dt><dd>Yes</dd>'));
    assert.ok(harbour.body.includes('heated indoor pool'));

    const sky = await get(port, '/h/skyline-rooftop');
    leadAndMeta(sky.body, 'skyline-rooftop', 'Skyline Rooftop Hotel', 'North Sydney');
    const skyDb = new (require('better-sqlite3'))(dbPath, { readonly: true });
    const skyFacts = listingFacts(skyDb, 'skyline-rooftop');
    skyDb.close();
    const skyHours = sky.body.slice(sky.body.indexOf('id="hours"'), sky.body.indexOf('id="getting-there"'));
    const skyMeta = sky.body.slice(sky.body.indexOf('class="muted l-meta"'), sky.body.indexOf('day-lead'));
    assert.ok(!skyMeta.includes('New ·'));
    assert.ok(!skyMeta.includes('Mon–Thu'));
    const skySeat = await get(port, '/h/skyline-rooftop');
    assert.strictEqual(skySeat.status, 200);
    assert.ok(!sky.body.includes('quietest'));
    assert.ok(!skySeat.body.includes('<b>Gym</b>'));
    const skyBar = venueRow(skySeat.body, 'Rooftop bar') || venueRow(skySeat.body, 'Bar');
    assert.ok(skyBar, 'bar venue or explore card');
    assert.ok(!skyBar.includes('From noon'));
    assert.ok(!/included in your pass/i.test(skyBar));
    assert.ok(!sky.body.includes('Wed ·'));
    assert.ok(sky.body.includes('Parking'));
    assert.ok(sky.body.includes('$40'));
    assert.ok(!sky.body.includes('16 a day'));
    assert.ok(!/\b\d+ a day\b/.test(sky.body));

    const join = await get(port, '/hotel/join');
    assert.strictEqual(join.status, 302);

    const login = await post(port, '/hotel/login', { user: 'demo-saltwater', pass: 'list-hotel' });
    assert.strictEqual(login.status, 302);
    const cookie = (login.headers['set-cookie'] || []).map(c => c.split(';')[0]).join('; ');
    const settings = await get(port, '/hotel/settings');
    // cookie not sent
    assert.ok(settings.status === 302 || settings.status === 200);
    const authed = await new Promise((resolve, reject) => {
      http.get({ hostname: '127.0.0.1', port, path: '/hotel/settings', headers: { Cookie: cookie } }, res => {
        const chunks = [];
        res.on('data', c => chunks.push(c));
        res.on('end', () => resolve({ status: res.statusCode, body: Buffer.concat(chunks).toString() }));
      }).on('error', reject);
    });
    assert.strictEqual(authed.status, 200);
    assert.ok(authed.body.includes('Getting there'));
    assert.ok(authed.body.includes('name="address"'));
    assert.ok(authed.body.includes("What's included"));
    assert.ok(authed.body.includes('Included access'));
    assert.ok(authed.body.includes('name="area_name"'));
    assert.ok(authed.body.includes('Infinity pool'));
    assert.ok(authed.body.includes('Pool bar'));
    assert.ok(authed.body.includes('Food and drink is not included'));
    assert.ok(authed.body.includes('Access included'));
    assert.ok(authed.body.includes('Available to buy'));
    assert.ok(authed.body.includes('name="state"'));
    assert.ok(authed.body.includes('name="timezone"'));
    assert.ok(authed.body.includes('Most popular label'));
    assert.ok(authed.body.includes('name="cap_parking"'));
    assert.ok(authed.body.includes('Food and drink are not sold through Hotel Day Club. You buy and pay for them at the venue.'));
    assert.ok(!authed.body.includes('name="inc_food"'));
    assert.ok(!authed.body.includes('name="inc_welcome"'));
    assert.ok(!authed.body.includes('name="inc_poolside"'));
    assert.ok(!authed.body.includes('Welcome drink'));
    assert.ok(!authed.body.includes('Poolside food and drink'));
    assert.ok(!authed.body.includes('Prepaid food and drink credit'));
    assert.ok(!authed.body.includes('offer it as an optional extra'));

    const Database = require('better-sqlite3');
    const live = new Database(dbPath);
    const hotel = live.prepare("SELECT id FROM hotels WHERE slug='saltwater-terrace'").get();
    const lounger = live.prepare("SELECT id, daily_cap FROM pass_types WHERE hotel_id=? AND code='lounger'").get(hotel.id);
    const loungerUsed = live.prepare("SELECT COALESCE(SUM(qty),0) n FROM bookings WHERE pass_type_id=? AND date=? AND status!='cancelled'");
    let when = '';
    for (let i = 1; i < 40 && !when; i++) {
      const d = new Date(); d.setDate(d.getDate() + i);
      const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      if (live.prepare('SELECT 1 FROM blocked_dates WHERE hotel_id=? AND date=?').get(hotel.id, iso)) continue;
      if (lounger.daily_cap - loungerUsed.get(lounger.id, iso).n < 3) continue;
      when = iso;
    }
    assert.ok(when, 'need a date with loungers left');
    const noteHotel = live.prepare('SELECT * FROM hotels WHERE slug=?').get('saltwater-terrace');
    const expectedCancel = cancelNote(live, noteHotel, when).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    live.close();
    const datedCancel = await get(port, `/h/saltwater-terrace?date=${encodeURIComponent(when)}`);
    assert.strictEqual(datedCancel.status, 200);
    assert.ok(datedCancel.body.includes(expectedCancel), expectedCancel);
    const noteAt = datedCancel.body.indexOf('id="cancel-note"');
    const barAt = datedCancel.body.indexOf('id="bar-cancel"');
    const checkout = await get(port, `/checkout?hotel=saltwater-terrace&date=${encodeURIComponent(when)}&pass=lounger&qty=1`);
    assert.strictEqual(checkout.status, 200);
    assert.ok(checkout.body.includes('Add extras'));
    assert.ok(checkout.body.includes('(optional)'));
    assert.ok(checkout.body.includes('id="co-addons"'));
    assert.ok(!checkout.body.includes('Make it a day'));
    assert.ok(!/<details class="extras"/.test(checkout.body));
    assert.ok(!checkout.body.includes('Spots left'));
    assert.ok(checkout.body.includes('>Pass</dt>'));
    assert.ok(checkout.body.includes('>Guests</dt>'));
    assert.ok(checkout.body.includes('Before you book'));
    assert.ok(checkout.body.includes('Your details'));
    assert.strictEqual(checkout.body.split("What's included").length - 1, 1);
    const formPart = checkout.body.split('id="co-form"')[1].split('co-dock')[0];
    assert.ok(!formPart.includes("What's included"));
    assert.ok(!formPart.includes('Included access'));
    assert.ok(formPart.includes('Pool rules'));
    assert.ok(formPart.includes('<h3>Risk warning</h3>'));
    assert.ok(!/booking agent/i.test(checkout.body));
    assert.ok(!/commission/i.test(checkout.body));
    assert.ok(checkout.body.includes('name="book_token"'));
    assert.ok(checkout.body.includes('Confirming'));
    assert.ok(checkout.body.includes("What's included"));
    const token = (checkout.body.match(/name="book_token" value="([a-f0-9]+)"/) || [])[1];
    assert.ok(token);
    const kept = await post(port, '/book', {
      hotel: 'saltwater-terrace', date: when, pass: 'lounger', qty: '1', book_token: token,
      name: 'Alex Citizen', email: 'not-an-email', phone: '0412', rules: '1',
    });
    assert.strictEqual(kept.status, 400);
    assert.ok(kept.body.includes('value="Alex Citizen"'));
    assert.ok(kept.body.includes('Enter a valid email.'));
    assert.ok(kept.body.includes('Enter a mobile number.'));
    assert.ok(kept.body.includes('Tick the box above to continue.'));
    const again = (kept.body.match(/name="book_token" value="([a-f0-9]+)"/) || [])[1];
    assert.strictEqual(again, token);
    const onceBody = {
      hotel: 'saltwater-terrace', date: when, pass: 'lounger', qty: '1', book_token: again,
      name: 'Alex Citizen', email: 'once@example.com', phone: '0412345678', rules: '1', terms: '1', risk: '1', group: '1', share: '1', accept: '1',
    };
    const once = await post(port, '/book', onceBody);
    const twice = await post(port, '/book', onceBody);
    assert.strictEqual(once.status, 303, once.body.slice(0, 300));
    assert.strictEqual(twice.status, 303, twice.body.slice(0, 300));
    assert.strictEqual(twice.headers.location, once.headers.location);
    assert.ok(!checkout.body.includes('× Towels'));
    assert.ok(!checkout.body.includes('1 × Towels'));
    assert.ok(checkout.body.includes('Pool access'));
    assert.ok(checkout.body.includes('Complimentary Wi-Fi'));
    assert.ok(!checkout.body.includes('× Pool access'));
    assert.ok(!checkout.body.includes('× Complimentary Wi-Fi'));
    assert.ok(checkout.body.includes('Food and drink are not sold through Hotel Day Club. You buy and pay for them at the venue.'));
    assert.ok(!checkout.body.includes('Poolside food and drink'));
    assert.ok(!checkout.body.includes('Prepaid food and drink credit'));
    assert.ok(!checkout.body.includes('Welcome drink'));
    assert.ok(!checkout.body.includes('value="food"'));
    assert.ok(checkout.body.includes('Parking'));
    assert.ok(!checkout.body.includes('30 a day'));
    assert.ok(!/\b\d+ a day\b/.test(checkout.body));
    const fields = new URLSearchParams({
      hotel: 'saltwater-terrace', date: when, pass: 'lounger', qty: '2', price: '1',
      name: 'Alex Citizen', guest_2: 'Sam Citizen', email: 'alex-extra@example.com', phone: '0412345678', rules: '1', terms: '1', risk: '1', group: '1', share: '1', accept: '1',
    });
    fields.append('addon', 'gym');
    fields.append('addon', 'parking');
    const priced = await post(port, '/book', fields);
    assert.strictEqual(priced.status, 303, priced.body.slice(0, 400));
    const pricedDb = new Database(dbPath);
    const saved = pricedDb.prepare('SELECT id, total, code FROM bookings WHERE email=?').get('alex-extra@example.com');
    assert.strictEqual(saved.total, 158);
    const lines = pricedDb.prepare('SELECT name, qty, unit_price, total FROM booking_addons WHERE booking_id=? ORDER BY name').all(saved.id);
    assert.deepStrictEqual(lines, [
      { name: 'Fitness centre access', qty: 2, unit_price: 25, total: 50 },
      { name: 'Parking', qty: 1, unit_price: 18, total: 18 },
    ]);
    const hotelRow = pricedDb.prepare("SELECT * FROM hotels WHERE slug='saltwater-terrace'").get();
    const { eventWindow, formatUtc } = require('../calendar');
    const win = eventWindow(pricedDb, hotelRow, when);
    pricedDb.close();
    assert.ok(win && win.start < win.end);
    const confirm = await get(port, priced.headers.location);
    assert.ok(!confirm.body.includes('× Pool access'));
    assert.ok(!confirm.body.includes('× Complimentary Wi-Fi'));
    assert.ok(!confirm.body.includes('× Showers'));
    assert.ok(!confirm.body.includes('× Lockers'));
    assert.ok(!confirm.body.includes('× Toiletries'));
    assert.ok(!confirm.body.includes('× Luggage'));
    assert.strictEqual(confirm.body.split('Food and drink are not sold through Hotel Day Club. You buy and pay for them at the venue.').length - 1, 1);
    assert.ok(!confirm.body.includes('Pay the venue directly. Menus, prices and opening hours are set by the venue.'));
    assert.ok(!confirm.body.includes('On site to buy (not included)'));
    assert.ok(!confirm.body.includes('Poolside food and drink'));
    assert.ok(confirm.body.includes('Cancellation'));
    assert.ok(confirm.body.includes('Fitness centre access \u00d7 2'));
    assert.ok(confirm.body.includes('/calendar.ics'));
    assert.ok(confirm.body.includes('Parking'));
    assert.ok(confirm.body.includes(saved.code));
    const ics = await get(port, priced.headers.location + '/calendar.ics');
    assert.ok(String(ics.headers['content-type']).includes('text/calendar'));
    assert.ok(ics.body.includes('DTSTART:' + formatUtc(win.start)));
    assert.ok(ics.body.includes('DTEND:' + formatUtc(win.end)));
    assert.ok(!ics.body.includes('VALUE=DATE'));
    assert.ok(ics.body.includes('Booking ' + saved.code));
    assert.ok(ics.body.includes('18 Demo Terrace'));
    const unknown = await post(port, '/book', {
      hotel: 'saltwater-terrace', date: when, pass: 'lounger', qty: '1', addon: 'not-a-real-extra',
      name: 'Alex Citizen', email: 'alex-bad@example.com', phone: '0412345678', rules: '1', terms: '1', risk: '1', group: '1', share: '1', accept: '1',
    });
    assert.strictEqual(unknown.status, 409, unknown.body.slice(0, 300));
    assert.ok(/not available/i.test(unknown.body));
    const live2 = new Database(dbPath);
    live2.prepare("UPDATE addons SET daily_cap=0 WHERE hotel_id=? AND code='parking'").run(hotel.id);
    live2.close();
    const book = await post(port, '/book', {
      hotel: 'saltwater-terrace', date: when, pass: 'lounger', qty: '1', addon: 'parking',
      name: 'Alex Citizen', email: 'alex@example.com', phone: '0412345678', rules: '1', terms: '1', risk: '1', group: '1', share: '1', accept: '1',
    });
    assert.strictEqual(book.status, 409, book.body.slice(0, 300));
    assert.ok(/sold out/i.test(book.body), book.body.slice(0, 300));

    const latePort = port + 3;
    const lateChild = await start(latePort, { HDC_NOW: '2026-11-17T01:00:00.000Z' });
    try {
      const fixedToday = '2026-11-17';
      const lateAvail = JSON.parse((await get(latePort, `/api/availability?hotel=saltwater-terrace&date=${fixedToday}`)).body);
      assert.strictEqual(lateAvail.cancel, LATE_NOTE);
      const lateListing = await get(latePort, `/h/saltwater-terrace?pass=lounger&date=${fixedToday}&qty=1`);
      assert.ok(lateListing.body.includes('id="d2-late"'));
      assert.ok(lateListing.body.includes('class="d2-note warn" id="d2-late"'));
      assert.ok(lateListing.body.includes('can&#39;t be cancelled for free'));
      const farDay = '2026-12-10';
      const farAvail = JSON.parse((await get(latePort, `/api/availability?hotel=saltwater-terrace&date=${farDay}`)).body);
      assert.ok(!/can't be cancelled for free/.test(farAvail.cancel), farAvail.cancel);
      const farListing = await get(latePort, `/h/saltwater-terrace?pass=lounger&date=${farDay}&qty=1`);
      const lateHidden = farListing.body.match(/id="d2-late"[^>]*hidden/);
      assert.ok(lateHidden || !farListing.body.includes('can&#39;t be cancelled for free'), 'no late notice on far date');
    } finally {
      lateChild.kill('SIGTERM');
    }
  } finally {
    child.kill('SIGTERM');
  }
  console.log('listing checks passed');
})().catch(err => { console.error(err); process.exit(1); });
