// Unwrapped for Ghost — zero-dependency Node server (Node 18+).
// GET /                      → the app
// GET /api/wrapped?site=…    → year-in-review JSON for a public Ghost site
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { lookup } from 'node:dns/promises';
import net from 'node:net';

const PORT = +process.env.PORT || 3000;
// January and February still look back at the year that just ended
const wrapYear = (d = new Date()) => String(d.getFullYear() - (d.getMonth() < 2 ? 1 : 0));
const UA = 'UnwrappedForGhost/1.0';
const INDEX = new URL('./public/index.html', import.meta.url);

// ---------- safe fetching (user-supplied URLs → guard against SSRF) ----------
class UserError extends Error { constructor(code, msg, status = 400) { super(msg); this.code = code; this.status = status; } }

function privateIp(ip) {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
  }
  const v = ip.toLowerCase();
  if (v.startsWith('::ffff:')) return privateIp(v.slice(7));
  return v === '::1' || v === '::' || v.startsWith('fc') || v.startsWith('fd') || v.startsWith('fe80');
}

async function assertPublic(u) {
  if (!['http:', 'https:'].includes(u.protocol)) throw new UserError('blocked_url', 'Sadece http/https adresleri.');
  if (u.port && !['80', '443'].includes(u.port)) throw new UserError('blocked_url', 'Bu port desteklenmiyor.');
  if (u.username || u.password) throw new UserError('blocked_url', 'Adreste kullanıcı bilgisi olmamalı.');
  let addrs;
  try { addrs = await lookup(u.hostname, { all: true }); } catch { throw new UserError('not_found', 'Bu adres bulunamadı.', 404); }
  if (!addrs.length || addrs.some(a => privateIp(a.address))) throw new UserError('blocked_url', 'Bu adrese erişilemez.');
}

async function safeFetch(url, { maxBytes = 6e6, json = false, binary = false } = {}) {
  let u = new URL(url);
  for (let hop = 0; hop < 4; hop++) {
    await assertPublic(u);
    let res;
    try {
      res = await fetch(u, { redirect: 'manual', headers: { 'user-agent': UA, accept: binary ? 'image/avif,image/webp,image/png,image/jpeg,image/*' : json ? 'application/json' : 'text/html' }, signal: AbortSignal.timeout(10000) });
    } catch { throw new UserError('unreachable', 'Siteye ulaşılamadı.', 502); }
    if (res.status >= 300 && res.status < 400 && res.headers.get('location')) { u = new URL(res.headers.get('location'), u); continue; }
    if (!res.ok) return { ok: false, status: res.status, url: u };
    const reader = res.body.getReader(); const chunks = []; let size = 0;
    for (;;) {
      const { done, value } = await reader.read(); if (done) break;
      size += value.length; if (size > maxBytes) { reader.cancel(); throw new UserError('too_large', 'Site yanıtı çok büyük.', 502); }
      chunks.push(value);
    }
    if (binary) return { ok: true, buf: Buffer.concat(chunks), type: res.headers.get('content-type') || '', url: u };
    const text = Buffer.concat(chunks).toString('utf8');
    if (!json) return { ok: true, text, url: u };
    try { return { ok: true, data: JSON.parse(text), url: u }; } catch { return { ok: false, status: 502, url: u }; }
  }
  throw new UserError('unreachable', 'Çok fazla yönlendirme.', 502);
}

// ---------- Ghost data ----------
const STOP = new Set(`ve bir bu da de için ile ama çok daha ne gibi olan en mi ki o şey her ben biz sen siz onlar kadar sonra şimdi var yok değil diye olarak bana beni benim bizim zaman hiç hem ya veya ise bile gerçekten aslında belki sadece şu nasıl neden çünkü olduğu oldu olur olsun olmak olduğunu kendi tüm bütün ilk iki yine artık önce böyle öyle bunu buna ancak aynı geliyor yeni fazla şeyi şeyler bence oluyor yapmak başka şekilde biri the a an and or of to in is it that for on with as this be are was i you we my not but at by from have has can if so they your what our do just more about all when there their one me how no up out like will would been than then also into only which some its it's i'm don't isn't here even most these those were them get got make much very really actually
aber auch dass eine einen einem einer eines nicht noch sich sind wird wurde werden haben hatte habe mehr schon wenn weil oder dann denn doch diese dieser dieses diesem mich mein meine meinen ihre sein seine kann können muss immer wieder über unter nach durch gegen ohne beim zwischen sehr viel viele etwas alles alle nichts andere anderen hier dort heute also damit dabei dazu darauf jetzt waren wäre würde sollte ganz gibt geht machen gemacht selbst sondern bereits eigentlich wirklich einfach irgendwie
avec dans pour plus mais tout tous toute toutes cette celle ceux sont était être avoir fait faire comme aussi bien très peut même encore leur leurs nous vous elle elles sans sous entre après avant depuis chez dont quand donc alors ainsi parce quoi notre votre autre autres rien chose choses moins beaucoup trop deux sera avait avaient c'est qu'il j'ai n'est vraiment juste`.split(/\s+/));
// a few very common words per language, used to guess a post's language
const LANG_HINTS = {
  tr: new Set('ve bir bu için ile çok ama gibi daha olan değil'.split(' ')),
  en: new Set('the and of to is that with for this was are'.split(' ')),
  de: new Set('und der die das ist nicht ich mit auf ein eine'.split(' ')),
  fr: new Set('le la les et des est une pas pour que du'.split(' ')),
};
function guessLang(txt) {
  const ws = txt.toLowerCase().match(/[\p{L}]+/gu)?.slice(0, 600) || [];
  const score = Object.fromEntries(Object.keys(LANG_HINTS).map(l => [l, 0]));
  for (const w of ws) for (const l in LANG_HINTS) if (LANG_HINTS[l].has(w)) score[l]++;
  const [best, n] = Object.entries(score).sort((a, b) => b[1] - a[1])[0];
  return n ? best : 'en';
}
const FILL = ['biraz', 'zaten', 'aslında', 'gerçekten', 'sanki', 'yani', 'really', 'actually', 'basically', 'just',
  'eigentlich', 'wirklich', 'halt', 'irgendwie', 'quasi', 'vraiment', 'franchement', 'carrément', 'bref', 'genre'];
const attr = (html, name) => (html.match(new RegExp(`${name}="([^"]+)"`)) || [])[1];

async function buildWrapped(input, year) {
  let raw = String(input || '').trim();
  if (!raw) throw new UserError('empty', 'Bir site adresi yaz.');
  if (!/^https?:\/\//i.test(raw)) raw = 'https://' + raw;
  let site; try { site = new URL(raw); } catch { throw new UserError('invalid_url', 'Bu bir web adresine benzemiyor.'); }
  site.hash = ''; site.search = '';

  const home = await safeFetch(site);
  if (!home.ok) throw Object.assign(new UserError('http_status', `Site ${home.status} döndürdü.`, 502), { detail: { status: home.status } });
  const html = home.text, base = home.url;
  const key = (html.match(/data-key="([a-f0-9]{26})"/) || [])[1];
  const apiRaw = attr(html, 'data-api');
  const isGhost = /<meta name="generator" content="Ghost/i.test(html);
  if (!key || !apiRaw) throw isGhost
    ? new UserError('ghost_no_key', 'Bu bir Ghost sitesi ama genel içerik anahtarı sayfada yok (site araması kapalı olabilir).', 422)
    : new UserError('not_ghost', 'Bu bir Ghost sitesine benzemiyor.', 422);
  const api = new URL(apiRaw, base).href.replace(/\/?$/, '/');

  const settings = (await safeFetch(`${api}settings/?key=${key}`, { json: true })).data?.settings || {};
  const filter = encodeURIComponent(`published_at:>='${year}-01-01'+published_at:<'${+year + 1}-01-01'`);
  const posts = [];
  for (let page = 1; page <= 20; page++) {
    const r = await safeFetch(`${api}posts/?key=${key}&limit=100&page=${page}&filter=${filter}&include=tags&formats=plaintext&fields=id,title,url,published_at,reading_time,feature_image`, { json: true, maxBytes: 25e6 });
    if (!r.ok) throw new UserError('unreachable', 'Yazılar okunamadı.', 502);
    posts.push(...r.data.posts);
    if (!r.data.meta?.pagination?.next) break;
  }
  if (!posts.length) throw Object.assign(new UserError('no_posts', `${year} yılında yayımlanmış yazı bulunamadı.`, 404), { detail: { year } });

  // public comment counts (Ghost native comments); missing → comments disabled
  const countsApi = attr(html, 'data-comments-counts-api') || attr(html, 'comments-counts-api') || new URL('members/api/comments/counts/', base.origin + base.pathname.replace(/\/?$/, '/')).href;
  const counts = {}; let commentsOn = true;
  for (let i = 0; i < posts.length && commentsOn; i += 80) {
    const r = await safeFetch(`${new URL(countsApi, base).href}?ids=${posts.slice(i, i + 80).map(p => p.id).join(',')}`, { json: true });
    if (r.ok) Object.assign(counts, r.data); else commentsOn = false;
  }

  const words = new Map(), fills = new Map();
  const bump = (m, k) => m.set(k, (m.get(k) || 0) + 1);
  const out = posts.map(p => {
    const txt = (p.plaintext || '').replace(/\s+/g, ' ').trim();
    const lang = guessLang(txt);
    const ws = txt.toLocaleLowerCase(lang).match(/[\p{L}'’]+/gu) || [];
    for (const w of ws) { if (FILL.includes(w)) bump(fills, w); else if (w.length > 3 && !STOP.has(w)) bump(words, w); }
    return {
      title: p.title, url: p.url, date: p.published_at.slice(0, 10), reading: p.reading_time || 0, words: ws.length,
      comments: counts[p.id] || 0, // first public tag; internal (#hash) tags and untagged posts get none
      tag: (p.tags || []).find(t => t.visibility !== 'internal' && !t.name.startsWith('#'))?.name || null,
      lang,
      lead: (txt.split(/(?<=[.!?])\s/)[0] || '').slice(0, 240), image: p.feature_image || null,
    };
  });
  const top = (m, n) => [...m].sort((a, b) => b[1] - a[1]).slice(0, n);
  return {
    site: { url: base.origin + base.pathname.replace(/\/$/, ''), title: settings.title || base.hostname, description: settings.description || '', accent: settings.accent_color || null, icon: settings.icon || null, locale: settings.locale || null },
    year: String(year), commentsOn, posts: out, topWords: top(words, 10), fillers: top(fills, 4),
  };
}

// ---------- tiny cache + rate limit ----------
const cache = new Map(); const TTL = 6 * 3600e3;
const pending = new Map();
// browsers keep a result 10 min; a CDN in front (Cloudflare) may keep it 6 h and serve stale while refreshing
const WRAPPED_CACHE = { 'cache-control': 'public, max-age=600, s-maxage=21600, stale-while-revalidate=86400' };
const hits = new Map();
function limited(ip, bucket = 'api', max = 15) {
  const k = bucket + '|' + ip, now = Date.now(), h = (hits.get(k) || []).filter(t => now - t < 60e3);
  h.push(now); hits.set(k, h); if (hits.size > 5000) hits.clear();
  return h.length > max;
}
const STATIC = {
  '/fonts/anybody-latin.woff2': 'font/woff2',
  '/fonts/anybody-latin-ext.woff2': 'font/woff2',
  '/vendor/modern-screenshot-4.7.0.mjs': 'text/javascript; charset=utf-8',
};
const RASTER = /^image\/(jpeg|png|webp|avif|gif)\b/i;

// ---------- server ----------
// behind Cloudflare the visitor's address arrives in cf-connecting-ip
const clientIp = req => req.headers['cf-connecting-ip'] || req.headers['x-forwarded-for']?.split(',')[0].trim() || req.socket.remoteAddress;
const send = (res, status, body, type = 'application/json; charset=utf-8', extra = {}) => {
  res.writeHead(status, { 'content-type': type, 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', ...extra });
  res.end(typeof body === 'string' ? body : JSON.stringify(body));
};

// Old hostnames that carry the Ghost mark move to the new domain (Ghost trademark policy)
const HOME = 'https://unwrapmyblog.com';
const OLD_HOSTS = new Set(['ghostunwrapped.com', 'www.ghostunwrapped.com', 'ghost-unwrapped.onrender.com']);

http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x');
  const host = (req.headers.host || '').toLowerCase().replace(/:\d+$/, '');
  if (OLD_HOSTS.has(host) && u.pathname !== '/healthz') {
    res.writeHead(301, { location: HOME + req.url, 'cache-control': 'public, max-age=86400' });
    return res.end();
  }
  try {
    if (req.method !== 'GET') return send(res, 405, { error: 'method' });
    if (u.pathname === '/api/wrapped') {
      const ip = clientIp(req);
      const year = /^20\d\d$/.test(u.searchParams.get('year') || '') ? u.searchParams.get('year') : wrapYear();
      const site = (u.searchParams.get('site') || '').trim().toLowerCase().replace(/\/+$/, '');
      const ck = `${site.replace(/^https:\/\//, '')}|${year}`, hit = cache.get(ck);
      if (hit && Date.now() - hit.at < TTL) return send(res, 200, hit.body, undefined, WRAPPED_CACHE);
      // many visitors opening the same new blog at once share one fetch
      let job = pending.get(ck);
      if (!job) {
        if (limited(ip)) return send(res, 429, { error: 'rate_limited', message: 'Biraz yavaş, bir dakika sonra tekrar dene.' });
        job = buildWrapped(site, year).then(data => JSON.stringify(data)).finally(() => pending.delete(ck));
        pending.set(ck, job);
      }
      const body = await job;
      cache.set(ck, { at: Date.now(), body }); if (cache.size > 300) cache.delete(cache.keys().next().value);
      return send(res, 200, body, undefined, WRAPPED_CACHE);
    }
    if (u.pathname === '/api/img') {
      // same-origin image proxy so cards can be exported to PNG without tainting the canvas
      const ip = clientIp(req);
      if (limited(ip, 'img', 150)) return send(res, 429, 'slow down', 'text/plain');
      let target; try { target = new URL(u.searchParams.get('u') || ''); } catch { return send(res, 400, 'bad url', 'text/plain'); }
      const r = await safeFetch(target, { binary: true, maxBytes: 8e6 });
      if (!r.ok || !RASTER.test(r.type)) return send(res, 415, 'not an image', 'text/plain');
      res.writeHead(200, { 'content-type': r.type.split(';')[0], 'cache-control': 'public, max-age=604800, immutable', 'x-content-type-options': 'nosniff', 'content-security-policy': "default-src 'none'" });
      return res.end(r.buf);
    }
    if (STATIC[u.pathname]) {
      const body = await readFile(new URL('./public' + u.pathname, import.meta.url));
      res.writeHead(200, { 'content-type': STATIC[u.pathname], 'cache-control': 'public, max-age=31536000, immutable', 'x-content-type-options': 'nosniff' });
      return res.end(body);
    }
    if (u.pathname === '/' || u.pathname === '/index.html') return send(res, 200, await readFile(INDEX, 'utf8'), 'text/html; charset=utf-8');
    if (u.pathname === '/healthz') return send(res, 200, 'ok', 'text/plain');
    return send(res, 404, 'Not found', 'text/plain');
  } catch (e) {
    if (e instanceof UserError) return send(res, e.status, { error: e.code, message: e.message, ...(e.detail || {}) });
    console.error(e);
    return send(res, 500, { error: 'internal', message: 'Bir şeyler ters gitti.' });
  }
}).listen(PORT, () => console.log(`Unwrapped for Ghost → http://localhost:${PORT}`));
