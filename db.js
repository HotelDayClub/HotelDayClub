const fs = require('fs');
const path = require('path');
const Database = require('better-sqlite3');
const paths = require('./paths');
const { ShortCode } = require('./shortCode');
const dbPath = paths.dbPath();
fs.mkdirSync(path.dirname(dbPath), { recursive: true });
if (paths.dataDir()) fs.mkdirSync(paths.uploadsDir(), { recursive: true });
const db = new Database(dbPath);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');
db.exec(`
CREATE TABLE IF NOT EXISTS hotels(id INTEGER PRIMARY KEY, slug TEXT UNIQUE, name TEXT, area TEXT, tagline TEXT, blurb TEXT,
  photos TEXT, amenities TEXT, hours TEXT, rating REAL, login TEXT UNIQUE, password TEXT,
  open_days TEXT, opens TEXT, closes TEXT, status TEXT DEFAULT 'active', contact_name TEXT, contact_email TEXT,
  heated INTEGER, setting TEXT, age_policy TEXT, kids_hours TEXT, towels INTEGER, food_rule TEXT,
  id_required INTEGER, lifeguard INTEGER, cutoff_hours INTEGER DEFAULT 2,
  season_start TEXT, season_end TEXT, season_opens TEXT, season_closes TEXT, room_only_from TEXT, room_only_to TEXT);
CREATE TABLE IF NOT EXISTS pass_types(id INTEGER PRIMARY KEY, hotel_id INTEGER REFERENCES hotels(id), code TEXT, name TEXT,
  description TEXT, price INTEGER, daily_cap INTEGER, sort INTEGER, holds INTEGER DEFAULT 1, photo TEXT, kind TEXT);
CREATE TABLE IF NOT EXISTS hotel_hours(hotel_id INTEGER REFERENCES hotels(id), weekday INTEGER, open INTEGER, opens TEXT, closes TEXT,
  PRIMARY KEY(hotel_id, weekday));
CREATE TABLE IF NOT EXISTS blocked_dates(hotel_id INTEGER REFERENCES hotels(id), date TEXT, reason TEXT, PRIMARY KEY(hotel_id,date));
CREATE TABLE IF NOT EXISTS bookings(id INTEGER PRIMARY KEY, code TEXT UNIQUE, hotel_id INTEGER REFERENCES hotels(id),
  pass_type_id INTEGER REFERENCES pass_types(id), date TEXT, qty INTEGER, unit_price INTEGER, total INTEGER,
  guest_name TEXT, email TEXT, phone TEXT, status TEXT DEFAULT 'confirmed', checked_in_at TEXT, created_at TEXT DEFAULT (datetime('now')),
  rules_ack_at TEXT, rules_text TEXT, party INTEGER, expected_arrival TEXT);
CREATE TABLE IF NOT EXISTS addons(id INTEGER PRIMARY KEY, hotel_id INTEGER REFERENCES hotels(id), code TEXT, name TEXT,
  blurb TEXT, price INTEGER, daily_cap INTEGER, per TEXT, enabled INTEGER DEFAULT 0, sort INTEGER, UNIQUE(hotel_id, code));
CREATE TABLE IF NOT EXISTS booking_addons(booking_id INTEGER REFERENCES bookings(id), addon_id INTEGER REFERENCES addons(id),
  name TEXT, qty INTEGER, unit_price INTEGER, total INTEGER, PRIMARY KEY(booking_id, addon_id));
CREATE TABLE IF NOT EXISTS guest_notes(id INTEGER PRIMARY KEY, booking_id INTEGER REFERENCES bookings(id),
  hotel_id INTEGER, kind TEXT, note TEXT, created_at TEXT DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS day_caps(hotel_id INTEGER, date TEXT, cap INTEGER, PRIMARY KEY(hotel_id, date));
CREATE TABLE IF NOT EXISTS listing_views(
  hotel_id INTEGER NOT NULL REFERENCES hotels(id),
  day TEXT NOT NULL,
  views INTEGER NOT NULL DEFAULT 0,
  seeded INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY(hotel_id, day, seeded)
);
CREATE INDEX IF NOT EXISTS idx_bookings_hotel_date ON bookings(hotel_id, date);
CREATE TABLE IF NOT EXISTS hotel_amenities(
  id INTEGER PRIMARY KEY,
  hotel_id INTEGER NOT NULL REFERENCES hotels(id),
  category TEXT NOT NULL CHECK(category IN ('gym','pool','spa','sauna','steam','restaurant','cafe','bar')),
  label TEXT NOT NULL CHECK(length(label) BETWEEN 1 AND 60),
  included INTEGER NOT NULL DEFAULT 0 CHECK(NOT(category IN ('restaurant','cafe','bar') AND included=1)),
  hidden INTEGER NOT NULL DEFAULT 0,
  hidden_by TEXT CHECK(hidden_by IN ('hotel','admin') OR hidden_by IS NULL),
  sort INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS hotel_amenities_log(
  id INTEGER PRIMARY KEY,
  amenity_id INTEGER,
  hotel_id INTEGER,
  actor TEXT,
  action TEXT,
  old_value TEXT,
  new_value TEXT,
  at TEXT
);
CREATE TABLE IF NOT EXISTS inclusions(
  hotel_id INTEGER NOT NULL REFERENCES hotels(id),
  code TEXT NOT NULL,
  mode TEXT NOT NULL DEFAULT 'off',
  price INTEGER NOT NULL DEFAULT 0,
  daily_cap INTEGER NOT NULL DEFAULT 0,
  note TEXT NOT NULL DEFAULT '',
  PRIMARY KEY(hotel_id, code)
);
CREATE TABLE IF NOT EXISTS access_areas(
  id INTEGER PRIMARY KEY,
  hotel_id INTEGER NOT NULL REFERENCES hotels(id),
  name TEXT NOT NULL,
  blurb TEXT NOT NULL DEFAULT '',
  photo TEXT NOT NULL DEFAULT '',
  hours TEXT NOT NULL DEFAULT '',
  serves_food INTEGER NOT NULL DEFAULT 0,
  sort INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS pass_access(
  pass_type_id INTEGER NOT NULL REFERENCES pass_types(id) ON DELETE CASCADE,
  area_id INTEGER NOT NULL REFERENCES access_areas(id) ON DELETE CASCADE,
  PRIMARY KEY(pass_type_id, area_id)
);
CREATE TABLE IF NOT EXISTS waitlist(
  id INTEGER PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  first_name TEXT NOT NULL DEFAULT '',
  place TEXT NOT NULL DEFAULT '',
  role TEXT NOT NULL,
  hotel_name TEXT NOT NULL DEFAULT '',
  destination TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS contact_messages(
  id INTEGER PRIMARY KEY,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  booking_code TEXT NOT NULL DEFAULT '',
  topic TEXT NOT NULL,
  message TEXT NOT NULL,
  handled INTEGER NOT NULL DEFAULT 0,
  handled_at TEXT
);
CREATE TABLE IF NOT EXISTS consent_log(
  id INTEGER PRIMARY KEY,
  booking_id INTEGER NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  policy_version TEXT NOT NULL,
  consented_at TEXT NOT NULL,
  ip TEXT NOT NULL,
  terms_version TEXT,
  refunds_version TEXT,
  rules_version TEXT,
  risk_version TEXT,
  privacy_version TEXT,
  marketing INTEGER
);
CREATE INDEX IF NOT EXISTS idx_consent_log_booking ON consent_log(booking_id);
CREATE TABLE IF NOT EXISTS booking_guests(
  id INTEGER PRIMARY KEY,
  booking_id INTEGER NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  full_name TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_booking_guests_booking ON booking_guests(booking_id);
CREATE TABLE IF NOT EXISTS closure_alerts(
  id INTEGER PRIMARY KEY,
  hotel_id INTEGER,
  date TEXT NOT NULL,
  reason TEXT NOT NULL DEFAULT '',
  guest_count INTEGER NOT NULL DEFAULT 0,
  summary TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS hotel_explore_areas(
  id INTEGER PRIMARY KEY,
  hotel_id INTEGER NOT NULL REFERENCES hotels(id) ON DELETE CASCADE,
  sort_order INTEGER NOT NULL DEFAULT 0,
  name TEXT NOT NULL,
  line TEXT NOT NULL DEFAULT '',
  details TEXT NOT NULL DEFAULT '',
  hours TEXT NOT NULL DEFAULT '',
  photo TEXT NOT NULL DEFAULT '',
  kind TEXT NOT NULL DEFAULT 'other'
);
CREATE INDEX IF NOT EXISTS idx_hotel_explore_hotel ON hotel_explore_areas(hotel_id);
CREATE TABLE IF NOT EXISTS hotel_mail_log(
  id INTEGER PRIMARY KEY,
  hotel_id INTEGER NOT NULL REFERENCES hotels(id),
  kind TEXT NOT NULL,
  ref TEXT NOT NULL,
  sent_at TEXT NOT NULL DEFAULT (datetime('now')),
  recipient TEXT NOT NULL DEFAULT '',
  idempotency_key TEXT,
  UNIQUE(hotel_id, kind, ref)
);
CREATE INDEX IF NOT EXISTS idx_hotel_mail_log_hotel ON hotel_mail_log(hotel_id, kind, ref);
`);
// Adds a column only when it is missing, so this is safe to run on every boot.
function ensureCols(table, cols) {
  const have = new Set(db.prepare(`PRAGMA table_info(${table})`).all().map(c => c.name));
  for (const [name, ddl] of cols) if (!have.has(name)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${ddl}`);
}
ensureCols('hotels', [
  ['open_days', 'TEXT'], ['opens', 'TEXT'], ['closes', 'TEXT'], ['status', "TEXT DEFAULT 'active'"],
  ['contact_name', 'TEXT'], ['contact_email', 'TEXT'], ['heated', 'INTEGER'], ['setting', 'TEXT'],
  ['age_policy', 'TEXT'], ['kids_hours', 'TEXT'], ['towels', 'INTEGER'], ['food_rule', 'TEXT'],
  ['id_required', 'INTEGER'], ['lifeguard', 'INTEGER'], ['lifeguard_hours', 'TEXT'], ['cutoff_hours', 'INTEGER DEFAULT 2'],
  ['season_start', 'TEXT'], ['season_end', 'TEXT'], ['season_opens', 'TEXT'], ['season_closes', 'TEXT'],
  ['room_only_from', 'TEXT'], ['room_only_to', 'TEXT'], ['marketing_opt_in', 'INTEGER DEFAULT 0'],
  ['dress_code', 'TEXT'],
  ['address', 'TEXT'], ['lat', 'REAL'], ['lng', 'REAL'],
  ['state', 'TEXT'], ['timezone', 'TEXT'],
  ['transit_note', 'TEXT'], ['parking_entrance', 'TEXT'], ['day_entrance', 'TEXT'],
  ['is_demo', 'INTEGER NOT NULL DEFAULT 0'],
  ['about_intro', 'TEXT'],
]);
ensureCols('pass_types', [['holds', 'INTEGER DEFAULT 1'], ['photo', 'TEXT'], ['kind', 'TEXT'], ['featured', 'INTEGER DEFAULT 0']]);
ensureCols('bookings', [['rules_ack_at', 'TEXT'], ['rules_text', 'TEXT'], ['party', 'INTEGER'], ['marketing_opt_in', 'INTEGER DEFAULT 0'], ['terms_ack_at', 'TEXT'], ['risk_ack_at', 'TEXT'], ['risk_text', 'TEXT'], ['cancel_note', 'TEXT'], ['seeded', 'INTEGER NOT NULL DEFAULT 0'], ['refunded', 'INTEGER NOT NULL DEFAULT 0'], ['guest_email_tries', 'INTEGER NOT NULL DEFAULT 0'], ['guest_email_state', 'TEXT'], ['arrived_count', 'INTEGER'], ['expected_arrival', 'TEXT'], ['terms_version', 'TEXT'], ['refunds_version', 'TEXT'], ['privacy_version', 'TEXT'], ['risk_version', 'TEXT'], ['consent_at', 'TEXT'], ['consent_ip', 'TEXT'], ['short_code', 'TEXT'], ['deidentified_at', 'TEXT']]);
db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_bookings_short_code ON bookings(short_code)');
ShortCode.backfill(db);
ensureCols('consent_log', [
  ['terms_version', 'TEXT'],
  ['refunds_version', 'TEXT'],
  ['rules_version', 'TEXT'],
  ['risk_version', 'TEXT'],
  ['privacy_version', 'TEXT'],
  ['marketing', 'INTEGER'],
  ['guest_names', 'TEXT'],
]);
ensureCols('contact_messages', [['alert_tries', 'INTEGER NOT NULL DEFAULT 0'], ['alert_state', 'TEXT'], ['marketing_opt_in', 'INTEGER DEFAULT 0'], ['stay_in_touch', 'INTEGER NOT NULL DEFAULT 0']]);
ensureCols('waitlist', [['marketing_opt_in', 'INTEGER DEFAULT 0'], ['stay_in_touch', 'INTEGER NOT NULL DEFAULT 0']]);
ensureCols('guest_notes', [['seeded', 'INTEGER NOT NULL DEFAULT 0']]);

// Removes one stock photo of an identifiable child from stored galleries.
// Safe to run on every boot: a row is rewritten only when that filename is present.
function dropKidsFloatPhoto(database) {
  const drop = 'kids-float.jpg';
  const read = database.prepare('SELECT id, photos FROM hotels');
  const write = database.prepare('UPDATE hotels SET photos=? WHERE id=?');
  const clearPass = database.prepare("UPDATE pass_types SET photo='' WHERE photo=?");
  database.transaction(() => {
    for (const row of read.all()) {
      if (row.photos == null || row.photos === '') continue;
      let photos;
      try { photos = JSON.parse(row.photos); } catch { continue; }
      if (!Array.isArray(photos) || !photos.includes(drop)) continue;
      write.run(JSON.stringify(photos.filter(p => p !== drop)), row.id);
    }
    clearPass.run(drop);
  })();
}
dropKidsFloatPhoto(db);
db.dropKidsFloatPhoto = dropKidsFloatPhoto;

// Fills blank pool facts on the fictional demo hotels, and corrects stored
// example copy. Real hotels are left alone. Safe to run on every boot.
function alignStoredCopy(database) {
  const hotelCols = new Set(database.prepare('PRAGMA table_info(hotels)').all().map(c => c.name));
  const tables = new Set(database.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map(r => r.name));
  const demoVenue = {
    'saltwater-terrace': [1, 'outdoor', 0],
    'skyline-rooftop': [1, 'outdoor', 0],
    'harbourside-lido': [1, 'indoor', 0],
    'palm-court': [0, 'outdoor', 1],
    'manly-sands': [0, 'outdoor', 0],
    'bayview-spa': [1, 'both', 0],
  };
  database.transaction(() => {
    if (hotelCols.has('slug') && hotelCols.has('heated') && hotelCols.has('setting') && hotelCols.has('lifeguard') && hotelCols.has('is_demo')) {
      const fill = database.prepare(`UPDATE hotels SET
        heated=COALESCE(heated, ?),
        setting=CASE WHEN setting IS NULL OR setting='' THEN ? ELSE setting END,
        lifeguard=COALESCE(lifeguard, ?)
        WHERE slug=? AND COALESCE(is_demo,0)=1`);
      for (const [slug, spec] of Object.entries(demoVenue)) fill.run(spec[0], spec[1], spec[2], slug);
    }
    if (hotelCols.has('slug') && hotelCols.has('blurb')) {
      database.prepare("UPDATE hotels SET blurb=REPLACE(blurb, '18+ on weekdays.', 'Adults only (18+).') WHERE slug='bayview-spa' AND blurb LIKE '%18+ on weekdays.%'").run();
    }
    if (hotelCols.has('slug') && hotelCols.has('amenities')) {
      const row = database.prepare("SELECT id, amenities FROM hotels WHERE slug='bayview-spa'").get();
      if (row && row.amenities && String(row.amenities).includes('18+ weekdays')) {
        let amenities;
        try { amenities = JSON.parse(row.amenities); } catch { amenities = null; }
        if (Array.isArray(amenities)) {
          const next = amenities.map(item => item === '18+ weekdays' ? 'Adults only (18+)' : item);
          database.prepare('UPDATE hotels SET amenities=? WHERE id=?').run(JSON.stringify(next), row.id);
        }
      }
    }
    if (tables.has('addons')) {
      database.prepare("UPDATE addons SET name='Spa treatment credit', blurb='A credit toward a spa treatment booked at the hotel.' WHERE code='discount' AND (name LIKE '%discount%' OR blurb LIKE '%discount%')").run();
      database.prepare("UPDATE addons SET enabled=0 WHERE code IN ('food','welcome','poolside')").run();
    }
    if (tables.has('booking_addons')) {
      database.prepare("UPDATE booking_addons SET name='Spa treatment credit' WHERE name LIKE '%Spa treatment discount%'").run();
    }
  })();
}
alignStoredCopy(db);
db.alignStoredCopy = alignStoredCopy;
module.exports = db;
