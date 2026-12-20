const crypto = require('crypto');

// A58: unsubscribe links and the suppression record promised in the privacy policy.
function ensureSuppression(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS email_suppression(
    email TEXT PRIMARY KEY,
    source TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`);
}

function normEmail(email) {
  return String(email || '').trim().toLowerCase().slice(0, 254);
}

function tokenFor(email, secret) {
  return crypto.createHmac('sha256', String(secret)).update('unsubscribe:' + normEmail(email)).digest('hex').slice(0, 40);
}

function tokenOk(email, token, secret) {
  const want = Buffer.from(tokenFor(email, secret));
  const got = Buffer.from(String(token || ''));
  return want.length === got.length && crypto.timingSafeEqual(want, got);
}

function unsubscribePath(email, secret) {
  const e = normEmail(email);
  return '/unsubscribe?e=' + encodeURIComponent(e) + '&t=' + tokenFor(e, secret);
}

function unsubscribeUrl(email, secret, origin = 'https://www.hoteldayclub.com.au') {
  return origin.replace(/\/$/, '') + unsubscribePath(email, secret);
}

function isSuppressed(db, email) {
  return Boolean(db.prepare('SELECT 1 FROM email_suppression WHERE email=?').get(normEmail(email)));
}

function suppress(db, email, source) {
  const e = normEmail(email);
  if (!e) return;
  db.transaction(() => {
    db.prepare("INSERT INTO email_suppression(email, source) VALUES (?, ?) ON CONFLICT(email) DO NOTHING").run(e, String(source || ''));
    db.prepare('UPDATE waitlist SET marketing_opt_in=0 WHERE lower(email)=?').run(e);
    db.prepare('DELETE FROM waitlist WHERE lower(email)=?').run(e);
  })();
}

// A fresh, explicit sign-up from a suppressed address is a new request, so the suppression is cleared.
function clearOnSignup(db, email) {
  const e = normEmail(email);
  const had = isSuppressed(db, e);
  if (had) {
    db.prepare('DELETE FROM email_suppression WHERE email=?').run(e);
    console.log('waitlist: fresh sign-up cleared an unsubscribe suppression record');
  }
  return had;
}

function suppressedCount(db) {
  return db.prepare('SELECT COUNT(*) n FROM email_suppression').get().n;
}

function withoutSuppressed(db, rows) {
  const set = new Set(db.prepare('SELECT email FROM email_suppression').all().map(r => r.email));
  return rows.filter(r => !set.has(normEmail(r.email)));
}

module.exports = {
  ensureSuppression, normEmail, tokenFor, tokenOk, unsubscribePath, unsubscribeUrl,
  isSuppressed, suppress, clearOnSignup, suppressedCount, withoutSuppressed,
};
