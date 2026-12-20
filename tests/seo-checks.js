const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const zlib = require('zlib');
const { spawn } = require('child_process');
const Database = require('better-sqlite3');
const seo = require('../seo');
const { DESTINATIONS } = require('../destinations');
const { GuestCheckIn, FOOD_RULE } = require('../offering');
const { esc } = require('../util');

for (const page of Object.values(seo.PAGES)) {
  const title = seo.fullTitle(page.title);
  assert.ok(title.length <= 60, title + ' ' + title.length);
  assert.ok(page.description.length <= 155, page.description + ' ' + page.description.length);
}
for (const d of DESTINATIONS) {
  const title = seo.fullTitle(d.title);
  assert.ok(title.length <= 60, title + ' ' + title.length);
  assert.ok(d.description.length <= 155, d.description);
  assert.ok(d.slug && d.id !== d.slug || d.slug === d.id);
}
for (const g of seo.GUIDES) {
  assert.ok(seo.fullTitle(g.title).length <= 60, g.title);
  assert.ok(g.description.length <= 155, g.description);
}
assert.strictEqual(seo.listingTitle('The Saltwater Terrace (Demo)'), 'The Saltwater Terrace day pass · Hotel Day Club');
assert.ok(!seo.listingTitle('The Saltwater Terrace (Demo)').includes('(Demo)'));
assert.ok(!seo.listingTitle('A real hotel').includes('(Demo)'));

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hdc-seo-'));
const dbPath = path.join(dir, 'daypass.db');

function get(port, urlPath, headers = {}) {
  return new Promise((resolve, reject) => {
    http.get({ hostname: '127.0.0.1', port, path: urlPath, headers }, res => {
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
    }).on('error', reject);
  });
}
function text(res) {
  const enc = res.headers['content-encoding'];
  if (enc === 'gzip') return zlib.gunzipSync(res.body).toString();
  if (enc === 'br') return zlib.brotliDecompressSync(res.body).toString();
  return res.body.toString();
}
function start(port, extra = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['server.js'], {
      cwd: path.join(__dirname, '..'),
      env: { ...process.env, ...extra, PORT: String(port), DB_PATH: dbPath, DATA_DIR: '', ADMIN_PASSWORD: 'seo-admin', DEMO_HOTEL_PASSWORD: 'seo-hotel' },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let log = '';
    const timer = setTimeout(() => reject(new Error('server did not start\n' + log)), 15000);
    child.stdout.on('data', c => { log += c; if (log.includes('Hotel Day Club demo')) { clearTimeout(timer); resolve(child); } });
    child.stderr.on('data', c => { log += c; });
    child.on('exit', code => reject(new Error('server exited ' + code + '\n' + log)));
  });
}
function ld(html) {
  const blocks = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map(m => JSON.parse(m[1]));
  const flat = [];
  for (const block of blocks) {
    if (block['@graph']) flat.push(...block['@graph']);
    else flat.push(block);
  }
  return flat;
}
function titleOf(html) {
  const m = html.match(/<title>([^<]*)<\/title>/);
  assert.ok(m, 'missing title');
  return m[1].replace(/&amp;/g, '&').replace(/&#39;/g, "'");
}
function oneH1(html, where) {
  const n = (html.match(/<h1\b/g) || []).length;
  assert.strictEqual(n, 1, where + ' h1 ' + n);
}
function alts(html, where) {
  for (const tag of html.match(/<img\b[^>]*>/g) || []) {
    const alt = tag.match(/\balt="([^"]*)"/);
    assert.ok(alt && alt[1].trim(), where + ' ' + tag);
  }
}

(async () => {
  const port = 3321;
  const child = await start(port, { GOOGLE_SITE_VERIFICATION: 'googleverify123', BING_SITE_VERIFICATION: 'BING123456' });
  try {
    const home = text(await get(port, '/'));
    assert.ok(home.includes('content="index, follow"'));
    assert.ok(!home.includes('noindex'));
    assert.ok(titleOf(home).length <= 60, titleOf(home));
    assert.strictEqual(titleOf(home), 'Hotel day passes in Australia · Hotel Day Club');
    assert.ok(home.includes('rel="canonical" href="https://www.hoteldayclub.com.au/"'));
    const homeDesc = 'Book a hotel pool, spa or gym for the day in Australia, no room needed. We&#39;re launching soon, so join the waitlist.';
    assert.ok(!home.includes('<p class="kicker">Hotel day passes in Australia</p>'), 'hero kicker removed, headline sits on the photo');
    assert.ok(home.includes('<p class="hero-sub">Book a day at a hotel pool, spa or gym anywhere in Australia, without an overnight stay. No room needed.</p>'));
    assert.ok(home.includes('<h1 class="hero-line">Take the day <em>off.</em><br>Stay till&nbsp;close.</h1>'));
    assert.ok(!home.includes('minutes from home, no room needed.'));
    assert.ok(!home.includes('class="lead">A hotel pool'));
    assert.ok(home.includes('>Plan your day</span>'));
    assert.ok(home.includes('A hotel day, your way'));
    assert.ok(home.includes('One example day. The hotel sets the hours.'));
    const planAt = home.indexOf('A hotel day, your way');
    const exploreAt = home.indexOf('id="explore"');
    const stepsAt = home.indexOf('class="steps steps-d1"');
    const destAt = home.indexOf('id="destinations"');
    assert.ok(exploreAt >= 0 && exploreAt < planAt && planAt < destAt && destAt < stepsAt, 'home order: listings, plan, destinations, how it works');
    assert.ok(!home.includes('by the hour'));
    assert.ok(!/swim till six/i.test(home));
    assert.ok(home.includes('<h2>Three steps to the pool</h2>'));
    assert.ok(home.includes('<h2>Where to spend the day</h2>'));
    assert.ok(home.includes('Questions about hotel day passes'));
    assert.ok(home.includes(`name="description" content="${homeDesc}"`));
    assert.ok(home.includes(`property="og:description" content="${homeDesc}"`));
    assert.ok(home.includes(`name="twitter:description" content="${homeDesc}"`));
    assert.ok(home.includes('Demo site'));
    const footer = home.slice(home.indexOf('<footer'));
    for (const d of DESTINATIONS) assert.ok(footer.includes(`href="/destinations/${d.slug}"`), d.slug);
    assert.ok(footer.includes('href="/guides"'));
    for (const g of seo.GUIDES) assert.ok(footer.includes(`href="/guides/${g.slug}"`), g.slug);
    assert.ok(home.includes('og:locale" content="en_AU"'));
    assert.ok(home.includes('name="theme-color" content="#0B6E6F"'));
    assert.ok(home.includes('href="/site.webmanifest"'));
    assert.ok(home.includes('apple-touch-icon'));
    assert.ok(home.includes('content="googleverify123"'));
    assert.ok(home.includes('name="msvalidate.01" content="BING123456"'));
    assert.ok(home.includes('https://www.hoteldayclub.com.au/assets/og-image-1200x630.png'));
    const homeHeader = home.slice(home.indexOf('<header class="hdr"'), home.indexOf('<main>'));
    const homeFooter = home.slice(home.indexOf('<footer'));
    assert.ok(homeHeader.includes('src="/assets/hdc-lockup-light.svg"') || homeHeader.includes('hdc-lockup-dark.svg'));
    if (home.includes('class="guest-d2"') || home.includes('guest-d2')) {
      assert.ok(homeHeader.includes('hdc-lockup-dark.svg'), 'guest D2 home includes dark lockup for hero header');
      assert.ok(homeHeader.includes('hdc-lockup-light.svg'), 'guest D2 home includes light lockup for solid header');
      assert.strictEqual((homeHeader.match(/<img[^>]+alt="Hotel Day Club"/g) || []).length, 2, 'guest D2 home header dual logos');
    } else {
      assert.ok(!homeHeader.includes('hdc-lockup-dark.svg'), 'home header uses light lockup only');
      assert.ok(home.includes('src="/assets/hdc-lockup-light.svg"'));
    }
    assert.ok(homeFooter.includes('src="/assets/hdc-lockup-dark.svg"'));
    assert.ok(home.includes('alt="Hotel Day Club"'));
    assert.ok(!home.includes('logo-mark'));
    assert.ok(home.includes('href="/assets/hdc-icon.svg"'));
    assert.ok(!home.includes('href="/admin"'));
    assert.ok(!home.includes('href="/hotel"'));
    assert.ok(home.includes('href="/guides"'));
    assert.ok(home.includes('href="/destinations/gold-coast"'));
    assert.ok(!home.includes('fonts.googleapis.com'));
    assert.ok(!home.includes('googletagmanager.com'));
    oneH1(home, 'home');
    alts(home, 'home');
    const homeLd = ld(home);
    assert.ok(homeLd.some(n => n['@type'] === 'Organization' && n.email === 'hello@hoteldayclub.com.au'));
    assert.ok(homeLd.some(n => n['@type'] === 'WebSite'));
    const site = homeLd.find(n => n['@type'] === 'WebSite');
    assert.deepStrictEqual(site.alternateName, ['Hotel Day Club Australia', 'hoteldayclub.com.au']);
    assert.ok(!homeLd.some(n => n['@type'] === 'SearchAction' || n.potentialAction));
    assert.ok(!JSON.stringify(homeLd).includes('aggregateRating'));
    assert.ok(!home.includes('rel="preconnect" href="https://www.googletagmanager.com"'));

    const robots = text(await get(port, '/robots.txt'));
    assert.ok(/^User-agent: \*$/m.test(robots));
    assert.ok(/^Allow: \/$/m.test(robots));
    assert.ok(robots.includes('Disallow: /admin'));
    assert.ok(robots.includes('Disallow: /hotel'));
    assert.ok(robots.includes('Disallow: /checkout'));
    assert.ok(robots.includes('Disallow: /api'));
    assert.ok(robots.includes('Disallow: /booking/'));
    assert.ok(robots.includes('Disallow: /healthz'));
    assert.ok(robots.includes('Sitemap: https://www.hoteldayclub.com.au/sitemap.xml'));
    assert.ok(!/^Disallow: \/\s*$/m.test(robots));
    assert.ok(robots.includes('Allow: /favicon.ico'));
    assert.ok(!/Disallow:\s*\/favicon\.ico/.test(robots));

    const ico = await get(port, '/favicon.ico');
    assert.strictEqual(ico.status, 200);
    assert.ok(String(ico.headers['content-type']).startsWith('image/x-icon'), ico.headers['content-type']);
    assert.ok(String(ico.headers['cache-control']).includes('max-age=86400'));
    assert.ok(!ico.body.includes(Buffer.from('<html')));
    assert.strictEqual(ico.body.readUInt16LE(0), 0);
    assert.strictEqual(ico.body.readUInt16LE(2), 1);
    const count = ico.body.readUInt16LE(4);
    const sizes = [];
    for (let i = 0; i < count; i++) {
      const w = ico.body.readUInt8(6 + i * 16);
      sizes.push(w === 0 ? 256 : w);
    }
    assert.deepStrictEqual(sizes, [16, 32, 48]);
    assert.ok(home.includes('href="/favicon.ico"'));

    function pngSize(body) {
      assert.strictEqual(body.readUInt32BE(12), 0x49484452);
      return { width: body.readUInt32BE(16), height: body.readUInt32BE(20) };
    }
    const touch = await get(port, '/assets/apple-touch-icon.png');
    assert.strictEqual(touch.status, 200);
    assert.ok(String(touch.headers['content-type']).startsWith('image/png'), touch.headers['content-type']);
    assert.deepStrictEqual(pngSize(touch.body), { width: 180, height: 180 });
    const og = await get(port, '/assets/og-image-1200x630.png');
    assert.strictEqual(og.status, 200);
    assert.ok(String(og.headers['content-type']).startsWith('image/png'), og.headers['content-type']);
    assert.deepStrictEqual(pngSize(og.body), { width: 1200, height: 630 });
    const manifest = JSON.parse(text(await get(port, '/site.webmanifest')));
    for (const icon of manifest.icons) {
      const file = await get(port, icon.src);
      assert.strictEqual(file.status, 200, icon.src);
      assert.ok(String(file.headers['content-type']).startsWith('image/png'));
    }
    async function assertLocalAssets(html, label) {
      const urls = new Set();
      const re = /(?:src|href)="(\/(?:assets|favicon)[^"#?]*)"/g;
      let match;
      while ((match = re.exec(html))) urls.add(match[1]);
      for (const url of urls) {
        const res = await get(port, url);
        assert.strictEqual(res.status, 200, label + ' ' + url);
      }
    }
    await assertLocalAssets(home, 'home');
    const hotelsPage = text(await get(port, '/for-hotels'));
    const fhHdr = hotelsPage.slice(hotelsPage.indexOf('<header'), hotelsPage.indexOf('<main>'));
    assert.ok(fhHdr.includes('src="/assets/hdc-lockup-light.svg"'));
    assert.ok(!fhHdr.includes('src="/assets/hdc-lockup-dark.svg"'), 'for-hotels header light lockup only');
    await assertLocalAssets(hotelsPage, 'for-hotels');
    const listingPage = text(await get(port, '/h/saltwater-terrace'));
    const listHdr = listingPage.slice(listingPage.indexOf('<header'), listingPage.indexOf('<main>'));
    assert.strictEqual((listHdr.match(/<img[^>]+alt="Hotel Day Club"/g) || []).length, 1, 'listing header one logo');
    assert.ok(listHdr.includes('hdc-lockup-light.svg'), 'listing light lockup');
    assert.ok(!listHdr.includes('hdc-lockup-dark.svg'), 'listing no dark lockup');
    await assertLocalAssets(listingPage, 'listing');

    const map = text(await get(port, '/sitemap.xml'));
    assert.ok(map.includes('https://www.hoteldayclub.com.au/faq'));
    assert.ok(map.includes('https://www.hoteldayclub.com.au/contact'));
    assert.ok(!map.includes('/destinations/sydney'));
    for (const empty of ['sydney', 'bondi', 'manly', 'north-sydney', 'eastern-suburbs', 'parramatta', 'melbourne', 'brisbane', 'gold-coast', 'byron-bay', 'cairns', 'perth']) {
      assert.ok(!map.includes('/destinations/' + empty), empty);
    }
    assert.ok(map.includes('https://www.hoteldayclub.com.au/guides/what-is-a-hotel-day-pass'));
    assert.ok(map.includes('<lastmod>'));
    assert.ok(!map.includes('/h/saltwater-terrace'));
    assert.ok(!map.includes('/privacy'));
    assert.ok(!map.includes('/terms'));
    assert.ok(!map.includes('/refunds'));
    assert.ok(!map.includes('/risk'));
    assert.ok(!map.includes('/checkout'));
    assert.ok(!map.includes('/admin'));
    assert.ok(!map.includes('healthz'));
    assert.ok(!map.includes('/hotel'));
    const privacy = text(await get(port, '/privacy'));
    assert.ok(privacy.includes('content="noindex, follow"'));
    assert.ok(privacy.includes('href="/privacy"'));
    assert.ok(home.includes('href="/privacy"') && home.includes('href="/terms"') && home.includes('href="/refunds"') && home.includes('href="/risk"'));

    const demo = text(await get(port, '/h/saltwater-terrace?date=2099-01-01'));
    assert.ok(demo.includes('content="noindex, follow"'));
    assert.ok(demo.includes('rel="canonical" href="https://www.hoteldayclub.com.au/h/saltwater-terrace"'));
    assert.ok(!demo.includes('2099-01-01'));
    assert.ok(demo.includes('Fictional demo listing'));
    assert.ok(demo.includes('Stock photo, not this hotel'));
    const demoLd = JSON.stringify(ld(demo));
    assert.ok(!demoLd.includes('LodgingBusiness'));
    assert.ok(!demoLd.includes('"Product"'));
    assert.ok(!demoLd.includes('aggregateRating'));
    oneH1(demo, 'listing');
    alts(demo, 'listing');
    assert.ok(titleOf(demo).length <= 60);

    const sydney = text(await get(port, '/destinations/sydney'));
    assert.ok(sydney.includes('content="noindex, follow"'));
    assert.ok(sydney.includes('Sydney hotel pool day passes'));
    assert.ok(sydney.includes('fictional'));
    assert.ok(sydney.includes('href="/h/harbourside-lido"'));
    assert.ok(sydney.includes('rel="canonical" href="https://www.hoteldayclub.com.au/destinations/sydney"'));
    oneH1(sydney, 'sydney');
    assert.strictEqual((await get(port, '/destinations/nope')).status, 404);

    const melbourne = text(await get(port, '/destinations/melbourne'));
    assert.ok(melbourne.includes('content="noindex, follow"'));
    assert.ok(melbourne.includes('No day passes in Melbourne yet'));
    assert.ok(melbourne.includes('href="/?destination=melbourne#waitlist"'));
    assert.ok(!melbourne.includes('Saltwater Terrace'));
    assert.ok(!melbourne.includes('These are fictional example listings, not hotels that have signed up.'));
    const sydneyCards = sydney;
    assert.ok(sydneyCards.includes('Fictional example listing'));
    assert.ok(sydneyCards.includes('Not a hotel that has signed up.'));
    assert.ok(!sydneyCards.includes('These are fictional example listings, not hotels that have signed up.'));
    const flip = new Database(dbPath);
    flip.prepare("UPDATE hotels SET area='Melbourne', is_demo=0 WHERE slug='manly-sands'").run();
    flip.close();
    const listed = text(await get(port, '/destinations/melbourne'));
    assert.ok(listed.includes('content="index, follow"'));
    assert.ok(listed.includes('Manly Sands'));
    assert.ok(text(await get(port, '/sitemap.xml')).includes('/destinations/melbourne'));
    const back = new Database(dbPath);
    back.prepare("UPDATE hotels SET area='Northern Beaches', is_demo=1 WHERE slug='manly-sands'").run();
    back.close();
    assert.ok(text(await get(port, '/destinations/melbourne')).includes('content="noindex, follow"'));

    const mapAfter = text(await get(port, '/sitemap.xml'));
    const listedUrls = [...mapAfter.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m => m[1]);
    for (const loc of listedUrls) {
      const path = loc.replace('https://www.hoteldayclub.com.au', '') || '/';
      if (path.startsWith('/destinations/')) {
        const page = text(await get(port, path));
        assert.ok(!page.includes('content="noindex'), 'sitemap lists noindex page ' + path);
      }
    }
    const guides = text(await get(port, '/guides'));
    assert.ok(guides.includes('content="index, follow"'));
    assert.ok(guides.includes('/guides/how-to-choose-a-hotel-pool-day-pass'));
    oneH1(guides, 'guides');
    const article = text(await get(port, '/guides/what-is-a-hotel-day-pass'));
    const articleLd = ld(article);
    const art = articleLd.find(n => n['@type'] === 'Article');
    assert.ok(art);
    assert.strictEqual(art.datePublished, '2026-10-24');
    assert.strictEqual(art.author['@type'], 'Organization');
    assert.ok(!JSON.stringify(articleLd).includes('"Person"'));
    assert.ok(article.includes('content="index, follow"'));
    oneH1(article, 'article');
    assert.ok(article.includes('Each listing shows what is included and the full price before you book.'));
    assert.ok(!article.includes('The page should say which'));
    const choosePage = text(await get(port, '/guides/how-to-choose-a-hotel-pool-day-pass'));
    assert.ok(choosePage.includes("the listing shows both before you book."));
    assert.ok(!choosePage.includes('those belong on the listing and in the risk warning'));
    assert.strictEqual((await get(port, '/guides/not-a-guide')).status, 404);

    const missing = await get(port, '/this-page-is-not-real');
    assert.strictEqual(missing.status, 404);
    const missingHtml = text(missing);
    assert.ok(missingHtml.includes('Page not found'));
    assert.ok(missingHtml.includes('href="/"'));
    assert.ok(missingHtml.includes('href="/faq"'));
    const missingLinks = missingHtml.slice(missingHtml.indexOf('class="error-links"'), missingHtml.indexOf('</main>'));
    assert.ok(missingLinks.includes('href="/guides"'));
    assert.ok(missingLinks.includes('href="/contact"'));
    assert.ok(missingLinks.includes('href="/how-it-works"'));
    assert.ok(!missingLinks.includes('/destinations/sydney'));
    assert.ok(!missingLinks.includes('/destinations/gold-coast'));
    assert.ok(!missingHtml.includes('Cannot GET'));
    const hiddenProbe = await get(port, '/__hdc_error');
    assert.strictEqual(hiddenProbe.status, 404);
    assert.ok(!text(hiddenProbe).includes('probe-secret-stack'));
    assert.ok(missingHtml.includes('noindex'));
    assert.ok(!missingHtml.includes('rel="canonical"'));
    oneH1(missingHtml, '404');

    const api = await get(port, '/api/not-a-route');
    assert.strictEqual(api.status, 404);
    assert.strictEqual(JSON.parse(text(api)).error, 'not found');

    const css = await get(port, '/app.css');
    assert.ok(String(css.headers['cache-control']).includes('max-age=86400'));
    const svg = await get(port, '/assets/hdc-lockup-dark.svg');
    assert.ok(String(svg.headers['cache-control']).includes('max-age=2592000'));

    const gz = await get(port, '/', { 'Accept-Encoding': 'gzip' });
    assert.strictEqual(gz.headers['content-encoding'], 'gzip');
    assert.ok(text(gz).includes('Hotel day passes in Australia'));
    const br = await get(port, '/faq', { 'Accept-Encoding': 'br' });
    assert.strictEqual(br.headers['content-encoding'], 'br');
    assert.ok(text(br).includes('content="index, follow"'));
    const plain = await get(port, '/faq');
    assert.ok(!plain.headers['content-encoding']);
    const faq = text(plain);
    assert.ok(!faq.includes('at least 3 years'));
    assert.ok(!faq.includes('gift card'));
    assert.ok(!faq.includes('A free date change may be available once, subject to availability.'));
    assert.ok(faq.includes('<h1 class="l-title">Hotel day pass questions</h1>'));
    assert.ok(faq.includes('The key risk points are shown on the page, with the full risk warning, the hotel\'s rules and the group rules in a section you can open.'));
    assert.ok(faq.includes('<a href="/terms">Customer Terms</a>'));
    assert.ok(faq.includes('<a href="/refunds">Cancellation and Refund Policy</a>'));
    assert.ok(faq.includes('Hot-day alerts by email are a separate box, left unticked, and are not required.'));
    assert.ok(!faq.includes('\u2014'));
    const faqPage = ld(faq).find(n => n['@type'] === 'FAQPage');
    assert.ok(faqPage);
    const visibleQa = [...faq.matchAll(/<summary><span>([^<]*)<\/span>[\s\S]*?<\/summary><p>([\s\S]*?)<\/p>/g)];
    assert.strictEqual(faqPage.mainEntity.length, visibleQa.length);
    const decode = s => s.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/\s+/g, ' ').trim();
    faqPage.mainEntity.forEach((item, i) => {
      assert.strictEqual(item['@type'], 'Question');
      assert.strictEqual(item.acceptedAnswer['@type'], 'Answer');
      assert.strictEqual(item.name, decode(visibleQa[i][1]));
      assert.strictEqual(item.acceptedAnswer.text.replace(/\s+/g, ' ').trim(), decode(visibleQa[i][2]));
    });

    const apex = await get(port, '/faq?x=1', { Host: 'hoteldayclub.com.au', 'X-Forwarded-Proto': 'http' });
    assert.strictEqual(apex.status, 301);
    assert.strictEqual(apex.headers.location, 'https://www.hoteldayclub.com.au/faq?x=1');
    const wwwHttp = await get(port, '/for-hotels', { Host: 'www.hoteldayclub.com.au', 'X-Forwarded-Proto': 'http' });
    assert.strictEqual(wwwHttp.status, 301);
    assert.strictEqual(wwwHttp.headers.location, 'https://www.hoteldayclub.com.au/for-hotels');
    const wwwHttps = await get(port, '/for-hotels', { Host: 'www.hoteldayclub.com.au', 'X-Forwarded-Proto': 'https' });
    assert.strictEqual(wwwHttps.status, 200);
    const local = await get(port, '/faq');
    assert.strictEqual(local.status, 200);
    const onrender = await get(port, '/faq?x=1', { Host: 'hotel-day-club.onrender.com', 'X-Forwarded-Proto': 'https' });
    assert.strictEqual(onrender.status, 301);
    assert.strictEqual(onrender.headers.location, 'https://www.hoteldayclub.com.au/faq?x=1');
    const healthRender = await get(port, '/healthz', { Host: 'hotel-day-club.onrender.com', 'X-Forwarded-Proto': 'https' });
    assert.strictEqual(healthRender.status, 200);
    assert.ok(text(healthRender).includes('"ok":true'));
    const healthApex = await get(port, '/healthz', { Host: 'hoteldayclub.com.au', 'X-Forwarded-Proto': 'http' });
    assert.strictEqual(healthApex.status, 200);
    const healthWww = await get(port, '/healthz', { Host: 'www.hoteldayclub.com.au', 'X-Forwarded-Proto': 'https' });
    assert.strictEqual(healthWww.status, 200);

    const hiwHtml = await get(port, '/how-it-works');
    const hiw = text(hiwHtml);
    assert.ok(hiw.includes('href="/for-hotels"'));
    assert.ok(!hiw.includes('FAQPage'));
    assert.ok(hiw.includes('BreadcrumbList'));
    const guests = hiw.slice(hiw.indexOf('id="guests"'), hiw.indexOf('Browse by topic'));
    const checkInArt = hiw.slice(hiw.indexOf('id="how-do-i-check-in"'), hiw.indexOf('id="what-should-i-bring"'));
    const a12 = esc(GuestCheckIn.line());
    const food = esc(FOOD_RULE);
    const times = (hay, needle) => hay.split(needle).length - 1;
    assert.strictEqual(times(guests, a12), 1, 'A12 once in the guest steps');
    assert.strictEqual(times(checkInArt, GuestCheckIn.line()), 1, 'A12 once in the check-in article');
    assert.ok(guests.includes(`${a12} The hours are on your confirmation.`));
    assert.ok(checkInArt.includes(GuestCheckIn.line()));
    assert.ok(!hiw.includes('The hours are on that page.'));
    assert.ok(!hiw.includes('At the check-in point on your listing.'));
    assert.ok(!hiw.includes('At the front desk, when the hotel opens for day passes'));
    assert.ok(guests.includes('Tick one box to accept the terms.'));
    assert.ok(guests.includes('The full risk warning, hotel rules and group rules are in a dropdown above it.'));
    assert.ok(guests.includes('Hot-day alerts and offers by email are optional, in a separate box left unticked.'));
    assert.ok(!guests.includes('. is optional'));
    assert.ok(!/sharing consent/i.test(hiw));
    assert.ok(!guests.includes('tick the risk warning, hotel rules, group and children'));
    assert.strictEqual(times(guests, food), 1);
    assert.ok(hiw.includes(food));
    assert.strictEqual(times(guests, "doesn&#39;t charge a card"), 1);
    assert.ok(hiw.includes('does-this-demo-charge-a-card'));
    assert.strictEqual(titleOf(hiw), 'Help centre: how hotel day passes work · Hotel Day Club');
    const choose = text(await get(port, '/guides/how-to-choose-a-hotel-pool-day-pass'));
    assert.ok(choose.includes('children\u2019s hours, and the listing shows both before you book.'));
    assert.ok(choose.includes('Food and drink are not sold through Hotel Day Club. You buy and pay for them at the venue.'));
    assert.ok(!choose.includes('optional food and drink credit'));
    assert.ok(!choose.includes('prepaid food and drink credit'));
    assert.ok(hiw.includes('href="/guides"'));
    assert.ok(hiw.includes('Food and drink are not sold through Hotel Day Club. You buy and pay for them at the venue.'));
    assert.ok(!hiw.includes('prepaid food and drink credit'));
    assert.ok(!hiw.includes('optional food and drink credit'));

    const live = new Database(dbPath);
    live.prepare("UPDATE hotels SET is_demo=0 WHERE slug='saltwater-terrace'").run();
    live.close();
    const real = text(await get(port, '/h/saltwater-terrace'));
    assert.ok(real.includes('content="index, follow"'));
    assert.ok(!real.includes('noindex'));
    assert.ok(!real.includes('Fictional demo listing'));
    assert.ok(real.includes('Open in Google Maps'));
    const realLd = ld(real);
    assert.ok(realLd.some(n => n['@type'] === 'Product' || n['@type'] === 'LodgingBusiness'));
    const offer = JSON.stringify(realLd);
    assert.ok(offer.includes('"priceCurrency":"AUD"'));
    assert.ok(!offer.includes('aggregateRating'));
    assert.ok(!offer.includes('reviewCount'));
    const map2 = text(await get(port, '/sitemap.xml'));
    assert.ok(map2.includes('/h/saltwater-terrace'));
    assert.ok(!map2.includes('/h/skyline-rooftop'));
  } finally {
    child.kill('SIGTERM');
  }

  const offPort = 3322;
  const off = await start(offPort, { SITE_INDEXABLE: 'false' });
  try {
    const home = text(await get(offPort, '/'));
    assert.ok(home.includes('content="noindex, nofollow"'));
    const robots = text(await get(offPort, '/robots.txt'));
    assert.ok(/^Disallow: \/$/m.test(robots));
    assert.ok(robots.includes('Allow: /favicon.ico'));
    assert.ok(!robots.includes('Sitemap:'));
    const map = text(await get(offPort, '/sitemap.xml'));
    assert.ok(!map.includes('<loc>'));
  } finally {
    off.kill('SIGTERM');
  }

  const gaPort = 3323;
  const ga = await start(gaPort, { NODE_ENV: 'production' });
  try {
    const home = text(await get(gaPort, '/'));
    assert.ok(home.includes('<link rel="preconnect" href="https://www.googletagmanager.com">'));
    assert.ok(home.includes('https://www.googletagmanager.com/gtag/js?id=G-9F5ZH1T4YN'));
    assert.ok(home.indexOf('gtag/js') < home.indexOf('</head>'));
    assert.ok(!home.includes('fonts.googleapis.com'));
    const hotel = text(await get(gaPort, '/hotel/login'));
    assert.ok(!hotel.includes('googletagmanager.com'));
    assert.ok(hotel.includes('noindex'));
  } finally {
    ga.kill('SIGTERM');
  }
  const legalPort = 3324;
  const legalOn = await start(legalPort, { LEGAL_PAGES_INDEXABLE: 'true' });
  try {
    const terms = text(await get(legalPort, '/terms'));
    assert.ok(terms.includes('content="index, follow"'));
    assert.ok(!terms.includes('noindex'));
    const map = text(await get(legalPort, '/sitemap.xml'));
    for (const pathName of ['/privacy', '/terms', '/refunds', '/risk']) {
      assert.ok(map.includes('https://www.hoteldayclub.com.au' + pathName), pathName);
    }
  } finally {
    legalOn.kill('SIGTERM');
  }
  const errPort = 3325;
  const errChild = await start(errPort, { HDC_ERROR_PROBE: '1' });
  try {
    const crashed = await get(errPort, '/__hdc_error');
    assert.strictEqual(crashed.status, 500);
    const crashedHtml = text(crashed);
    assert.ok(crashedHtml.includes('Something went wrong'));
    assert.ok(crashedHtml.includes('This page did not load. Try again in a minute.'));
    assert.ok(crashedHtml.includes('href="/"'));
    assert.ok(crashedHtml.includes('href="/contact"'));
    assert.ok(crashedHtml.includes('Try again'));
    assert.ok(crashedHtml.includes('noindex'));
    assert.ok(!crashedHtml.includes('probe-secret-stack'));
    assert.ok(!crashedHtml.includes('at ServerError'));
    assert.ok(!/\n\s+at\s/.test(crashedHtml));
    assert.ok(!crashedHtml.includes('<footer'));
  } finally {
    errChild.kill('SIGTERM');
  }
  console.log('seo checks passed');
})().catch(err => {
  console.error(err);
  process.exit(1);
});
