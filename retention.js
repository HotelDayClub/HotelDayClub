const { HotelClock } = require('./calendar');

const BOOKING_MONTHS = 12;
const LEAD_MONTHS = 12;
const STAY_MONTHS = 24;
const IP_DAYS = 90;
const TIME_ZONE = 'Australia/Sydney';

function pad(n) {
  return String(n).padStart(2, '0');
}

function ymdParts(iso) {
  const m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return null;
  return { y: Number(m[1]), m: Number(m[2]), d: Number(m[3]) };
}

function addCalendarMonths(iso, months) {
  const p = ymdParts(iso);
  if (!p) return null;
  let monthIndex = p.y * 12 + (p.m - 1) + months;
  const y = Math.floor(monthIndex / 12);
  const m = (monthIndex % 12) + 1;
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const d = Math.min(p.d, last);
  return `${y}-${pad(m)}-${pad(d)}`;
}

function parseWhen(value) {
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  const text = String(value || '').trim();
  if (!text) return null;
  if (/[zZ]$/.test(text) || /[+-]\d{2}:?\d{2}$/.test(text)) {
    const dated = new Date(text);
    return Number.isNaN(dated.getTime()) ? null : dated;
  }
  const match = text.match(/^(\d{4}-\d{2}-\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?/);
  if (match) {
    const dated = new Date(`${match[1]}T${match[2]}:${match[3]}:${match[4] || '00'}Z`);
    return Number.isNaN(dated.getTime()) ? null : dated;
  }
  const day = ymdParts(text);
  if (!day) return null;
  return new Date(Date.UTC(day.y, day.m - 1, day.d, 0, 0, 0));
}

function sydneyDate(now) {
  return HotelClock.today({ timezone: TIME_ZONE }, now);
}

function formatSydney(now) {
  const clock = now instanceof Date ? now : new Date();
  return new Intl.DateTimeFormat('en-AU', {
    timeZone: TIME_ZONE,
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }).format(clock);
}

function ensureSchema(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS retention_runs (
    id INTEGER PRIMARY KEY,
    ran_at TEXT NOT NULL,
    dry_run INTEGER NOT NULL DEFAULT 0,
    bookings INTEGER NOT NULL DEFAULT 0,
    leads INTEGER NOT NULL DEFAULT 0,
    ips INTEGER NOT NULL DEFAULT 0
  )`);
  const bookingCols = db.prepare('PRAGMA table_info(bookings)').all().map(c => c.name);
  if (!bookingCols.includes('deidentified_at')) {
    db.exec('ALTER TABLE bookings ADD COLUMN deidentified_at TEXT');
  }
  const addFlag = (table) => {
    const cols = db.prepare(`PRAGMA table_info(${table})`).all().map(c => c.name);
    if (!cols.includes('stay_in_touch')) {
      db.exec(`ALTER TABLE ${table} ADD COLUMN stay_in_touch INTEGER NOT NULL DEFAULT 0`);
    }
  };
  addFlag('waitlist');
  addFlag('contact_messages');
}

function lastRun(db) {
  ensureSchema(db);
  const row = db.prepare('SELECT * FROM retention_runs WHERE dry_run=0 ORDER BY id DESC LIMIT 1').get();
  if (!row) return null;
  return {
    ...row,
    label: formatSydney(parseWhen(row.ran_at) || new Date(row.ran_at)),
  };
}

function alreadyRanToday(db, now) {
  const last = lastRun(db);
  if (!last) return false;
  const at = parseWhen(last.ran_at);
  if (!at) return false;
  return sydneyDate(at) === sydneyDate(now);
}

function olderThanMonths(dateIso, months, todayIso) {
  const due = addCalendarMonths(dateIso, months);
  return !!(due && due < todayIso);
}

function olderThanDays(stamp, days, now) {
  const at = parseWhen(stamp);
  if (!at) return false;
  return (now.getTime() - at.getTime()) > days * 24 * 60 * 60 * 1000;
}

function tick(db, opts = {}) {
  ensureSchema(db);
  const now = opts.now instanceof Date ? opts.now : new Date();
  const dryRun = !!opts.dryRun;
  const force = !!opts.force;
  if (!dryRun && !force && alreadyRanToday(db, now)) {
    return { skipped: true, bookings: 0, leads: 0, ips: 0 };
  }

  const hotels = db.prepare('SELECT id, timezone, state, address FROM hotels').all();
  const zoneById = new Map(hotels.map(h => [h.id, h]));
  const incident = db.prepare("SELECT 1 FROM guest_notes WHERE booking_id=? AND kind='incident'");
  const bookings = db.prepare(`SELECT id, hotel_id, date, guest_name, email, phone, deidentified_at
    FROM bookings`).all();

  const toClear = [];
  for (const row of bookings) {
    if (row.deidentified_at) continue;
    const hotel = zoneById.get(row.hotel_id) || { timezone: TIME_ZONE };
    const today = HotelClock.today(hotel, now);
    if (!olderThanMonths(row.date, BOOKING_MONTHS, today)) continue;
    if (incident.get(row.id)) continue;
    toClear.push(row.id);
  }

  const todaySydney = sydneyDate(now);
  const leadCutoff = (months, iso) => olderThanMonths(iso, months, todaySydney);
  const waitlists = db.prepare("SELECT id, updated_at, created_at, stay_in_touch FROM waitlist WHERE role='hotel'").all();
  const messages = db.prepare("SELECT id, created_at, stay_in_touch FROM contact_messages WHERE topic='partnership'").all();
  const leadIds = { waitlist: [], contact: [] };
  for (const row of waitlists) {
    const months = Number(row.stay_in_touch) ? STAY_MONTHS : LEAD_MONTHS;
    const stamp = row.updated_at || row.created_at;
    if (leadCutoff(months, stamp)) leadIds.waitlist.push(row.id);
  }
  for (const row of messages) {
    const months = Number(row.stay_in_touch) ? STAY_MONTHS : LEAD_MONTHS;
    if (leadCutoff(months, row.created_at)) leadIds.contact.push(row.id);
  }

  const ipBookings = db.prepare(`SELECT id, consent_at, consent_ip FROM bookings
    WHERE consent_ip IS NOT NULL AND TRIM(consent_ip) != ''`).all()
    .filter(row => olderThanDays(row.consent_at, IP_DAYS, now));
  const ipConsents = db.prepare(`SELECT id, consented_at, ip FROM consent_log
    WHERE ip IS NOT NULL AND TRIM(ip) != ''`).all()
    .filter(row => olderThanDays(row.consented_at, IP_DAYS, now));

  const counts = {
    skipped: false,
    bookings: toClear.length,
    leads: leadIds.waitlist.length + leadIds.contact.length,
    ips: ipBookings.length + ipConsents.length,
  };

  if (dryRun) return { ...counts, dryRun: true };

  const ranAt = now.toISOString();
  const apply = db.transaction(() => {
    const blankBooking = db.prepare(`UPDATE bookings
      SET guest_name='Guest', email='', phone='', deidentified_at=?
      WHERE id=?`);
    const blankGuests = db.prepare("UPDATE booking_guests SET full_name='Guest' WHERE booking_id=?");
    const blankConsent = db.prepare('UPDATE consent_log SET guest_names=NULL WHERE booking_id=?');
    const blankNotes = db.prepare("UPDATE guest_notes SET note='' WHERE booking_id=? AND kind!='incident'");
    for (const id of toClear) {
      blankBooking.run(ranAt, id);
      blankGuests.run(id);
      blankConsent.run(id);
      blankNotes.run(id);
    }
    const delWait = db.prepare('DELETE FROM waitlist WHERE id=?');
    const delMsg = db.prepare('DELETE FROM contact_messages WHERE id=?');
    for (const id of leadIds.waitlist) delWait.run(id);
    for (const id of leadIds.contact) delMsg.run(id);
    const clearIpB = db.prepare("UPDATE bookings SET consent_ip='' WHERE id=?");
    const clearIpC = db.prepare("UPDATE consent_log SET ip='' WHERE id=?");
    for (const row of ipBookings) clearIpB.run(row.id);
    for (const row of ipConsents) clearIpC.run(row.id);
    db.prepare(`INSERT INTO retention_runs(ran_at, dry_run, bookings, leads, ips)
      VALUES (?,?,?,?,?)`).run(ranAt, 0, counts.bookings, counts.leads, counts.ips);
  });
  apply();
  return counts;
}

function startScheduler(db) {
  const run = () => {
    try {
      tick(db, { now: new Date() });
    } catch (err) {
      console.error('retention: tick failed ' + (err && err.message || err));
    }
  };
  run();
  // The Render cron hook also calls tick. This in-process timer covers a day
  // with no cron hit; alreadyRanToday keeps the two from doubling up.
  const timer = setInterval(run, 6 * 60 * 60 * 1000);
  if (timer.unref) timer.unref();
  return timer;
}

function adminLine(db) {
  const last = lastRun(db);
  if (!last) return 'Retention has not run yet.';
  return `Retention last ran ${last.label}: ${last.bookings} bookings de-identified, ${last.leads} leads deleted, ${last.ips} IP records cleared.`;
}

module.exports = {
  BOOKING_MONTHS,
  LEAD_MONTHS,
  STAY_MONTHS,
  IP_DAYS,
  ensureSchema,
  tick,
  lastRun,
  adminLine,
  startScheduler,
  addCalendarMonths,
  olderThanMonths,
};
