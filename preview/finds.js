// Find features (Julie's Duet, Dec 22): Nice find moment, photo, find icons, today's tally, Finds of the day recap,
// family heads-up, cluster alert. Uses window.DigMap and the 'digmap:*' events described in app.js (search "hooks for finds.js").
// This file loads after app.js. Keep all find-feature code here and in finds.css.
//
// Places in index.html this file fills if they exist (all optional):
//   #tallyStrip   today's tally over the Hunting map; left empty when there is nothing to show
//   #moreToday    the More sheet: a "Today's finds" button goes in here
//   #dugExtra     inside the Dug dialog, for the photo button

const DM = window.DigMap, HK = window.DigMapHooks = window.DigMapHooks || {};
const { CATS, esc } = DM;
const byId = id => document.getElementById(id);
const finds = () => Object.entries(DM.store.data.finds || {});
const myId = () => DM.me?.id || '';
const today = () => DM.dayOf(Date.now());
const YARDS_50 = 45; // meters
const WAR = ['Button', 'Bullet', 'Plate/buckle', 'Relic'];
const NOUN = { // [one, many]
  Button: ['button', 'buttons'], Bullet: ['bullet', 'bullets'], 'Plate/buckle': ['plate or buckle', 'plates or buckles'], Coin: ['coin', 'coins'],
  Relic: ['relic', 'relics'], 'Bottle/glass': ['bottle or glass', 'bottles or glass'], 'Big iron': ['piece of big iron', 'pieces of big iron'],
  Trash: ['piece of trash', 'pieces of trash'], Other: ['other find', 'other finds'] };
const noun = (c, n) => (NOUN[c] || NOUN.Other)[n === 1 ? 0 : 1];
const SHORT = { 'Plate/buckle': ['plate', 'plates'], 'Bottle/glass': ['bottle', 'bottles'], 'Big iron': ['iron', 'iron'], Other: ['other', 'other'] }; // for the thin tally strip
const nth = n => n + (n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th');
const listText = a => a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1];
const buzz = p => { try { navigator.vibrate?.(p); } catch {} };
const okColor = c => /^#[0-9a-f]{3,8}$/i.test(c || '') ? c : '#ffffff';
const colorOf = f => okColor(DM.profile(f.by)?.color);
const nameOf = f => DM.profile(f.by)?.name || f.byName || 'Someone';
const mem = {
  get(k, d) { try { return JSON.parse(localStorage.getItem(window.__P + k)) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(window.__P + k, JSON.stringify(v)); } catch {} }
};
function el(html) { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; }

// ---------- today's finds ----------
const isToday = f => !f.past && f.cat !== 'Trash' && DM.dayOf(f.at) === today();
function todays() { return finds().filter(([, f]) => isToday(f)).map(([id, f]) => ({ id, ...f })).sort((a, b) => a.at - b.at); }
function countText(list, short) { // "2 buttons, 5 bullets, 1 coin"
  const n = {}; list.forEach(f => { const c = CATS.includes(f.cat) ? f.cat : 'Other'; n[c] = (n[c] || 0) + 1; });
  return CATS.filter(c => n[c]).map(c => `${n[c]} ${short && SHORT[c] ? SHORT[c][n[c] === 1 ? 0 : 1] : noun(c, n[c])}`);
}

// ---------- 3. find icons ----------
const GLYPH = { // drawn in a 24 by 24 box; "C" is the finder's color
  Button: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5.6" fill="none"/><circle cx="12" cy="12" r="1.8" fill="#14110a"/>',
  Bullet: '<path d="M7.5 21.5V10.5C7.5 6 9.6 3 12 1.8c2.4 1.2 4.5 4.2 4.5 8.7v11z"/><path d="M7.5 15h9M7.5 18.2h9" fill="none"/>',
  'Plate/buckle': '<rect x="1.8" y="5.5" width="20.4" height="13" rx="6"/><path d="M8.7 9v4.2a2.2 2.2 0 0 0 4.4 0V9M18 9.6c-2.4-1.3-3.6 1.4-1.7 2.2 2 .8.9 3.5-1.7 2.3" fill="none"/>',
  Coin: '<circle cx="12" cy="12" r="9.2"/><path d="M15.4 9.2a4.2 4.2 0 1 0 0 5.6M12 5.4v13.2" fill="none"/>',
  Relic: '<path d="M12 1.8l3 6.6 7.2.8-5.4 4.8 1.6 7.1L12 17.4l-6.4 3.7 1.6-7.1L1.8 9.2 9 8.4z"/>',
  'Bottle/glass': '<path d="M9.8 1.8h4.4v5.4c0 1.4 2.8 2.4 2.8 5v8.2c0 1-.8 1.8-1.8 1.8H8.8c-1 0-1.8-.8-1.8-1.8v-8.2c0-2.6 2.8-3.6 2.8-5z"/><path d="M7 13.5h10M7 18h10" fill="none"/>',
  'Big iron': '<path d="M5 21.5C2.6 17 1.9 12.6 3.4 8.4 5 4 8.3 2 12 2s7 2 8.6 6.4c1.5 4.2.8 8.6-1.6 13.1l-4.6-1.3c2-3.4 2.7-6.4 2-9-.6-2.2-2.2-3.6-4.4-3.6s-3.8 1.4-4.4 3.6c-.7 2.6 0 5.6 2 9z"/>',
  Trash: '<path d="M6 6l12 12M18 6L6 18" fill="none" stroke="#e8e8e8" stroke-width="4"/>',
  Other: '<rect x="3" y="3" width="18" height="18" rx="4.5"/><path d="M9 9.4c0-3.6 6-3.6 6 0 0 2.3-3 2.3-3 4.7M12 17.2v.4" fill="none" stroke-width="2"/>'
};
function glyph(cat, color, size) {
  return `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="${okColor(color)}" stroke="#14110a" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${GLYPH[cat] || GLYPH.Other}</svg>`;
}
HK.findIcon = (f, color) => {
  const trash = f.cat === 'Trash', s = trash ? 16 : 32;
  return L.divIcon({ className: '', find: f, iconSize: [s, s], iconAnchor: [s / 2, s / 2], popupAnchor: [0, -s / 2],
    html: trash ? `<div class="fnd-pin trash">${glyph('Trash', '#9e9e9e', 10)}</div>` : `<div class="fnd-pin${f.photoId ? ' photo' : ''}" role="img" aria-label="${esc(f.cat)}">${glyph(f.cat, color, 23)}</div>` });
};

// ---------- kept on this phone until the shared map is connected ----------
// app.js only sends a save to the family's database once it has connected. A find or photo saved before that (a slow or
// missing signal right after opening) is kept here, in the phone's own IndexedDB, and sent as soon as the map connects.
let dbp = null;
function box() {
  return dbp ||= new Promise((ok, no) => {
    const r = indexedDB.open(window.__P+'finds', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('waiting', { keyPath: 'k' });
    r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error);
  });
}
async function boxDo(mode, fn) {
  const db = await box();
  return new Promise((ok, no) => { const t = db.transaction('waiting', mode), q = fn(t.objectStore('waiting')); t.oncomplete = () => ok(q?.result); t.onerror = t.onabort = () => no(t.error); });
}
const shared = () => DM.store.mode === 'shared';
async function keep(col, id, doc) {
  const family = !!DM.familyCode?.();
  if (col !== 'photos' && !family) return; // this phone isn't on the family link: app.js already keeps finds locally
  try { await boxDo('readwrite', s => s.put({ k: col + '/' + id, col, id, doc, family })); }
  catch (e) { console.warn('Could not keep on this phone', e); if (col === 'photos') DM.toast('This phone could not keep the photo. The find is saved.'); }
}
function save(col, id, doc) { const early = !shared(); DM.put(col, id, doc); return early ? keep(col, id, doc) : Promise.resolve(); }
async function loadKept() {
  const all = await boxDo('readonly', s => s.getAll()).catch(() => []) || [];
  for (const e of all) DM.store.data[e.col][e.id] ??= e.doc;
  if (all.length) refresh();
}
async function sendKept() {
  if (!shared()) return false;
  const all = await boxDo('readonly', s => s.getAll()).catch(() => []) || [];
  for (const e of all.sort((a, b) => (a.col === 'photos') - (b.col === 'photos'))) { // finds first
    if (e.family) await DM.put(e.col, e.id, e.doc); else delete DM.store.data[e.col][e.id];
    await boxDo('readwrite', s => s.delete(e.k)).catch(() => {});
  }
  return true;
}
loadKept();
const sender = setInterval(async () => { if (shared()) { clearInterval(sender); await sendKept(); } }, 2000);

// ---------- 2. photo ----------
const MAX_PHOTO = 300000; // characters; far under Firestore's 1 MB document limit
async function shrink(file) {
  let img, url;
  try { img = await createImageBitmap(file, { imageOrientation: 'from-image' }); }
  catch {
    url = URL.createObjectURL(file);
    img = await new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error('not a picture')); i.src = url; });
  }
  try {
    const W = img.width, H = img.height;
    for (const [side, q] of [[800, .7], [800, .5], [640, .5], [480, .4]]) {
      const k = Math.min(1, side / Math.max(W, H)), c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(W * k)); c.height = Math.max(1, Math.round(H * k));
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      const data = c.toDataURL('image/jpeg', q);
      if (data.startsWith('data:image/jpeg') && data.length <= MAX_PHOTO) return data;
    }
    throw new Error('too big');
  } finally { img.close?.(); if (url) URL.revokeObjectURL(url); }
}
const NO_PHOTO = 'That photo could not be used. The find is saved without it.';
function savePhoto(pid, findId, data) { return save('photos', pid, { find: findId, data, at: Date.now(), by: myId(), byName: DM.me?.name || '' }); }
async function attachPhoto(findId, file) { // for a find that's already saved
  const data = await shrink(file), f = DM.store.data.finds[findId]; if (!f) throw new Error('no find');
  const pid = DM.uid();
  save('finds', findId, { ...f, photoId: pid });
  await savePhoto(pid, findId, data);
  DM.logEvent('photo_added', { cat: f.cat });
  return data;
}
const goodPhoto = p => typeof p?.data === 'string' && p.data.startsWith('data:image/jpeg;base64,') ? p.data : null;
const older = new Map(); // photos fetched on demand (more than 30 days old)
async function getPhoto(pid) {
  const have = goodPhoto(DM.store.data.photos?.[pid]) || older.get(pid); if (have) return have;
  try { const d = goodPhoto(await DM.fetchDoc?.('photos', pid)); if (d) older.set(pid, d); return d; } catch { return null; }
}
function photoBox(pid, alt) { // a tappable picture that fills in when the photo arrives
  const b = el(`<button type="button" class="fnd-photo wait" data-pid="${esc(pid)}"><span>Photo shows when there's signal</span></button>`);
  b._alt = alt; fillPhoto(b); return b;
}
async function fillPhoto(b) {
  const d = await getPhoto(b.dataset.pid); if (!d || b.querySelector('img')) return;
  const i = document.createElement('img'); i.src = d; i.alt = b._alt || 'Photo of the find';
  b.replaceChildren(i); b.classList.remove('wait'); b.onclick = () => viewPhoto(d, i.alt);
}
function viewPhoto(data, alt) {
  const v = el('<div class="fnd-view" role="dialog" aria-modal="true" aria-label="Photo"><button type="button" class="brass">Close</button></div>');
  const i = document.createElement('img'); i.src = data; i.alt = alt; v.prepend(i);
  v.onclick = () => v.remove(); document.body.appendChild(v); v.querySelector('button').focus();
}
function photoButton(text, cls, onFile, onTap) {
  const l = el(`<label class="fnd-add ${cls || ''}"><input type="file" accept="image/*" capture="environment"><span>${esc(text)}</span></label>`), i = l.querySelector('input');
  if (onTap) i.addEventListener('click', onTap);
  i.onchange = () => { const f = i.files[0]; i.value = ''; if (f) onFile(f); };
  return l;
}
let pending = null, startedEarly = false; // pending: photo taken in the Dug dialog before the find is saved
window.addEventListener('digmap:dug-dialog', e => {
  pending = null;
  const at = e.detail.body.querySelector('#dugExtra'); if (!at) return;
  const draw = () => {
    at.replaceChildren();
    if (pending?.data) { const i = document.createElement('img'); i.src = pending.data; i.alt = 'Your photo'; i.className = 'fnd-thumb'; at.append(i); }
    at.append(photoButton(pending ? 'Take it again' : 'Add a photo', '', take));
    if (pending) at.append(el(`<p class="muted fnd-tip">${pending.data ? 'Photo ready. Now tap what you dug.' : 'Getting the photo ready. You can tap what you dug now.'}</p>`));
  };
  const take = file => {
    const p = pending = { pid: DM.uid(), data: null };
    p.done = shrink(file).then(d => { p.data = d; if (pending === p && at.isConnected) draw(); return d; })
      .catch(err => { console.warn(err); if (pending === p && at.isConnected) { pending = null; draw(); DM.toast('That photo could not be used. Try again, or save without it.'); } return null; });
    draw();
  };
  draw();
});
HK.beforeSaveFind = f => { startedEarly = !shared(); if (pending) f.photoId = pending.pid; };

// Photo and "Add a photo" inside a find's popup on the map.
let hooked = null;
function hookMap(map) {
  if (!map || hooked === map) return; hooked = map;
  map.on('popupopen', e => {
    const f = e.popup._source?.options?.icon?.options?.find, old = e.popup.getContent();
    if (!f || typeof old !== 'string') return;
    const id = finds().find(([, x]) => x === f)?.[0];
    if (!f.photoId && (!id || f.by !== myId())) return;
    const d = document.createElement('div'); d.innerHTML = old;
    if (f.photoId) d.append(photoBox(f.photoId, `${f.cat}, found by ${nameOf(f)}`));
    else d.append(photoButton('Add a photo', 'small', file => attachPhoto(id, file).then(() => DM.toast('Photo saved'), () => DM.toast(NO_PHOTO))));
    e.popup.setContent(d);
  });
}

// ---------- full-screen cards, one at a time ----------
const line = []; let showing = null;
function card(cls, label, build) { line.push({ cls, label, build }); nextCard(); }
function nextCard() {
  if (showing || !line.length) return;
  const c = line.shift(), back = document.activeElement;
  const o = el(`<div class="fnd-ov ${c.cls}" role="dialog" aria-modal="true" aria-label="${esc(c.label)}"><div class="fnd-box"></div></div>`);
  const done = () => { if (showing !== o) return; showing = null; clearTimeout(o._t); o.remove(); try { back?.isConnected && back.focus?.({ preventScroll: true }); } catch {} nextCard(); };
  o._done = done; showing = o; document.body.appendChild(o);
  c.build(o.firstElementChild, done, o);
  o.querySelector('[data-close]')?.focus({ preventScroll: true });
}
document.addEventListener('keydown', e => { if (e.key !== 'Escape') return; const v = document.querySelector('.fnd-view'); if (v) v.remove(); else showing?._done(); });

// ---------- 1. Nice find ----------
HK.findSaved = true; // app.js then leaves the "saved" message to this file
window.addEventListener('digmap:find-saved', async e => {
  const { id, find } = e.detail, p = pending; pending = null;
  if (startedEarly) keep('finds', id, find);
  if (p) p.done.then(async d => {
    if (d) { await savePhoto(p.pid, id, d); DM.logEvent('photo_added', { cat: find.cat }); return; }
    const { photoId, ...rest } = DM.store.data.finds[id] || find; save('finds', id, rest); DM.toast(NO_PHOTO);
  });
  drawTally();
  if (find.cat === 'Trash') { DM.toast('Trash saved'); return; }
  buzz(200);
  niceFind(id, find, p);
  clusterCheck(id, find);
});
function niceFind(id, f, p) {
  const n = finds().filter(([, x]) => isToday(x) && x.cat === f.cat && x.by === f.by).length || 1;
  card('nice', 'Nice find', (b, done, o) => {
    const start = ms => { clearTimeout(o._t); o._t = setTimeout(done, ms); };
    b.innerHTML = `<div class="fnd-big">${glyph(f.cat, colorOf(f), 120)}</div><h2>Nice find!</h2><p>${n === 1 ? 'Your first' : `Your ${nth(n)}`} ${f.cat === 'Other' ? 'mystery find' : esc(noun(f.cat, 1))} today</p><div class="fnd-pic"></div><div class="row"><button type="button" class="brass" data-close>Done</button></div>`;
    const pic = b.querySelector('.fnd-pic'), show = d => { const i = document.createElement('img'); i.src = d; i.alt = 'Your photo'; i.className = 'fnd-thumb'; pic.replaceChildren(i); };
    if (p) p.done.then(d => d && show(d));
    else {
      const add = photoButton('Add a photo', '', file => {
        pic.innerHTML = '<p class="muted">Saving the photo</p>';
        attachPhoto(id, file).then(d => { show(d); add.remove(); start(2500); }, err => { console.warn(err); pic.replaceChildren(); DM.toast(NO_PHOTO); start(4000); });
      }, () => clearTimeout(o._t)); // hold the screen open while the camera is up
      b.querySelector('.row').prepend(add);
    }
    b.querySelector('[data-close]').onclick = done;
    o.addEventListener('click', ev => { if (ev.target === o) done(); });
    start(4000);
  });
}

// ---------- 7. cluster alert ----------
// Needs 3 finds that all sit within 50 yards of each other. Past finds placed only by a town or creek name ("rough") and
// finds with poor GPS are left out, because their pins can be far from where the thing came out of the ground.
let spots = mem.get('campSpots', []);
function cluster(id, find) {
  const good = f => WAR.includes(f.cat) && isFinite(f.lat) && isFinite(f.lon) && f.lat != null && !f.rough && !(f.acc > YARDS_50);
  if (!good(find)) return null;
  const pt = f => [f.lat, f.lon], me = pt(find);
  const near = finds().filter(([k, f]) => k !== id && good(f) && DM.dist(me, pt(f)) <= YARDS_50).map(([, f]) => pt(f));
  let best = [];
  for (const a of near) { const g = [me, a]; for (const b of near) if (b !== a && g.every(q => DM.dist(q, b) <= YARDS_50)) g.push(b); if (g.length > best.length) best = g; }
  return best.length >= 3 ? best : null;
}
function clusterCheck(id, find) {
  const g = cluster(id, find); if (!g) return;
  const mid = [0, 1].map(i => g.reduce((s, q) => s + q[i], 0) / g.length);
  if (spots.some(s => DM.dist(s, mid) <= YARDS_50 * 2)) return; // said once for this spot
  spots = [...spots, mid.map(x => +x.toFixed(6))].slice(-200); mem.set('campSpots', spots);
  DM.logEvent('camp_alert', { count: g.length, lat: mid[0], lon: mid[1] });
  card('camp', 'You may be in a camp', (b, done) => {
    buzz([200, 100, 200, 100, 200]);
    b.innerHTML = `<h2>You may be in a camp</h2><p>${g.length} Civil War finds within 50 yards. Slow down and grid this spot.</p><div class="row"><button type="button" class="brass" data-close>Got it</button></div>`;
    b.querySelector('[data-close]').onclick = done;
  });
}

// ---------- 4. today's tally ----------
function drawTally() {
  const more = byId('moreToday');
  if (more && !more.firstElementChild) { const m = el('<button type="button" class="big fnd-today">Today\'s finds</button>'); m.onclick = () => recap(); more.append(m); }
  const t = byId('tallyStrip'); if (!t) return;
  const list = todays(), text = list.length ? 'Today: ' + countText(list, true).join(', ') : '';
  let b = t.querySelector('.fnd-tally');
  if (!text) { t.replaceChildren(); return; }
  if (!b) { b = el('<button type="button" class="fnd-tally"></button>'); b.onclick = () => recap(); t.replaceChildren(b); }
  if (b.textContent !== text) b.textContent = text;
}

// ---------- 5. finds of the day ----------
const RANK = ['Plate/buckle', 'Button', 'Coin', 'Relic', 'Bullet', 'Bottle/glass', 'Other', 'Big iron'];
const rank = f => { const i = RANK.indexOf(f.cat); return i < 0 ? RANK.length : i; };
const clock = t => new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
function recap(ended) {
  if (showing?.classList.contains('recap')) return;
  const list = todays(); if (ended && !list.length) return;
  card('recap', 'Finds of the day', (b, done) => {
    const places = new Set(list.map(f => f.place)), at = f => DM.store.data.places[f.place]?.name || '';
    const more = f => [f.metal && f.metal.toLowerCase(), f.depth && `${f.depth} in deep`, f.note, places.size > 1 && at(f)].filter(Boolean).join(', ');
    b.innerHTML = `<h2>Finds of the day</h2><p class="muted">${esc(new Date().toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' }))}${places.size === 1 && at(list[0]) ? ', ' + esc(at(list[0])) : ''}</p>`;
    if (!list.length) b.append(el('<p>No finds saved today yet. Tap the Dug button when something comes out of the ground.</p>'));
    else {
      const n = {}; list.forEach(f => n[f.cat] = (n[f.cat] || 0) + 1);
      b.append(el(`<div class="fnd-counts">${CATS.filter(c => n[c]).map(c => `<div>${glyph(c, '#e8c15a', 34)}<b>${n[c]}</b><span>${esc(noun(c, n[c]))}</span></div>`).join('')}</div>`));
      const best = [...list].sort((x, y) => !!y.photoId - !!x.photoId || rank(x) - rank(y) || y.at - x.at)[0];
      const bc = el(`<div class="fnd-best"><h3>Best find</h3><div class="fnd-line">${glyph(best.cat, colorOf(best), 34)}<span><b>${esc(best.cat)}</b>, ${esc(nameOf(best))}<br><span class="muted">${esc([clock(best.at), more(best)].filter(Boolean).join(', '))}</span></span></div></div>`);
      if (best.photoId) bc.append(photoBox(best.photoId, `${best.cat}, found by ${nameOf(best)}`));
      b.append(bc, el('<h3>Who found what</h3>'));
      const who = new Map(); list.forEach(f => { const k = f.by || f.byName; if (!who.has(k)) who.set(k, []); who.get(k).push(f); });
      for (const fs of [...who.values()].sort((x, y) => y.length - x.length))
        b.append(el(`<details class="fnd-who"><summary><i style="background:${colorOf(fs[0])}"></i><b>${esc(nameOf(fs[0]))}</b>: ${esc(countText(fs).join(', '))}</summary>${fs.map(f => `<div class="fnd-line">${glyph(f.cat, colorOf(f), 24)}<span>${esc(f.cat)} <span class="muted">${esc([clock(f.at), more(f)].filter(Boolean).join(', '))}</span></span></div>`).join('')}</details>`));
      const pics = list.filter(f => f.photoId && f !== best);
      if (pics.length) { const g = el('<div class="fnd-grid"></div>'); pics.forEach(f => g.append(photoBox(f.photoId, `${f.cat}, found by ${nameOf(f)}`))); b.append(el('<h3>Photos</h3>'), g); }
    }
    b.append(el('<div class="row"><button type="button" class="brass" data-close>Close</button></div>'));
    b.querySelector('[data-close]').onclick = done;
  });
  if (showing?.classList.contains('recap')) showing.scrollTop = 0;
}
window.addEventListener('digmap:hunt-ended', () => recap(true)); // sits over the ground report, which is there after Close

// ---------- 6. family heads-up ----------
const opened = Date.now(); let firstFinds = 0, news = [], newsTimer = 0;
let seen = mem.get('seenFinds', {}); if (seen.day !== today()) seen = { day: today(), ids: [] };
function headsUp({ col, id, type, doc, initial }) {
  if (col !== 'finds') return;
  firstFinds ||= Date.now();
  if (type !== 'added' || !doc || !isToday(doc) || !myId() || doc.by === myId()) return;
  if (seen.day !== today()) seen = { day: today(), ids: [] };
  if (seen.ids.includes(id)) return;
  seen.ids.push(id); mem.set('seenFinds', seen);
  // The first load brings everything already on the map. Skip that, except finds made after this phone opened the app.
  if ((initial || Date.now() - firstFinds < 10000) && doc.at < opened) return;
  news.push(doc); clearTimeout(newsTimer); newsTimer = setTimeout(tellNews, 1200);
}
function tellNews() {
  const who = new Map(); news.forEach(f => { if (!who.has(f.by)) who.set(f.by, []); who.get(f.by).push(f); }); news = [];
  const says = [...who.values()].map(fs => {
    const one = fs.length === 1 && fs[0], pl = [...new Set(fs.map(f => f.place))];
    const place = pl.length === 1 && pl[0] !== DM.currentPlace() ? DM.store.data.places[pl[0]]?.name : '';
    return `${nameOf(fs[0])} found ${one ? (one.cat === 'Other' ? 'something' : 'a ' + noun(one.cat, 1)) : listText(countText(fs))}${place ? ' at ' + place : ''}!`;
  });
  document.querySelector('.fnd-news')?.remove();
  const f = [...who.values()][0][0];
  const n = el(`<button type="button" class="fnd-news" role="status"><span class="fnd-pin">${glyph(f.cat, colorOf(f), 23)}</span><span></span></button>`);
  n.lastElementChild.textContent = says.join(' '); n.onclick = () => { n.remove(); recap(); };
  document.body.appendChild(n); buzz([120, 80, 120]); setTimeout(() => n.remove(), 7000);
}

// ---------- keep up with the map ----------
let drawTimer = 0;
function refresh() { clearTimeout(drawTimer); drawTimer = setTimeout(drawTally, 150); }
window.addEventListener('digmap:data', e => {
  if (e.detail.col === 'finds') { headsUp(e.detail); refresh(); }
  if (e.detail.col === 'photos') document.querySelectorAll('.fnd-photo.wait').forEach(fillPhoto);
});
window.addEventListener('digmap:hunt-drawn', e => { hookMap(e.detail.map); drawTally(); });
document.addEventListener('visibilitychange', () => { if (!document.hidden) drawTally(); }); // a new day starts at zero
window.addEventListener('online', () => document.querySelectorAll('.fnd-photo.wait').forEach(fillPhoto));
hookMap(DM.map); drawTally();
