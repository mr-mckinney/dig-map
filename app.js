// Dig Map: shared hunting map + research leads for a family of metal detectorists.
// Data: Firebase Firestore under families/{code}/... (code comes from the family link).
// Without Firebase config the app still runs on this phone only (local storage).

const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const CATS = ['Button','Bullet','Plate/buckle','Coin','Relic','Bottle/glass','Big iron','Trash','Other'];
const METALS = ['Iron','Brass/copper','Lead','Silver','Other'];
const CAT_METAL = {Button:'Brass/copper',Bullet:'Lead','Plate/buckle':'Brass/copper','Big iron':'Iron',Coin:'',Trash:''};
const COLORS = ['#e8c15a','#4fc3f7','#f06292','#81c784','#ffb74d','#ba68c8'];
const FAMILY = [
  { id: 'deborah', name: 'Deborah', color: '#e8c15a' },
  { id: 'kyle', name: 'Kyle', color: '#4fc3f7' },
  { id: 'julie', name: 'Julie', color: '#f06292' },
  { id: 'duane', name: 'Duane', color: '#81c784' },
  { id: 'michael', name: 'Michael', color: '#ffb74d' }
];
const COLOR_NAMES = ['Gold', 'Blue', 'Pink', 'Green', 'Orange', 'Purple'];
function profile(id) { const f = FAMILY.find(x => x.id === id); return f ? { ...f, ...(store.data.people[id] || {}) } : null; }
const STATUS = ['not yet','asked','denied','hunted','skip'];
const STATUS_LABEL = {'not yet':'Not yet','asked':'Asked permission','denied':'Permission denied','hunted':'Hunted','skip':'Skip'};

// ---------- local settings ----------
const LS = {
  get(k, d) { try { const v = localStorage.getItem('digmap.' + k); return v ? JSON.parse(v) : d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem('digmap.' + k, JSON.stringify(v)); } catch {} }
};
function familyCode() {
  const m = location.hash.match(/f=([A-Za-z0-9]{24,})/);
  if (m) { LS.set('family', m[1]); return m[1]; }
  return LS.get('family', '');
}
let me = LS.get('me', null); // {id,name,color,swingIn,kinds}

// ---------- storage layer (Firestore or local fallback) ----------
const store = { ready: false, mode: 'local', data: { people: {}, places: {}, finds: {}, notes: {}, tracks: {}, leadStatus: {}, feedback: {}, hunts: {}, events: {}, modelLog: {}, chatLeads: {}, chats: {}, owners: {}, photos: {}, sites: {}, routes: {} }, listeners: [] };
let fb = null;
let connecting = false;
const PHONE_COPY = ['sites', 'routes'], phoneCopy = Object.fromEntries(PHONE_COPY.map(c => [c, LS.get('localdata', {})[c] || {}])), heard = new Set(); // heard: the shared map has answered for this collection
async function initStore() {
  const cfg = window.DIGMAP_CONFIG?.firebase;
  const code = familyCode();
  if (cfg && code && !fb && !connecting) {
    connecting = true;
    await Promise.race([keepOldLocal(), new Promise(r => setTimeout(r, 3000))]);
    try {
      const appMod = await import('https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js');
      const fs = await import('https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js');
      const app = appMod.initializeApp(cfg);
      const db = fs.initializeFirestore(app, { localCache: fs.persistentLocalCache({ tabManager: fs.persistentMultipleTabManager() }) }, window.DIGMAP_CONFIG.databaseId || '(default)');
      fb = { fs, db, code };
      store.mode = 'shared'; setTimeout(sendWaiting, 1000); setTimeout(findStranded, 6000);
      for (const col of Object.keys(store.data)) {
        // Photos are big: only the last 30 days sync by themselves. Older ones load when opened (DigMap.fetchDoc).
        const ref = fs.collection(db, 'families', code, col);
        fs.onSnapshot(col === 'photos' ? fs.query(ref, fs.where('at', '>', Date.now() - 30 * 864e5)) : ref, snap => {
          if (!snap.metadata.fromCache) heard.add(col); snap.docChanges().forEach(ch => {
            if (ch.type === 'removed') delete store.data[col][ch.doc.id];
            else store.data[col][ch.doc.id] = ch.doc.data();
            emit('data', { col, id: ch.doc.id, type: ch.type, doc: store.data[col][ch.doc.id], fromServer: !ch.doc.metadata.hasPendingWrites, initial: !store.ready });
          });
          changed();
        }, err => {
          // Confirmed sites and routes: if the shared map won't send its copy, show what this phone kept, so a typed list never seems lost.
          if (PHONE_COPY.includes(col)) { heard.add(col); store.data[col] = { ...phoneCopy[col], ...store.data[col] }; emit('data', { col, id: '', type: 'kept' }); changed(); }
          syncError(err);
        });
      }
    } catch (e) { console.warn('Shared data off', e); store.mode = 'local'; }
    connecting = false;
  }
  if (store.mode === 'local') {
    store.fromPhone = true; // holds this phone's own copy, so it says nothing about what the shared map has
    store.data = { ...store.data, ...LS.get('localdata', {}) }; // older saves may lack newer collections
    changed();
  }
  store.ready = true;
  setTimeout(mergeOldPeople, 4000);
}
// Earlier test versions made people with random ids. Move their paths and finds to the matching family profile.
function mergeOldPeople() {
  for (const [oid, q] of Object.entries(store.data.people)) {
    if (FAMILY.some(f => f.id === oid)) continue;
    const fam = FAMILY.find(f => f.name.toLowerCase() === (q.name || '').trim().toLowerCase());
    if (!fam) continue;
    for (const col of ['finds', 'notes', 'tracks', 'hunts']) for (const [id, d] of Object.entries(store.data[col])) if (d.by === oid) put(col, id, { ...d, by: fam.id, byName: fam.name });
    if (!store.data.people[fam.id]) put('people', fam.id, { ...fam, swingIn: q.swingIn, color: q.color || fam.color });
    del('people', oid);
  }
  if (me && !FAMILY.some(f => f.id === me.id)) { const fam = FAMILY.find(f => f.name.toLowerCase() === (me.name || '').toLowerCase()); if (fam) { me = { ...me, id: fam.id, name: fam.name }; LS.set('me', me); } }
}

// ---------- saves made before the shared map connects ----------
// Until Firestore is running, a save would only stay on this phone. Such saves wait in IndexedDB ('digmap-waiting') and go up once
// connected. Each one is compared with the shared copy first, so nothing is doubled and a newer shared copy is never overwritten.
// Photos are left to finds.js, which keeps its own.
const ONCE = ['finds', 'notes', 'tracks', 'hunts', 'events', 'chatLeads']; // written once: if the shared map has it, it's done
let waitDb = null, sending = false;
function waitBox(mode, fn) {
  waitDb ||= new Promise((ok, no) => {
    const r = indexedDB.open('digmap-waiting', 1);
    r.onupgradeneeded = () => { r.result.createObjectStore('saves', { keyPath: 'k' }); r.result.createObjectStore('old'); };
    r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error);
  });
  return waitDb.then(db => new Promise((ok, no) => { const t = db.transaction(['saves', 'old'], mode), q = fn(t); t.oncomplete = () => ok(q?.result); t.onerror = t.onabort = () => no(t.error); }));
}
function waitFor(col, id, doc) { // doc null means it was removed
  if (fb || col === 'photos' || !window.DIGMAP_CONFIG?.firebase || !familyCode()) return;
  waitBox('readwrite', t => t.objectStore('saves').put({ k: col + '/' + id, col, id, doc, at: Date.now() })).catch(e => console.warn('Could not keep a save', e));
}
async function sendWaiting() {
  if (!fb || sending) return; sending = true;
  let left = false;
  try {
    const all = await waitBox('readonly', t => t.objectStore('saves').getAll()) || [];
    for (const w of all.sort((a, b) => a.at - b.at)) {
      try {
        const ref = fb.fs.doc(fb.db, 'families', fb.code, w.col, w.id), snap = await fb.fs.getDocFromServer(ref), has = snap.exists() ? snap.data() : null;
        if (!w.doc) { if (has) await fb.fs.deleteDoc(ref); }
        else if (!has) await fb.fs.setDoc(ref, w.doc);
        else if (!ONCE.includes(w.col) && !((has.edited || has.at || 0) > w.at)) await fb.fs.setDoc(ref, { ...has, ...w.doc });
        await waitBox('readwrite', t => { const o = t.objectStore('saves'), g = o.get(w.k); g.onsuccess = () => { if (g.result?.at === w.at) o.delete(w.k); }; });
      } catch (e) { left = true; if (e?.code && e.code !== 'unavailable') console.warn('Still waiting to send', w.k, e.code); }
    }
  } catch (e) { console.warn(e); }
  sending = false;
  if (left) setTimeout(sendWaiting, 30000);
}
// Older versions lost track of such saves. Once per phone, look through its own old copy for things that never reached the shared
// map and ask before sending, because the copy can't always tell a stranded note from a practice one.
async function keepOldLocal() {
  if (LS.get('strandedDone', false)) return;
  try {
    if (await waitBox('readonly', t => t.objectStore('old').get('local'))) return;
    const { photos, ...old } = LS.get('localdata', {});
    if (Object.keys(old).length) await waitBox('readwrite', t => t.objectStore('old').put(old, 'local')); else LS.set('strandedDone', true);
  } catch (e) { console.warn(e); }
}
const madeAt = id => parseInt(String(id).slice(0, -6), 36) || 0; // uid() starts with the time it was made
async function findStranded() {
  if (!fb || !me || LS.get('strandedDone', false)) return;
  let old; try { old = await waitBox('readonly', t => t.objectStore('old').get('local')); } catch { return; }
  const done = () => { LS.set('strandedDone', true); waitBox('readwrite', t => t.objectStore('old').delete('local')).catch(() => {}); };
  if (!old) return;
  const seen = {}, onMap = async (col, id) => seen[col + '/' + id] ??= (!store.fromPhone && !!store.data[col]?.[id]) || (await fb.fs.getDocFromServer(fb.fs.doc(fb.db, 'families', fb.code, col, id))).exists();
  const send = [], n = {}, add = (col, id, d, what) => { send.push([col, id, d]); if (what) n[what] = (n[what] || 0) + 1; };
  try {
    const waiting = new Set((await waitBox('readonly', t => t.objectStore('saves').getAllKeys())) || []);
    const events = Object.entries(old.events || {}).filter(([, e]) => e.by === me.id), needPlace = new Set();
    for (const [col, what] of [['notes', 'note'], ['tracks', 'walk'], ['hunts', 'ground report'], ['finds', 'find']]) for (const [id, d] of Object.entries(old[col] || {})) {
      if (d.by !== me.id || waiting.has(col + '/' + id) || await onMap(col, id)) continue;
      // Every save also wrote a log entry. If the log entry did reach the shared map, so did this, and someone removed it since.
      const near = events.filter(([, e]) => Math.abs(e.at - madeAt(id)) < 15000); let sent = false;
      for (const [eid] of near) if (await onMap('events', eid)) sent = true;
      if (sent) continue;
      add(col, id, d, d.past ? 'past find' : what); near.forEach(([eid, e]) => add('events', eid, e)); if (d.place) needPlace.add(d.place);
    }
    for (const id of needPlace) if (old.places?.[id]?.name && !await onMap('places', id)) add('places', id, old.places[id]);
  } catch { setTimeout(findStranded, 60000); return; } // no signal: look again later
  if (!send.length) { done(); return; }
  const list = Object.entries(n).map(([w, k]) => `${k} ${w}${k === 1 ? '' : 's'}`).join(', ');
  const ask = () => {
    if (!$('dlg').hidden || sheetsOpen().length || findCard()) { setTimeout(ask, 5000); return; }
    dialog(`<h2>Not on the shared map yet</h2><p>This phone has things you saved that never reached the family's map: <b>${esc(list)}</b>.</p><p>Send them now?</p>
      <div class="row"><button id="stLater">Later</button><button id="stSend" class="brass">Send them</button></div>
      <p><button id="stDrop" class="wide">They were just practice, leave them out</button></p>`, () => {
      $('stLater').onclick = close; $('stDrop').onclick = () => { done(); close(); };
      $('stSend').onclick = async () => {
        close();
        await waitBox('readwrite', t => { for (const [col, id, d] of send) t.objectStore('saves').put({ k: col + '/' + id, col, id, doc: d, at: madeAt(id) || d.at || 0 }); });
        done(); for (const [col, id, d] of send) store.data[col][id] ??= d;
        changed(); sendWaiting(); toast('Sending them to the shared map');
      };
    });
  };
  ask();
}
window.addEventListener('online', () => { if (!familyCode()) return; if (fb) sendWaiting(); else if (store.ready) initStore(); });
function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }
// ---------- hooks for finds.js (Julie's Duet builds the real-find features there) ----------
// Events (window 'digmap:<name>', detail as shown): data {col,id,type,doc,fromServer,initial}; dug-dialog {body};
// find-saved {id,find}; hunt-drawn {map,place,layer}; hunt-ended {place}. finds.js may set window.DigMapHooks.findIcon(f, color)
// to return an L.Icon for a find marker, and window.DigMapHooks.beforeSaveFind(f) to add fields (e.g. photoId) before a save.
function emit(name, detail) { try { window.dispatchEvent(new CustomEvent('digmap:' + name, { detail })); } catch (e) { console.warn(e); } }
window.DigMap = { get store() { return store; }, get map() { return map; }, get rmap() { return rmap; }, get leads() { return LEADS; }, openLead: (...a) => openLead(...a), showTab: t => showTab(t), closeSheet: id => closeSheet(id),
  onSheetClose: (id, fn) => { onSheetClose[id] = fn; }, niceDate: d => niceDate(d), readFileAsGeo: f => readFileAsGeo(f), alertBox: (...a) => alertBox(...a), stars: n => STAR(n), redraw: () => drawHunt(), get here() { return here; }, get me() { return me; },
  put: (...a) => put(...a), del: (...a) => del(...a), dialog: (...a) => dialog(...a), close: () => close(), toast: m => toast(m),
  uid: () => uid(), logEvent: (...a) => logEvent(...a), profile: id => profile(id), dist: (a, b) => dist(a, b), dayOf: t => dayOf(t),
  currentPlace: () => currentPlace(), openSheet: id => openSheet(id), closeSheets: () => closeSheets(), CATS, FAMILY, esc, familyCode: () => familyCode(),
  fetchDoc: async (col, id) => store.data[col][id] || (fb ? (await fb.fs.getDoc(fb.fs.doc(fb.db, 'families', fb.code, col, id))).data() : null) || null };
window.DigMapHooks = window.DigMapHooks || {};
// Every action is logged with who and when, so the daily check can learn from it.
function logEvent(type, detail) {
  const id = Date.now() + '-' + Math.random().toString(36).slice(2, 6);
  put('events', id, { type, detail: detail || {}, at: Date.now(), day: dayOf(Date.now()), by: me?.id || '', byName: me?.name || '', place: currentPlace() || '' });
}
function syncNote(msg) { const n = $('net'); if (n) n.textContent = msg; }
let syncErrShown = false;
function syncError(e) {
  const code = e?.code || e?.message || 'unknown';
  syncNote('Shared map problem: ' + code);
  if (!syncErrShown) { syncErrShown = true; toast('Saved on this phone, but the shared map said: ' + code); }
}
// The copy in local storage (about 5 MB at most) leaves photos out, so they can't crowd out finds, notes and walks.
function saveLocal() { const { photos, ...rest } = store.data; for (const c of PHONE_COPY) if (!heard.has(c)) rest[c] = { ...phoneCopy[c], ...rest[c] }; LS.set('localdata', rest); }
function put(col, id, obj) {
  // Save on this phone right away; send to the shared map in the background.
  if (col === 'places') obj = { ...obj, edited: Date.now() };
  store.data[col][id] = obj;
  saveLocal(); waitFor(col, id, obj);
  changed();
  if (fb) {
    let done = false;
    setTimeout(() => { if (!done) syncNote('Saved on this phone, waiting to reach the shared map'); }, 15000);
    fb.fs.setDoc(fb.fs.doc(fb.db, 'families', fb.code, col, id), obj)
      .then(() => { done = true; syncNote(''); })
      .catch(e => { done = true; syncError(e); });
  }
  return Promise.resolve();
}
async function del(col, id) {
  delete store.data[col][id]; waitFor(col, id, null); if (phoneCopy[col]) { delete phoneCopy[col][id]; saveLocal(); }
  if (fb) await fb.fs.deleteDoc(fb.fs.doc(fb.db, 'families', fb.code, col, id)).catch(() => {});
  else saveLocal();
  changed();
}
let changeTimer = 0;
function changed() { clearTimeout(changeTimer); changeTimer = setTimeout(() => { if (LEADS.length) mergeChatLeads(); drawHunt(); drawLeads(); }, 120); }

// ---------- dialogs ----------
let dlgLock = false; // true while a dialog must not close from the phone's Back button (the tour, a running lookup)
function dialog(html, bind, opt) {
  dlgLock = !!opt?.lock;
  $('dlgBody').innerHTML = html; $('dlg').hidden = false; $('dlgBody').parentElement.scrollTop = 0;
  bind?.($('dlgBody')); syncBack();
}
function close() { dlgLock = false; $('dlg').hidden = true; $('dlgBody').innerHTML = ''; syncBack(); }
function toast(msg) {
  const t = document.createElement('div'); t.textContent = msg; t.className = 'toast'; t.setAttribute('role', 'status');
  document.body.appendChild(t); setTimeout(() => t.remove(), 3500);
}

// ---------- sheets that slide up from the bottom (More, Filters, the lead list, one lead) ----------
const PANELS = ['routePanel', 'leadPanel']; // half-height, with the map still usable above them
const sheetsOpen = () => ['moreSheet', 'filterSheet', 'listSheet', ...PANELS].map($).filter(x => !x.hidden);
const onSheetClose = {}; // sheet id -> what to do after it closes
function openSheet(id) {
  const el = $(id); if (!PANELS.includes(id)) closeSheets();
  el.hidden = false; el.style.height = ''; el.querySelector('.sbody').scrollTop = 0;
  $('scrim').hidden = !sheetsOpen().some(x => !PANELS.includes(x.id));
  el.focus({ preventScroll: true }); syncBack();
}
function closeSheet(id) {
  const el = $(id); if (el.hidden) return;
  if (el.contains(document.activeElement)) document.activeElement.blur();
  el.hidden = true;
  $('scrim').hidden = !sheetsOpen().some(x => !PANELS.includes(x.id));
  onSheetClose[id]?.(); syncBack();
}
function closeSheets() { sheetsOpen().reverse().forEach(x => closeSheet(x.id)); }
// Pull the top of a sheet down to close it. The lead panel also pulls up to nearly full screen.
function dragSheet(el) {
  const head = el.querySelector('.shead'); let y0 = 0, h0 = 0, t0 = 0, on = false;
  head.addEventListener('pointerdown', e => {
    if (e.target.closest('button') || (e.pointerType === 'mouse' && e.button)) return;
    on = true; y0 = e.clientY; h0 = el.offsetHeight; t0 = Date.now(); el.classList.add('drag');
    try { head.setPointerCapture(e.pointerId); } catch {}
  });
  head.addEventListener('pointermove', e => {
    if (!on) return; const dy = e.clientY - y0;
    if (PANELS.includes(el.id)) el.style.height = Math.max(120, Math.min(window.innerHeight * .94, h0 - dy)) + 'px';
    else el.style.transform = `translateY(${Math.max(0, dy)}px)`;
  });
  const end = e => {
    if (!on) return; on = false; el.classList.remove('drag'); el.style.transform = '';
    const dy = e.type === 'pointercancel' ? 0 : e.clientY - y0, fast = Math.abs(dy) > 40 && Date.now() - t0 < 300;
    if (PANELS.includes(el.id)) {
      el.style.height = ''; const half = el.classList.contains('half');
      const full = () => { el.classList.remove('half'); if (el.id === 'leadPanel' && $('lpDetails')?.hidden) $('lpMore').click(); }; // pulled up: show the rest too
      if (Math.abs(dy) < 6) { if (e.type !== 'pointercancel') { if (half) full(); else el.classList.add('half'); } } // a plain tap on the top switches the size
      else if (dy < -40) full();
      else if (dy > 40) { if (half || dy > window.innerHeight * .5) closeSheet(el.id); else el.classList.add('half'); }
    } else if (dy > 110 || (fast && dy > 0)) closeSheet(el.id);
  };
  head.addEventListener('pointerup', end); head.addEventListener('pointercancel', end);
}
// The phone's Back button closes what's open instead of leaving the app.
const findCard = () => document.querySelector('.fnd-view') || document.querySelector('.fnd-ov'); // full-screen cards from finds.js
new MutationObserver(() => syncBack()).observe(document.body, { childList: true });
let backEntry = false, backSkip = false, backTimer = 0;
function syncBack() {
  clearTimeout(backTimer);
  backTimer = setTimeout(() => {
    const open = !$('dlg').hidden || sheetsOpen().length > 0 || !!findCard();
    if (open && !backEntry) { history.pushState({ digmap: 1 }, ''); backEntry = true; }
    else if (!open && backEntry) { backEntry = false; backSkip = true; history.back(); }
  }, 80);
}
window.addEventListener('popstate', () => {
  if (backSkip) { backSkip = false; return; }
  if (!backEntry) return;
  backEntry = false;
  const fc = findCard();
  if (fc) { if (fc._done) fc._done(); else fc.remove(); }
  else if (!$('dlg').hidden) {
    if (dlgLock) $('tb')?.click();
    else {
      const bs = [...$('dlgBody').querySelectorAll('.row button')].reverse().find(b => /^(cancel|later|close|skip|back|ok|got it|not now|done)$/i.test(b.textContent.trim()));
      if (bs) bs.click(); else close();
    }
  } else { const top = sheetsOpen().pop(); if (top) closeSheet(top.id); }
  syncBack();
});
document.addEventListener('keydown', e => { if (e.key === 'Escape' && $('dlg').hidden) { const top = sheetsOpen().pop(); if (top) closeSheet(top.id); } });

// ---------- the three looks ----------
const LOOKS = [
  { id: 'daylight', name: 'Daylight', say: 'Light, for bright sun', bg: '#ffffff', b: '#ffc421', bar: '#ffffff' },
  { id: 'journal', name: 'Field journal', say: 'Dark green and brass', bg: '#1f2e23', b: '#e8c15a', bar: '#1d2a1f' },
  { id: 'gps', name: 'GPS app', say: 'All map, see-through', bg: 'linear-gradient(135deg,#4d6b3c,#8a7a4b 60%,#3f5f7a)', b: '#ffb81c', bar: '#0d1217' }
];
const curLook = () => { const k = LS.get('look', ''); return LOOKS.some(l => l.id === k) ? k : 'journal'; };
function setLook(id, save) {
  LOOKS.forEach(l => document.body.classList.toggle('look-' + l.id, l.id === id));
  document.querySelector('meta[name="theme-color"]').content = LOOKS.find(l => l.id === id).bar;
  if (save) { LS.set('look', id); logEvent('look', { look: id }); }
  document.querySelectorAll('[data-look]').forEach(b => { b.classList.toggle('on', b.dataset.look === id); b.setAttribute('aria-pressed', b.dataset.look === id); });
}
function drawLooks(root) {
  root.querySelectorAll('[data-looks]').forEach(box => {
    box.className = 'looks';
    box.innerHTML = LOOKS.map(l => `<button data-look="${l.id}" title="${esc(l.say)}"><i style="background:${l.bg};--b:${l.b}"></i>${esc(l.name)}</button>`).join('');
    box.querySelectorAll('[data-look]').forEach(b => b.onclick = () => setLook(b.dataset.look, true));
  });
  setLook(curLook());
}

// ---------- checklists (Android) ----------
const FIRST_STEPS = [
  'Install <b>Organic Maps</b> from the Play Store. It is a separate free app (not part of Dig Map) that records your path while the phone is in your pocket.',
  'Open Organic Maps once. When it asks about location, choose <b>Allow</b>.',
  'Let Organic Maps use location all the time: open phone <b>Settings</b>, tap <b>Apps</b>, tap <b>Organic Maps</b>, tap <b>Permissions</b>, tap <b>Location</b>, choose <b>Allow all the time</b>.',
  'Stop the phone from pausing it to save battery. In the same Organic Maps page in Settings, tap <b>Battery</b> (Samsung: <b>Battery</b>, then <b>Unrestricted</b>. Pixel: <b>App battery usage</b>, then <b>Unrestricted</b>).',
  'Back in this app, tap the three dots in the top corner of Chrome and choose <b>Add to Home screen</b>, so Dig Map has its own icon.'
];
const START_STEPS = [
  'Tap <b>More</b> and pick the place you are hunting (or tap <b>New place</b>). Its name then shows at the top of the screen.',
  'Leave Dig Map and open <b>Organic Maps</b>.',
  'In Organic Maps, tap the <b>three bars</b> at the bottom of the screen.',
  'Tap <b>Record track</b>. A little record button shows at the top right of the screen. That means it is recording where you walk.',
  'Lock your phone and put it in your pocket. It keeps recording.',
  'When you dig something, open Dig Map and tap the big <b>Dug it</b> button. To leave a note for everyone, like "weird signal here", tap <b>Note</b>.'
];
const END_STEPS = [
  'Open <b>Organic Maps</b>. Tap the little <b>record button</b> at the top right of the screen to stop recording.',
  'It asks <b>Delete</b> or <b>Save</b> at the bottom. Tap <b>Save</b>.',
  'Near the top you see the date and time of your walk. Next to it, tap the <b>share</b> button.',
  'Tap <b>Share track</b>, then tap <b>Export GPX</b>. The file saves to your phone by itself.',
  'Come back to Dig Map, tap <b>More</b>, then tap <b>Upload Organic Maps</b>. Your files open, and today\'s walk is the <b>first file at the very top</b> (its name ends in .gpx). Tap it.',
  'Check the map: your walk shows as a colored line, and a message says it was added.',
  'Next, a quick ground report: a few taps about how the ground was today.'
];
function checklist(title, steps, done) {
  dialog(`<h2>${esc(title)}</h2>${steps.map((s, i) => `<label class="step"><input type="checkbox" data-i="${i}"><span>${s}</span></label>`).join('')}
    <div class="row"><button id="ckLater">Later</button><button id="ckDone" class="brass" disabled>All done</button></div>`, b => {
    const boxes = [...b.querySelectorAll('input[type=checkbox]')];
    boxes.forEach(x => x.onchange = () => { $('ckDone').disabled = !boxes.every(y => y.checked); });
    $('ckLater').onclick = close;
    $('ckDone').onclick = () => { close(); done?.(); };
  });
}
const HUNT_KINDS = ['Coins and modern stuff', 'Civil War relics', 'Old-timey stuff (bottles, trash pits)'];
function firstRun(force) {
  if (!force && LS.get('tourDone', false)) return;
  const cur = LS.get('me', null) || {};
  const screens = [
    () => `<h2>Welcome to Dig Map</h2>
      <p>Dig Map does two things:</p>
      <p><b>Hunting:</b> one shared map where everyone in the family sees where each of you walked and what you dug.</p>
      <p><b>Research:</b> a list of likely Civil War camps and old places to hunt, each with the old letter or report it came from.</p>
      <p>Setting it up takes about 10 minutes. You will need:</p>
      <p>1. A <b>tape measure</b> and your <b>detector</b>.<br>2. Wi-Fi or signal, to download one free app.</p>`,
    () => `<h2>Who are you?</h2><p>Tap your name.</p>
      <div class="grid2">${FAMILY.map(f => `<button data-who="${f.id}"${cur.id === f.id ? ' class="brass"' : ''}>${esc(f.name)}</button>`).join('')}</div>
      <label class="field" style="margin-top:14px"><span>Your color on the map</span><select id="cl">${COLORS.map((c, i) => `<option value="${c}"${cur.color === c ? ' selected' : ''}>${COLOR_NAMES[i]}</option>`).join('')}</select></label>`,
    () => `<h2>Measure your swing</h2>
      <p>The map colors in the ground you have covered, so it needs to know how wide you sweep.</p>
      <p>1. Hold your detector and swing it the way you normally do.<br>2. Have someone measure, with the tape, from the far left edge of the coil to the far right edge.</p>
      <label class="field"><span>Your swing, in inches</span><input id="sw" type="number" inputmode="numeric" min="6" max="120" value="${esc(cur.swingIn || '')}" placeholder="for example 36"></label>`,
    () => `<h2>What do you like to hunt for?</h2><p>Pick any that fit. You can change this later.</p>
      ${HUNT_KINDS.map(k => `<label class="step"><input type="checkbox" data-kind="${esc(k)}"${(cur.kinds || []).includes(k) ? ' checked' : ''}><span>${esc(k)}</span></label>`).join('')}`,
    () => `<h2>Get the free tracking app</h2>
      <p>Organic Maps records where you walk while your phone is locked in your pocket. Dig Map then draws it on the shared map. Tick each step when it's done.</p>
      ${FIRST_STEPS.slice(0, 4).map((t, i) => `<label class="step"><input type="checkbox" class="must"><span>${t}</span></label>`).join('')}
      <p><a href="https://play.google.com/store/apps/details?id=app.organicmaps" target="_blank" rel="noopener" style="color:var(--brass)">Open Organic Maps in the Play Store</a></p>`,
    () => { showTab('hunt'); return `<h2>The Hunting tab</h2>
      <p><b>The map</b> fills the screen. The blue dot is you. Each person's path shows in their color, and orange shading marks gaps in the ground you walked that nobody's swing covered.</p>
      <p><b>Dug it</b>, the big button at the bottom: tap it when you dig something and pick what it was. On a real find you'll get a Nice find screen, where you can add a photo. Today's finds add up in a strip at the top.</p>
      <p><b>Note</b>, to its left: leaves a note pinned to the spot you're standing on, like "weird signal here" or "neighbor's dog, stay clear". Everyone sees it on the map, now and on later trips.</p>
      <p><b>More</b>, to its right, holds everything else:</p>
      <p>&bull; Pick the place you're hunting. Its name shows at the top of the screen, and you can tap it there to change it.<br>
      &bull; <b>Start a hunt</b> and <b>End the hunt:</b> short checklists so recording is on and the path gets saved.<br>
      &bull; <b>Upload Organic Maps:</b> adds your walked path after the hunt. <b>Organic Maps help</b> has the steps.<br>
      &bull; <b>Past hunts near me</b> and <b>Add past finds</b>.<br>
      &bull; <b>Add confirmed sites:</b> paste a whole list of GPS spots with notes. They show as green check marks.<br>
      &bull; <b>Guess a route:</b> pick two confirmed sites, and it draws the ways troops may have gone between them.<br>
      &bull; <b>Save this area for no signal:</b> do this at home before you go somewhere without signal.</p>`; },
    () => { showTab('research'); return `<h2>The Research tab</h2>
      <p>These are places where soldiers camped, marched, fought or ran off in a hurry.</p>
      <p><b>The map</b> shows hotspots: the redder, the more and better leads. Pinch to zoom in and the single leads appear as dots. Tap a dot to read about it. Tap a red spot to list the leads around it.</p>
      <p>When you tap a lead, a panel slides up with <b>Navigate here</b>. Tap <b>More about this lead</b> for the old letter or report it came from, and to mark it asked, hunted or skip. Pull the panel down to put it away.</p>
      <p><b>Near me</b> shows the closest leads. <b>List</b> shows them as a list. <b>Filters</b> narrows them by state, stars or a word.</p>
      <p><b>Stars</b> show how sure we are of the spot: 5 stars is a named farm or mill, 1 or 2 stars is a long shot. 3 stars or fewer is marked Verify this one yourself.</p>`; },
    () => `<h2>Pick how it looks</h2><p>Tap each one to try it. You can change it later under <b>Help</b> or <b>More</b>.</p><div data-looks></div>
      <p class="muted">Daylight is the easiest to read in bright sun.</p>`,
    () => { showTab('hunt'); return `<h2>Last step: put Dig Map on your home screen</h2>
      <label class="step"><input type="checkbox" class="must"><span>${FIRST_STEPS[4]}</span></label>
      <p>That's it. You can see this tour again any time with the <b>Help</b> button at the top.</p>`; }
  ];
  let i = 0;
  const show = () => {
    dialog(`${screens[i]()}<p class="muted">Step ${i + 1} of ${screens.length}</p>
      <div class="row">${i ? '<button id="tb">Back</button>' : ''}<button id="tn" class="brass">${i === screens.length - 1 ? 'Finish' : 'Next'}</button></div>`, b => {
      drawLooks(b); const must = [...b.querySelectorAll('.must')];
      const upd = () => { $('tn').disabled = must.some(x => !x.checked); };
      must.forEach(x => x.onchange = upd); upd();
      if (i) $('tb').onclick = () => { i--; show(); };
      b.querySelectorAll('[data-who]').forEach(x => x.onclick = () => {
        const pr = profile(x.dataset.who); Object.assign(cur, { id: pr.id, name: pr.name, color: pr.color, swingIn: pr.swingIn || cur.swingIn, kinds: pr.kinds || cur.kinds });
        b.querySelectorAll('[data-who]').forEach(y => y.classList.toggle('brass', y === x)); $('cl').value = cur.color;
      });
      $('tn').onclick = () => {
        if (b.querySelector('[data-who]')) { if (!cur.id || !FAMILY.some(f => f.id === cur.id)) { toast('Tap your name first.'); return; } cur.color = $('cl').value; }
        if ($('sw')) { const w = +$('sw').value; if (!(w >= 6 && w <= 120)) { $('sw').focus(); toast('Enter your swing in inches, for example 36.'); return; } cur.swingIn = w; }
        const kinds = [...b.querySelectorAll('[data-kind]')]; if (kinds.length) cur.kinds = kinds.filter(k => k.checked).map(k => k.dataset.kind);
        if (i === screens.length - 1) {
          LS.set('me', cur); LS.set('tourDone', true); LS.set('newLayoutSeen', true); put('people', cur.id, cur);
          me = cur; logEvent('tour_done', { kinds: cur.kinds, swingIn: cur.swingIn }); close(); $('who').textContent = cur.name; toast('All set'); return;
        }
        i++; show();
      };
    }, { lock: true });
  };
  show();
}

// Shown once to people who already knew the old layout.
function whatsNew() {
  if (LS.get('newLayoutSeen', false)) return;
  LS.set('newLayoutSeen', true);
  dialog(`<h2>Dig Map has a new layout</h2>
    <p>The map now fills your screen. Everything you had is still here.</p>
    <p><b>Dug it</b> and <b>Note</b> are at the bottom of the map. <b>More</b>, next to them, has everything else, like Start a hunt and Upload Organic Maps.</p>
    <p><b>Hunting</b> and <b>Research</b> are at the very bottom.</p>
    <p><b>Pick how it looks.</b> Tap each one to try it. Daylight is the easiest to read in bright sun.</p><div data-looks></div>
    <div class="row"><button id="wnOk" class="brass">Got it</button></div>`, b => { drawLooks(b); $('wnOk').onclick = close; });
}

// ---------- map ----------
let map, layers = {}, here = null, leadCanvas = null;
// Popups must fit inside the map on a phone: cap their height so long ones scroll inside, and keep them clear of
// the zoom and layer buttons.
function popupFit() {
  const mapH = Math.max(300, $('map')?.clientHeight || window.innerHeight - 120);
  L.Popup.mergeOptions({ maxHeight: Math.max(150, Math.min(360, Math.round(mapH - 260))), maxWidth: Math.min(320, window.innerWidth - 90),
    autoPanPaddingTopLeft: L.point(62, 70), autoPanPaddingBottomRight: L.point(20, 110) });
}
popupFit(); window.addEventListener('resize', popupFit);
function initMap() {
  map = L.map('map', { zoomControl: true, maxZoom: 21 }).setView([36.2, -86.8], 8);
  map.attributionControl.setPrefix(false);
  new ResizeObserver(() => { popupFit(); map.invalidateSize({ pan: false }); }).observe($('map'));
  map.createPane('leads').style.zIndex = 390; // lead dots sit under paths, finds and notes
  leadCanvas = L.canvas({ pane: 'leads', padding: .3, tolerance: 8 });
  // Free, keyless map pictures. Default: USGS aerial photo + USGS road names + USGS creeks (public domain).
  // If the USGS photo pictures don't arrive, switch to Esri's aerial photo and labels automatically.
  const U = n => `https://basemap.nationalmap.gov/arcgis/rest/services/${n}/MapServer/tile/{z}/{y}/{x}`;
  const E = n => `https://server.arcgisonline.com/ArcGIS/rest/services/${n}/MapServer/tile/{z}/{y}/{x}`;
  const usgsPhoto = L.tileLayer(U('USGSImageryOnly'), { maxNativeZoom: 16, maxZoom: 21, attribution: 'USGS The National Map, USDA NAIP' });
  const usgsRoads = exportLayer('https://carto.nationalmap.gov/arcgis/rest/services/transportation/MapServer', 'USGS roads');
  const usgsNames = exportLayer('https://carto.nationalmap.gov/arcgis/rest/services/geonames/MapServer', 'USGS place names');
  const water = L.tileLayer(U('USGSHydroCached'), { maxNativeZoom: 16, maxZoom: 21, opacity: .8 });
  const topo = L.tileLayer(U('USGSTopo'), { maxNativeZoom: 16, maxZoom: 21, attribution: 'USGS The National Map' });
  const esriPhoto = L.tileLayer(E('World_Imagery'), { maxNativeZoom: 19, maxZoom: 21, attribution: 'Esri, Maxar, Earthstar Geographics' });
  const esriRoads = L.tileLayer(E('Reference/World_Transportation'), { maxNativeZoom: 19, maxZoom: 21 });
  const esriNames = L.tileLayer(E('Reference/World_Boundaries_and_Places'), { maxNativeZoom: 19, maxZoom: 21 });
  // USGS aerial pictures stop at zoom 16 and get blurry when stretched; past that, Esri's sharper aerial takes over.
  const sharpPhoto = L.tileLayer(E('World_Imagery'), { minZoom: 17, maxNativeZoom: 19, maxZoom: 21, attribution: 'Esri, Maxar, Earthstar Geographics' });
  usgsPhoto.options.maxZoom = 16;
  const photoUSGS = L.layerGroup([usgsPhoto, sharpPhoto, usgsRoads, usgsNames]);
  const photoEsri = L.layerGroup([esriPhoto, esriRoads, esriNames]);
  photoUSGS.addTo(map); water.addTo(map);
  const ctl = L.control.layers({ 'Aerial photo with roads': photoUSGS, 'Aerial photo (backup source)': photoEsri, 'Map with road names': topo }, { 'Creeks and rivers': water }, { collapsed: true }).addTo(map);
  let ok = 0, bad = 0, switched = false;
  usgsPhoto.on('tileload', () => ok++);
  usgsPhoto.on('tileerror', () => { bad++; if (!switched && bad >= 3 && ok === 0) { switched = true; map.removeLayer(photoUSGS); photoEsri.addTo(map); toast('Using the backup map pictures'); } });
  setTimeout(() => { if (!switched && ok === 0 && map.hasLayer(photoUSGS)) { switched = true; map.removeLayer(photoUSGS); photoEsri.addTo(map); } }, 8000);
  let eok = 0; esriPhoto.on('tileload', () => eok++);
  setTimeout(() => { if (switched && eok === 0) toast('Map pictures are not loading. Check your signal, then reload.'); }, 16000);
  layers.gaps = L.layerGroup().addTo(map);
  layers.tracks = L.layerGroup().addTo(map);
  layers.finds = L.layerGroup().addTo(map);
  layers.notes = L.layerGroup().addTo(map);
  layers.leads = L.layerGroup().addTo(map);
  layers.past = L.layerGroup().addTo(map);
  layers.me = L.layerGroup().addTo(map);
  map.on('zoomend', () => drawHunt());
  map.on('click', huntMapClick);
  map.on('popupopen', e => {
    const pb = e.popup.getElement()?.querySelector('[data-delpast]');
    if (pb) pb.onclick = async () => { const id = pb.dataset.delpast, f = store.data.finds[id]; if (!f || !confirm('Remove this past find for everyone?')) return; await del('finds', id); logEvent('past_find_removed', { cat: f.cat, year: f.year }); map.closePopup(); toast('Past find removed'); };
    const b = e.popup.getElement()?.querySelector('[data-delnote]'); if (!b) return;
    b.onclick = async () => { const id = b.dataset.delnote, n = store.data.notes[id]; if (!n || !confirm('Remove this note for everyone?')) return; await del('notes', id); logEvent('note_removed', { text: n.text }); map.closePopup(); toast('Note removed'); };
  });
  if ('geolocation' in navigator) {
    navigator.geolocation.watchPosition(p => {
      here = { lat: p.coords.latitude, lon: p.coords.longitude, acc: p.coords.accuracy };
      layers.me.clearLayers();
      L.circle([here.lat, here.lon], { radius: here.acc, color: '#4fc3f7', weight: 1, fillOpacity: .12 }).addTo(layers.me);
      L.circleMarker([here.lat, here.lon], { radius: 8, color: '#fff', weight: 3, fillColor: '#2196f3', fillOpacity: 1 }).addTo(layers.me).bindTooltip('You are here');
      if (!map._centeredOnMe) { map.setView([here.lat, here.lon], 17); map._centeredOnMe = true; }
    }, () => {}, { enableHighAccuracy: true, maximumAge: 5000 });
  }
}
// ArcGIS dynamic map service drawn as see-through tiles (used for USGS road and place names)
function exportLayer(url, attribution) {
  const T = L.TileLayer.extend({
    getTileUrl(c) {
      const n = 2 ** c.z, size = 40075016.68557849 / n, o = 20037508.342789244;
      const x0 = -o + c.x * size, y1 = o - c.y * size;
      return `${url}/export?bbox=${x0},${y1 - size},${x0 + size},${y1}&bboxSR=3857&imageSR=3857&size=256,256&format=png32&transparent=true&f=image`;
    }
  });
  return new T('', { maxZoom: 21, minZoom: 10, attribution });
}
// meters per screen pixel at a latitude and zoom
const mpp = (lat, z) => 156543.03392 * Math.cos(lat * Math.PI / 180) / 2 ** z;

// ---------- geometry ----------
const R = 6371000;
function dist(a, b) { const p = Math.PI / 180, dl = (b[0] - a[0]) * p, dn = (b[1] - a[1]) * p; const x = Math.sin(dl / 2) ** 2 + Math.cos(a[0] * p) * Math.cos(b[0] * p) * Math.sin(dn / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(x)); }
// Smooth GPS wobble: drop jumps faster than a walk, then average each point with its neighbors, then thin to ~2 m spacing.
function smooth(pts) {
  const out = [];
  for (const p of pts) {
    const last = out[out.length - 1];
    if (last && p[2] && last[2]) { const dt = (p[2] - last[2]) / 1000; if (dt > 0 && dist(last, p) / dt > 3) continue; }
    out.push(p);
  }
  const avg = out.map((p, i) => { const a = out[Math.max(0, i - 2)], b = out[Math.min(out.length - 1, i + 2)], c = out[Math.max(0, i - 1)], d = out[Math.min(out.length - 1, i + 1)]; return [(a[0] + b[0] + c[0] + d[0] + p[0]) / 5, (a[1] + b[1] + c[1] + d[1] + p[1]) / 5, p[2] || 0]; });
  const thin = [];
  for (const p of avg) if (!thin.length || dist(thin[thin.length - 1], p) >= 2) thin.push(p);
  return thin;
}
// grid of cells inside the area people walked, marking cells nobody's swing covered
function gapCells(tracks) {
  const pts = tracks.flatMap(t => t.pts);
  if (pts.length < 10) return [];
  const lat0 = pts[0][0], kx = Math.cos(lat0 * Math.PI / 180) * 111320, ky = 110540;
  const xy = p => [(p[1] - pts[0][1]) * kx, (p[0] - lat0) * ky];
  const P = pts.map(xy);
  const hull = convexHull(P);
  if (hull.length < 3) return [];
  const xs = hull.map(h => h[0]), ys = hull.map(h => h[1]);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  const area = (maxX - minX) * (maxY - minY);
  const cell = Math.max(3, Math.sqrt(area / 6000));
  // bucket track segments for quick lookups
  const B = 20, buckets = new Map(), key = (x, y) => Math.floor(x / B) + ',' + Math.floor(y / B);
  for (const t of tracks) {
    const half = (t.swingIn || 36) * 0.0254 / 2, s = t.pts.map(xy);
    for (let i = 1; i < s.length; i++) {
      const a = s[i - 1], b = s[i], seg = [a, b, half];
      for (let x = Math.min(a[0], b[0]) - half; x <= Math.max(a[0], b[0]) + half + B; x += B)
        for (let y = Math.min(a[1], b[1]) - half; y <= Math.max(a[1], b[1]) + half + B; y += B) {
          const k = key(x, y); if (!buckets.has(k)) buckets.set(k, []); buckets.get(k).push(seg);
        }
    }
  }
  const out = [];
  for (let x = minX; x < maxX; x += cell) for (let y = minY; y < maxY; y += cell) {
    const c = [x + cell / 2, y + cell / 2];
    if (!inPoly(c, hull)) continue;
    const segs = buckets.get(key(c[0], c[1])) || [];
    if (segs.some(([a, b, h]) => segDist(c, a, b) <= h + cell / 2)) continue;
    out.push([[lat0 + y / ky, pts[0][1] + x / kx], [lat0 + (y + cell) / ky, pts[0][1] + (x + cell) / kx]]);
  }
  return out;
}
function segDist(p, a, b) { const dx = b[0] - a[0], dy = b[1] - a[1], l = dx * dx + dy * dy; let t = l ? ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l : 0; t = Math.max(0, Math.min(1, t)); return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy); }
function convexHull(P) { const p = [...P].sort((a, b) => a[0] - b[0] || a[1] - b[1]); const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]); const lo = [], up = []; for (const q of p) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); } for (const q of p.reverse()) { while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop(); up.push(q); } return lo.slice(0, -1).concat(up.slice(0, -1)); }
function inPoly(p, poly) { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const a = poly[i], b = poly[j]; if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < (b[0] - a[0]) * (p[1] - a[1]) / (b[1] - a[1]) + a[0]) c = !c; } return c; }

// ---------- places ----------
function currentPlace() { return LS.get('place', ''); }
function placeOptions() {
  const sel = $('prop'), cur = currentPlace();
  const places = Object.entries(store.data.places).sort((a, b) => (a[1].name || '').localeCompare(b[1].name || ''));
  sel.innerHTML = `<option value="">Pick a place</option>` + places.map(([id, p]) => `<option value="${esc(id)}"${id === cur ? ' selected' : ''}>${esc(p.name)}</option>`).join('');
  $('placeChip').textContent = store.data.places[cur]?.name || 'Pick a place';
}
function newPlace(cb) {
  dialog(`<h2>New place</h2>
    <label class="field"><span>Name it (for example "Johnson farm, back field")</span><input id="pn" type="text"></label>
    <div class="row"><button id="pc">Cancel</button><button id="ps" class="brass">Save</button></div>`, () => {
    $('pc').onclick = close;
    $('ps').onclick = async () => {
      const name = $('pn').value.trim(); if (!name) return;
      const id = uid(); const c = here ? [here.lat, here.lon] : (map ? [map.getCenter().lat, map.getCenter().lng] : null);
      await put('places', id, { name, center: c, created: Date.now(), status: 'hunted', notes: '', settings: [] });
      LS.set('place', id); logEvent('new_place', { name }); close(); placeOptions(); cb?.();
    };
  });
}

// ---------- dug target ----------
function dug() {
  const place = currentPlace();
  if (!place) { newPlace(dug); return; }
  const pos = here ? { lat: here.lat, lon: here.lon, acc: Math.round(here.acc) } : null;
  if (!pos) { toast('Waiting for GPS. Step outside and try again in a moment.'); return; }
  dialog(`<h2>What did you dig?</h2><div class="grid2">${CATS.map(c => `<button data-c="${esc(c)}">${esc(c)}</button>`).join('')}</div>
    <details style="margin-top:12px"><summary>Add more (optional)</summary>
      <label class="field"><span>Metal</span><select id="dm"><option value="">Not sure</option>${METALS.map(m => `<option>${m}</option>`).join('')}</select></label>
      <label class="field"><span>Depth in inches</span><input id="dd" type="number" inputmode="numeric"></label>
      <label class="field"><span>Note</span><input id="dn" type="text"></label>
    </details><div id="dugExtra"></div><div class="row"><button id="dc">Cancel</button></div>`, b => {
    $('dc').onclick = close; emit('dug-dialog', { body: b });
    b.querySelectorAll('[data-c]').forEach(btn => btn.onclick = async () => {
      const cat = btn.dataset.c;
      const f = { place, cat, metal: $('dm').value || CAT_METAL[cat] || '', depth: +$('dd').value || null, note: $('dn').value.trim(), lat: pos.lat, lon: pos.lon, acc: pos.acc, at: Date.now(), by: me?.id || '', byName: me?.name || '', source: 'app' };
      try { await window.DigMapHooks.beforeSaveFind?.(f); } catch (e) { console.warn(e); }
      const id = uid(); await put('finds', id, f); logEvent('dug', { cat, metal: f.metal, lat: f.lat, lon: f.lon }); close();
      if (window.DigMapHooks.findSaved) emit('find-saved', { id, find: f }); else { toast(cat + ' saved'); emit('find-saved', { id, find: f }); }
    });
  });
}

function alertBox(title, html) { dialog(`<h2>${esc(title)}</h2><p>${html}</p><div class="row"><button id="abOk" class="brass">OK</button></div>`, () => { $('abOk').onclick = close; }); }

// ---------- Organic Maps help ----------
const OM_STORE = 'https://play.google.com/store/apps/details?id=app.organicmaps';
function organicHelp() {
  dialog(`<h2>Organic Maps</h2>
    <p><b>Organic Maps is a separate free app</b>, not part of Dig Map. It records where you walk, even with the phone locked in your pocket and no signal. After the hunt you send that path to Dig Map.</p>
    <p><a class="btnlink brass" href="${OM_STORE}" target="_blank" rel="noopener">Get Organic Maps from the Play Store</a></p>
    <p><b>Set it up once</b></p><ol>${FIRST_STEPS.slice(1, 4).map(s => `<li>${s}</li>`).join('')}</ol>
    <p><b>At the start of a hunt</b></p><ol>${START_STEPS.slice(1, 5).map(s => `<li>${s}</li>`).join('')}</ol>
    <p><b>At the end of the hunt</b></p><ol>${END_STEPS.slice(0, 6).map(s => `<li>${s}</li>`).join('')}</ol>
    <div class="row"><button id="omClose" class="brass">Got it</button></div>`, () => { $('omClose').onclick = close; });
}

// ---------- field notes (a pin with a comment) ----------
function dropNote() {
  const place = currentPlace();
  if (!place) { newPlace(dropNote); return; }
  const pos = here ? { lat: here.lat, lon: here.lon, acc: Math.round(here.acc) } : null;
  if (!pos) { toast('Waiting for GPS. Step outside and try again in a moment.'); return; }
  dialog(`<h2>Drop a note here</h2>
    <p class="muted">It's pinned to the spot you're standing on. Everyone sees it on the map.</p>
    <label class="field"><textarea id="nt" rows="3" placeholder="Weird signal here. Neighbor's dog, stay clear. Come back with the bigger coil."></textarea></label>
    <div class="row"><button id="ns" class="brass">Save note</button><button id="nc">Cancel</button></div>`, () => {
    $('nc').onclick = close; setTimeout(() => $('nt')?.focus(), 50);
    $('ns').onclick = async () => {
      const text = $('nt').value.trim();
      if (!text) { toast('Type a few words first'); return; }
      const n = { place, text, lat: pos.lat, lon: pos.lon, acc: pos.acc, at: Date.now(), by: me?.id || '', byName: me?.name || '' };
      await put('notes', uid(), n); logEvent('note', { text, lat: n.lat, lon: n.lon }); close(); toast('Note saved');
    };
  });
}
function noteIcon(color) {
  return L.divIcon({ className: '', iconSize: [28, 28], iconAnchor: [6, 26], popupAnchor: [8, -24],
    html: `<div class="notepin" style="background:${esc(color)}">✎</div>` });
}

// ---------- past finds (the family's earlier years of digging) ----------
// Saved to the family's private database (collection 'finds', with past: true and no place), never to the public repo.
// Each past find is marked held back or not at entry (about one in three held back), so the blind test can keep the
// held-back third out of the model and check its guesses against them. A find close to a confirmed site gets that site's mark (sites.js).
const THIS_YEAR = new Date().getFullYear();
function pastFind(lat, lon, o) {
  return { past: true, place: '', lat: +lat.toFixed(6), lon: +lon.toFixed(6), acc: null, year: o.year || null, cat: o.cat || 'Other',
    metal: CAT_METAL[o.cat] || '', note: o.note || '', where: o.where || '', foundBy: o.foundBy || '', at: Date.now(),
    by: me?.id || '', byName: me?.name || '', holdout: window.DigMapHooks.heldNear?.(lat, lon) ?? Math.random() < 1 / 3, source: o.source };
}
function yearOptions(sel) {
  let h = `<option value="">Not sure</option>`;
  for (let y = THIS_YEAR; y >= 1970; y--) h += `<option${y === sel ? ' selected' : ''}>${y}</option>`;
  return h;
}
function whoOptions(sel) { return `<option value="">Not sure</option>` + FAMILY.map(f => `<option value="${f.id}"${f.id === sel ? ' selected' : ''}>${esc(f.name)}</option>`).join(''); }
function pastMenu() {
  dialog(`<h2>Add past finds</h2>
    <p>Finds from earlier years help the map learn where camps really were. Only the family sees them.</p>
    <div class="row"><button id="pfPin" class="brass">Drop pins on the map</button></div>
    <p class="muted">Tap the map where something was found, then pick the year and what it was.</p>
    <div class="row"><button id="pfList" class="brass">Paste or upload a list</button></div>
    <p class="muted">For a list kept in a notebook, spreadsheet or another app.</p>
    <div class="row"><button id="pfClose">Cancel</button></div>`, () => {
    $('pfClose').onclick = close; $('pfPin').onclick = () => { close(); pinMode(); }; $('pfList').onclick = pastList;
  });
}
let pinBanner = null, pinLast = { year: null, foundBy: null };
function pinMode() {
  if (!map) return;
  closeSheets(); showTab('hunt');
  endPinMode();
  pinBanner = document.createElement('div'); pinBanner.className = 'pinbanner';
  pinBanner.innerHTML = `<span>Tap the map where it was found</span><button id="pinStop" class="small">Done</button>`;
  $('map').appendChild(pinBanner);
  L.DomEvent.disableClickPropagation(pinBanner);
  $('pinStop').onclick = endPinMode;
  $('map').classList.add('picking');
  map.on('click', pinTap);
}
function endPinMode() { pinBanner?.remove(); pinBanner = null; map?.off('click', pinTap); $('map')?.classList.remove('picking'); }
function pinTap(e) { pinForm(e.latlng.lat, e.latlng.lng); }
function huntMapClick() { if (!pinBanner) closeSheet('leadPanel'); }
function pinForm(lat, lon) {
  endPinMode();
  const tmp = L.circleMarker([lat, lon], { radius: 9, color: '#111', weight: 2, fillColor: '#e8c15a', fillOpacity: 1 }).addTo(layers.finds);
  let cat = '';
  dialog(`<h2>What was found here?</h2>
    <div class="grid2">${CATS.map(c => `<button data-c="${esc(c)}">${esc(c)}</button>`).join('')}</div>
    <label class="field"><span>Year</span><select id="pfY">${yearOptions(pinLast.year)}</select></label>
    <label class="field"><span>Who found it</span><select id="pfW">${whoOptions(pinLast.foundBy ?? me?.id)}</select></label>
    <label class="field"><span>Note (optional)</span><input id="pfN" type="text" placeholder="Eagle button, 8 inches, by the spring"></label>
    <div class="row"><button id="pfS" class="brass">Save and add another</button><button id="pfS1">Save</button><button id="pfC">Cancel</button></div>`, b => {
    b.querySelectorAll('[data-c]').forEach(btn => btn.onclick = () => { cat = btn.dataset.c; b.querySelectorAll('[data-c]').forEach(x => x.classList.toggle('on', x === btn)); });
    const save = async again => {
      if (!cat) { toast('Tap what it was first'); return; }
      const year = +$('pfY').value || null, foundBy = $('pfW').value;
      pinLast = { year, foundBy };
      const f = pastFind(lat, lon, { year, cat, note: $('pfN').value.trim(), foundBy, source: 'past pin' });
      await put('finds', uid(), f); logEvent('past_find', { cat, year, lat: f.lat, lon: f.lon });
      tmp.remove(); close(); toast(cat + (year ? ' from ' + year : '') + ' saved');
      if (again) pinMode();
    };
    $('pfS').onclick = () => save(true); $('pfS1').onclick = () => save(false);
    $('pfC').onclick = () => { tmp.remove(); close(); };
  });
}

// List import: one find per line, or a CSV with a header row. Place names are looked up on OpenStreetMap.
const COORD_RE = /(-?\d{1,2}\.\d{3,})\s*[,;\s]\s*(-?\d{1,3}\.\d{3,})/;
const YEAR_RE = /\b(19[5-9]\d|20[0-4]\d)\b/;
function splitRow(line) {
  const sep = line.includes('\t') ? '\t' : ',';
  const out = []; let cur = '', q = false;
  for (const ch of line) {
    if (ch === '"') q = !q;
    else if (ch === sep && !q) { out.push(cur.trim()); cur = ''; }
    else cur += ch;
  }
  out.push(cur.trim()); return out;
}
function parsePastList(text) {
  const lines = text.split(/\r?\n/).map(s => s.trim()).filter(Boolean);
  if (!lines.length) return [];
  const head = splitRow(lines[0]).map(h => h.toLowerCase());
  const col = names => head.findIndex(h => names.some(n => h === n || h.startsWith(n)));
  const hc = { lat: col(['lat']), lon: col(['lon', 'lng', 'long']), year: col(['year', 'date', 'when']), where: col(['place', 'location', 'where', 'site', 'address']), what: col(['what', 'item', 'find', 'type', 'object', 'category']), note: col(['note', 'comment', 'description']), gps: col(['gps', 'coord']) };
  const hasHeader = Object.values(hc).filter(i => i >= 0).length >= 2 && !COORD_RE.test(lines[0]);
  const rows = [];
  for (const line of hasHeader ? lines.slice(1) : lines) {
    const r = { line, lat: null, lon: null, year: null, where: '', what: '', note: '' };
    if (hasHeader) {
      const c = splitRow(line), g = i => (i >= 0 ? c[i] || '' : '');
      const p = hc.lat >= 0 && hc.lon >= 0 ? { lat: parseFloat(g(hc.lat)), lon: parseFloat(g(hc.lon)) } : parseCoords(g(hc.gps));
      if (p && isFinite(p.lat) && isFinite(p.lon)) { r.lat = p.lat; r.lon = p.lon > 0 ? -p.lon : p.lon; }
      r.year = +(g(hc.year).match(YEAR_RE) || [])[1] || null;
      r.where = g(hc.where); r.what = g(hc.what); r.note = g(hc.note);
    } else {
      let rest = line;
      const m = rest.match(COORD_RE);
      if (m) { r.lat = +m[1]; r.lon = +m[2] > 0 ? -m[2] : +m[2]; rest = rest.replace(m[0], ' '); }
      else if (/[°]/.test(rest)) {
        const dm = rest.match(/\d[^A-Za-z]*?[NS]?[^A-Za-z]*?\d[^A-Za-z]*?[EW]?(?=\s|,|$)/);
        const p = parseCoords(dm ? dm[0] : '');
        if (p) { r.lat = p.lat; r.lon = p.lon; rest = rest.replace(dm[0], ' '); }
      }
      const y = rest.match(YEAR_RE); if (y) { r.year = +y[1]; rest = rest.replace(y[0], ' '); }
      const parts = splitRow(rest.replace(/\s{2,}/g, ' ')).filter(s => s && !/^[-–—:;.]+$/.test(s));
      if (r.lat == null) {
        r.where = parts.shift() || '';
        if (parts.length && /^(TN|KY|VA|WV|GA|AL|MS|NC|Tenn\.?|Tennessee|Kentucky|Virginia|West Virginia|Georgia|Alabama|Mississippi|North Carolina)$/i.test(parts[0])) r.where += ', ' + parts.shift();
      }
      r.what = parts.join(', ');
    }
    r.cat = catFromName(r.what + ' ' + r.note);
    if (r.lat != null && (Math.abs(r.lat) > 90 || Math.abs(r.lon) > 180)) { r.lat = r.lon = null; }
    rows.push(r);
  }
  return rows;
}
const geoCache = {};
async function lookupPlace(q) {
  if (geoCache[q] !== undefined) return geoCache[q];
  try {
    const u = 'https://nominatim.openstreetmap.org/search?format=json&limit=1&countrycodes=us&q=' + encodeURIComponent(q);
    const j = await (await fetch(u, { headers: { 'Accept-Language': 'en' } })).json();
    geoCache[q] = j[0] ? { lat: +j[0].lat, lon: +j[0].lon, name: j[0].display_name } : null;
  } catch { geoCache[q] = null; }
  return geoCache[q];
}
function pastList() {
  dialog(`<h2>Paste or upload a list</h2>
    <p>One find per line: where it was (GPS or a place name), the year, and what it was. For example:</p>
    <pre class="ex">36.5219, -87.3594, 2009, eagle button
Dover, TN, 2014, three minie balls
Cumberland Furnace, 1998, US plate</pre>
    <p class="muted">A spreadsheet works too: save it as CSV, or copy the columns and paste them here. For a notebook page, type the lines in, or send a photo to Mac.</p>
    <label class="field"><textarea id="plT" rows="7" placeholder="Paste your list here"></textarea></label>
    <label class="field"><span>Or pick a file (CSV or text)</span><input id="plF" type="file" accept=".csv,.txt,.tsv,text/csv,text/plain"></label>
    <label class="field"><span>Who found these</span><select id="plW">${whoOptions(me?.id)}</select></label>
    <div class="row"><button id="plGo" class="brass">Check the list</button><button id="plC">Cancel</button></div>`, () => {
    $('plC').onclick = close;
    $('plF').onchange = async e => { const f = e.target.files[0]; if (f) $('plT').value = await f.text(); };
    $('plGo').onclick = () => pastPreview($('plT').value, $('plW').value);
  });
}
async function pastPreview(text, foundBy) {
  const rows = parsePastList(text);
  if (!rows.length) { toast('Paste a list first'); return; }
  if (rows.length > 500) { toast('That is a lot. Please paste 500 lines or fewer at a time.'); return; }
  dialog(`<h2>Checking ${rows.length} line${rows.length === 1 ? '' : 's'}</h2><p id="plP">Looking up places…</p>`, null, { lock: true });
  const need = rows.filter(r => r.lat == null && r.where);
  for (let i = 0; i < need.length; i++) {
    const r = need[i];
    if ($('plP')) $('plP').textContent = `Looking up places: ${i + 1} of ${need.length}`;
    const cached = geoCache[r.where] !== undefined;
    const g = await lookupPlace(r.where);
    if (g) { r.lat = g.lat; r.lon = g.lon; r.matched = g.name; r.rough = true; }
    if (!cached && i < need.length - 1) await new Promise(res => setTimeout(res, 1100)); // OpenStreetMap asks for one lookup a second
  }
  const good = rows.filter(r => r.lat != null);
  const row = (r, i) => `<tr><td><input type="checkbox" data-i="${i}"${r.lat != null ? ' checked' : ' disabled'}></td>
    <td>${r.lat != null ? (r.rough ? `${esc(r.where)}<br><span class="muted">found as ${esc((r.matched || '').split(',').slice(0, 3).join(','))}; rough spot</span>` : `${r.lat.toFixed(5)}, ${r.lon.toFixed(5)}`) : `<span class="warn">Couldn't place: ${esc(r.where || r.line)}</span>`}</td>
    <td>${r.year || '?'}</td><td>${esc(r.cat)}${r.what && r.what.toLowerCase() !== r.cat.toLowerCase() ? '<br><span class="muted">' + esc(r.what) + '</span>' : ''}</td></tr>`;
  dialog(`<h2>Look these over</h2>
    <p>${good.length} of ${rows.length} placed on the map. Untick any that look wrong.${rows.length - good.length ? ' Lines that couldn\'t be placed can be added with GPS or a fuller place name, like "Yellow Creek, Dickson County, TN".' : ''}</p>
    <div class="tablewrap"><table class="plt"><tr><th></th><th>Where</th><th>Year</th><th>What</th></tr>${rows.map(row).join('')}</table></div>
    <div class="row"><button id="plSave" class="brass">Save the ticked finds</button><button id="plBack">Back</button></div>`, b => {
    $('plBack').onclick = () => { pastList(); $('plT').value = text; };
    $('plSave').onclick = async () => {
      const pick = [...b.querySelectorAll('input[data-i]:checked')].map(x => rows[+x.dataset.i]);
      if (!pick.length) { toast('Nothing ticked'); return; }
      for (const r of pick) {
        const f = pastFind(r.lat, r.lon, { year: r.year, cat: r.cat, note: [r.what, r.note].filter(Boolean).join('; '), where: r.where, foundBy, source: r.rough ? 'past list, place name' : 'past list, GPS' });
        if (r.rough) f.rough = true;
        await put('finds', uid(), f);
      }
      logEvent('past_import', { count: pick.length, placedByName: pick.filter(r => r.rough).length });
      close(); toast(pick.length + ' past find' + (pick.length === 1 ? '' : 's') + ' saved');
      $('showPast').checked = true; drawHunt();
      const pts = pick.map(r => [r.lat, r.lon]); if (pts.length) map.fitBounds(pts, { maxZoom: 15, padding: [30, 30] });
    };
  });
}
function pastIcon() { return L.divIcon({ className: '', iconSize: [16, 16], iconAnchor: [8, 8], popupAnchor: [0, -8], html: '<div class="pastpin"></div>' }); }

// ---------- Organic Maps upload ----------
function catFromName(n) {
  const s = (n || '').toLowerCase();
  const map = [['button', 'Button'], ['bullet', 'Bullet'], ['minie', 'Bullet'], ['ball', 'Bullet'], ['plate', 'Plate/buckle'], ['buckle', 'Plate/buckle'], ['coin', 'Coin'], ['penny', 'Coin'], ['quarter', 'Coin'], ['dime', 'Coin'], ['bottle', 'Bottle/glass'], ['glass', 'Bottle/glass'], ['iron', 'Big iron'], ['shell', 'Big iron'], ['trash', 'Trash'], ['relic', 'Relic']];
  for (const [k, v] of map) if (s.includes(k)) return v;
  return 'Other';
}
async function readFileAsGeo(file) {
  const name = file.name.toLowerCase();
  if (name.endsWith('.geojson') || name.endsWith('.json')) return JSON.parse(await file.text());
  let xmlText;
  if (name.endsWith('.kmz')) { const zip = await JSZip.loadAsync(file); const kml = Object.keys(zip.files).find(f => f.toLowerCase().endsWith('.kml')); xmlText = await zip.files[kml].async('string'); }
  else xmlText = await file.text();
  const dom = new DOMParser().parseFromString(xmlText, 'text/xml');
  return name.endsWith('.gpx') ? toGeoJSON.gpx(dom) : toGeoJSON.kml(dom);
}
async function upload(file) {
  const place = currentPlace();
  if (!place) { toast('Pick or add the place first.'); return; }
  if (!/\.(gpx|kmz|kml|geojson|json)$/i.test(file.name)) { alertBox('That isn\'t a walk from Organic Maps', `The file you picked (${file.name}) isn't a track. Tap <b>Upload Organic Maps</b> again and pick the file at the top whose name ends in <b>.gpx</b>.`); return; }
  let gj; try { gj = await readFileAsGeo(file); } catch (e) { alertBox('That file could not be read', 'Tap <b>Upload Organic Maps</b> again and pick the newest file ending in <b>.gpx</b>. If it still fails, in Organic Maps use <b>Share track</b>, then <b>Export GPX</b> again.'); return; }
  let nT = 0, nF = 0;
  for (const f of gj.features || []) {
    const g = f.geometry; if (!g) continue;
    const times = f.properties?.coordinateProperties?.times;
    if (g.type === 'LineString' || g.type === 'MultiLineString') {
      const lines = g.type === 'LineString' ? [g.coordinates] : g.coordinates;
      const tl = times && (Array.isArray(times[0]) ? times : [times]);
      for (const [li, line] of lines.entries()) {
        const raw = line.map((c, i) => [c[1], c[0], tl?.[li]?.[i] ? Date.parse(tl[li][i]) : 0]);
        const pts = smooth(raw);
        if (pts.length < 2) continue;
        // keep each saved track well under the database's 1 MB document limit
        for (let s = 0; s < pts.length; s += 15000) {
          const chunk = pts.slice(s, s + 15000).map(p => [+p[0].toFixed(6), +p[1].toFixed(6)]);
          await put('tracks', uid(), { place, by: me?.id || '', byName: me?.name || '', color: me?.color || COLORS[0], swingIn: me?.swingIn || 36, day: dayOf(raw[0][2] || Date.now()), at: raw[0][2] || Date.now(), flat: chunk.flat(), name: f.properties?.name || '' });
          nT++;
        }
      }
    } else if (g.type === 'Point') {
      const nm = f.properties?.name || '';
      await put('finds', uid(), { place, cat: catFromName(nm), metal: CAT_METAL[catFromName(nm)] || '', note: nm, lat: g.coordinates[1], lon: g.coordinates[0], acc: null, at: Date.parse(f.properties?.time || '') || Date.now(), by: me?.id || '', byName: me?.name || '', source: 'organic maps' });
      nF++;
    }
  }
  logEvent('upload', { paths: nT, finds: nF, file: file.name });
  if (!nT && !nF) { alertBox('No walk found in that file', 'That file has no path in it. In Organic Maps, make sure you tapped <b>Save</b> after stopping, then <b>Share track</b> and <b>Export GPX</b>, and pick that file.'); return; }
  const pname = store.data.places[place]?.name || 'this place';
  alertBox('Your walk is on the map', `Added ${nT ? 'your walk' + (nT > 1 ? ` (${nT} parts)` : '') : 'no walk'}${nF ? ` and ${nF} pin${nF === 1 ? '' : 's'}` : ''} to <b>${esc(pname)}</b>. Everyone in the family can see it now.`);
  const all = Object.values(store.data.tracks).filter(t => t.place === place).slice(-nT).flatMap(t => unflat(t.flat));
  if (all.length && map) map.fitBounds(all, { padding: [30, 30], maxZoom: 19 });
}
function dayOf(t) { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }

// ---------- draw hunting map ----------
const hidden = new Set(LS.get('hiddenHunts', []));
function placeTracks(place) { return Object.entries(store.data.tracks).filter(([, t]) => t.place === place).map(([id, t]) => ({ id, ...t, pts: unflat(t.flat) })); }
function unflat(a) { const o = []; for (let i = 0; i + 1 < (a || []).length; i += 2) o.push([a[i], a[i + 1]]); return o; }
function drawHunt() {
  if (!map) return;
  placeOptions();
  const place = currentPlace();
  layers.tracks.clearLayers(); layers.finds.clearLayers(); layers.past.clearLayers(); layers.notes.clearLayers(); layers.gaps.clearLayers();
  const z = map.getZoom();
  const tracks = placeTracks(place).filter(t => !hidden.has(t.day + '|' + t.by));
  for (const t of tracks) {
    const w = Math.max(2, (t.swingIn || 36) * 0.0254 / mpp(t.pts[0][0], z));
    L.polyline(t.pts, { color: t.color, weight: w, opacity: .55, lineCap: 'round', lineJoin: 'round' }).addTo(layers.tracks).bindTooltip(`${esc(t.byName)}, ${esc(t.day)}`);
  }
  if ($('showGaps').checked && tracks.length) {
    for (const b of gapCells(tracks)) L.rectangle(b, { stroke: false, fillColor: '#d95d39', fillOpacity: .28, interactive: false }).addTo(layers.gaps);
  }
  const finds = Object.values(store.data.finds).filter(f => f.place === place && !hidden.has(dayOf(f.at) + '|' + f.by));
  for (const f of finds) {
    const col = f.cat === 'Trash' ? '#9e9e9e' : f.cat === 'Big iron' ? '#8d6e63' : '#ffffff';
    const icon = window.DigMapHooks.findIcon?.(f, profile(f.by)?.color || '#ffffff');
    (icon ? L.marker([f.lat, f.lon], { icon }) : L.circleMarker([f.lat, f.lon], { radius: 7, color: '#111', weight: 2, fillColor: col, fillOpacity: 1 })).addTo(layers.finds)
      .bindPopup(`<b>${esc(f.cat)}</b><br>${esc(f.byName)}, ${esc(new Date(f.at).toLocaleString())}${f.metal ? '<br>Metal: ' + esc(f.metal) : ''}${f.depth ? '<br>Depth: ' + esc(f.depth) + ' in' : ''}${f.note ? '<br>' + esc(f.note) : ''}`);
  }
  if ($('showPast').checked) for (const [id, f] of Object.entries(store.data.finds).filter(([, f]) => f.past)) {
    L.marker([f.lat, f.lon], { icon: pastIcon() }).addTo(layers.past)
      .bindPopup(`<b>Past find: ${esc(f.cat)}</b>${f.year ? ', ' + esc(f.year) : ''}${f.foundBy ? '<br>Found by ' + esc(profile(f.foundBy)?.name || f.foundBy) : ''}${f.where ? '<br>' + esc(f.where) + (f.rough ? ' (rough spot from the place name)' : '') : ''}${f.note ? '<br>' + esc(f.note) : ''}<br><button class="small" data-delpast="${esc(id)}" style="margin-top:6px">Remove this past find</button>`);
  }
  const notes = Object.entries(store.data.notes).filter(([, n]) => n.place === place && !hidden.has(dayOf(n.at) + '|' + n.by));
  for (const [id, n] of notes) {
    const col = profile(n.by)?.color || '#e8c15a';
    L.marker([n.lat, n.lon], { icon: noteIcon(col) }).addTo(layers.notes)
      .bindPopup(`<b>Note</b><br>${esc(n.text)}<br><span class="muted">${esc(n.byName)}, ${esc(new Date(n.at).toLocaleString())}</span><br><button class="small" data-delnote="${esc(id)}" style="margin-top:6px">Remove this note</button>`);
  }
  drawHuntLeads();
  const people = {}; tracks.forEach(t => people[t.byName] = t.color);
  $('legend').innerHTML = Object.entries(people).map(([n, c]) => `<span><i style="background:${esc(c)}"></i>${esc(n)}</span>`).join('') + (tracks.length ? '<span><i style="background:#d95d39;opacity:.6"></i>Nobody has been here</span>' : '');
  drawPlaceBox(place);
  emit('hunt-drawn', { map, place, layer: layers.finds });
}
// Lead dots on the Hunting map. Drawn once on a canvas and kept, because there are thousands of them.
let huntLeadsKey = '';
function drawHuntLeads() {
  const key = $('showLeads').checked ? 'on' + LEADS.length : 'off'; if (key === huntLeadsKey) return;
  huntLeadsKey = key; layers.leads.clearLayers(); if (key === 'off') return;
  for (const l of LEADS) if (l.lat) L.circleMarker([l.lat, l.lon], { renderer: leadCanvas, radius: 6, color: '#e8c15a', weight: 2, fillColor: '#1d2a1f', fillOpacity: .9, bubblingMouseEvents: false })
    .on('click', e => { if (pinBanner) pinTap(e); else openLead(l); }).addTo(layers.leads);
}
function drawPlaceBox(place) {
  if ($('pset') && $('pset') === document.activeElement && $('placeInfo').dataset.place === place) return; // don't wipe what someone is typing
  $('placeInfo').dataset.place = place;
  const p = store.data.places[place];
  if (!p) { $('placeInfo').innerHTML = '<p class="muted">Pick a place first.</p>'; return; }
  const finds = Object.values(store.data.finds).filter(f => f.place === place);
  const metals = {}; finds.forEach(f => { if (f.cat !== 'Trash') metals[f.metal || 'Not sure'] = (metals[f.metal || 'Not sure'] || 0) + 1; });
  const cats = {}; finds.forEach(f => cats[f.cat] = (cats[f.cat] || 0) + 1);
  const total = Object.values(metals).reduce((a, b) => a + b, 0);
  const iron = metals['Iron'] || 0;
  const hunts = {}; [...placeTracks(place), ...finds.map(f => ({ day: dayOf(f.at), by: f.by, byName: f.byName })), ...Object.values(store.data.notes).filter(n => n.place === place).map(n => ({ day: dayOf(n.at), by: n.by, byName: n.byName }))].forEach(h => hunts[h.day + '|' + h.by] = h);
  $('placeInfo').innerHTML = `
    <label class="field"><span>Status</span><select id="pst">${STATUS.map(s => `<option value="${s}"${p.status === s ? ' selected' : ''}>${STATUS_LABEL[s]}</option>`).join('')}</select></label>
    <label class="field"><span>How did it go?</span><select id="prt">${['', 'Bust', 'Fair', 'Good', 'Great'].map(r => `<option${p.rating === r ? ' selected' : ''}>${r}</option>`).join('')}</select></label>
    <p><b>Finds:</b> ${Object.entries(cats).map(([c, n]) => `${esc(c)} ${n}`).join(', ') || 'none yet'}</p>
    <p><b>Metal here:</b> ${total ? Object.entries(metals).map(([m, n]) => `${esc(m)} ${Math.round(100 * n / total)}%`).join(', ') : 'none yet'}${total ? ` (iron ${Math.round(100 * iron / total)}%, everything else ${100 - Math.round(100 * iron / total)}%)` : ''}</p>
    ${(() => { const g = Object.values(store.data.hunts).filter(h => h.place === place).sort((a, b) => b.at - a.at); return g.length ? `<p><b>Ground reports</b></p><table><tr><th>Day</th><th>Ground</th><th>Rain 3 days</th><th>Finds</th><th>Enjoyed</th></tr>${g.slice(0, 20).map(h => `<tr><td>${esc(h.day)}</td><td>${esc([h.moisture, h.hardness, h.rocks, h.cover].filter(Boolean).join(', '))}</td><td>${h.rainIn != null ? esc(h.rainIn) + ' in' : ''}</td><td>${esc(h.rating || '')}</td><td>${h.enjoy ? '★'.repeat(h.enjoy) : ''}${h.enjoyWhy ? ' ' + esc(h.enjoyWhy) : ''}</td></tr>`).join('')}</table>` : ''; })()}
    ${(() => { const ns = Object.values(store.data.notes).filter(n => n.place === place).sort((a, b) => b.at - a.at); return ns.length ? `<p><b>Notes left here</b></p>${ns.slice(0, 30).map(n => `<p style="margin:4px 0">${esc(n.text)} <span class="muted">(${esc(n.byName)}, ${esc(dayOf(n.at))})</span></p>`).join('')}` : ''; })()}
    <label class="field"><span>Detector settings that worked here</span><textarea id="pset" rows="3">${esc(p.notes || '')}</textarea></label>
    <p><b>Past hunts shown on the map</b> (untick to hide)</p>
    ${Object.values(hunts).sort((a, b) => b.day.localeCompare(a.day)).map(h => `<label class="step" style="font-size:16px;margin:6px 0"><input type="checkbox" data-h="${esc(h.day + '|' + h.by)}"${hidden.has(h.day + '|' + h.by) ? '' : ' checked'}><span>${esc(h.day)}, ${esc(h.byName)}</span></label>`).join('') || '<p class="muted">No hunts yet.</p>'}
    <div class="row"><button id="psave" class="brass">Save</button><button id="pback">Back up everything</button></div>`;
  $('psave').onclick = async () => { await put('places', place, { ...p, status: $('pst').value, rating: $('prt').value, notes: $('pset').value }); logEvent('place_saved', { status: $('pst').value, rating: $('prt').value }); toast('Saved'); };
  $('placeInfo').querySelectorAll('[data-h]').forEach(x => x.onchange = () => { x.checked ? hidden.delete(x.dataset.h) : hidden.add(x.dataset.h); LS.set('hiddenHunts', [...hidden]); drawHunt(); });
  $('pback').onclick = backup;
}
function backup() {
  const blob = new Blob([JSON.stringify({ exported: new Date().toISOString(), data: store.data }, null, 1)], { type: 'application/json' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `dig-map-backup-${dayOf(Date.now())}.json`; a.click();
}

// save the visible area's map pictures for places with no signal
async function saveArea() {
  const b = map.getBounds(), urls = [];
  for (let z = Math.max(12, map.getZoom() - 1); z <= 16; z++) {
    const t = (lat, lon) => [Math.floor((lon + 180) / 360 * 2 ** z), Math.floor((1 - Math.log(Math.tan(lat * Math.PI / 180) + 1 / Math.cos(lat * Math.PI / 180)) / Math.PI) / 2 * 2 ** z)];
    const [x0, y0] = t(b.getNorth(), b.getWest()), [x1, y1] = t(b.getSouth(), b.getEast());
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) urls.push(`https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer/tile/${z}/${y}/${x}`);
  }
  if (urls.length > 1500) { toast('Zoom in closer to the field first.'); return; }
  toast('Saving the map pictures. Keep Dig Map open.');
  const c = await caches.open('digmap-tiles-v1'); let n = 0;
  for (const u of urls) { try { if (!(await c.match(u))) { const r = await fetch(u); if (r.ok) await c.put(u, r); } n++; } catch {} }
  toast(`Saved ${n} map pieces for this area`);
}

// ---------- ground report (after each hunt) ----------
const GROUND = [
  ['moisture', 'How wet was the ground?', ['Dry', 'Damp', 'Wet', 'Muddy']],
  ['hardness', 'How hard was it to dig?', ['Soft', 'Firm', 'Hard']],
  ['rocks', 'How rocky?', ['No rocks', 'Some rocks', 'Lots of rocks']],
  ['cover', 'What was the ground like?', ['Plowed', 'Pasture or grass', 'Woods', 'Yard', 'Creek or bank']],
  ['rating', 'How were the finds?', ['Bust', 'Fair', 'Good', 'Great']],
  ['enjoy', 'Did you enjoy this hunt?', ['★', '★★', '★★★', '★★★★', '★★★★★']]
];
async function rainLast3Days(lat, lon) {
  // Open-Meteo: free weather history, no key needed (non-commercial use).
  try {
    const r = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${lat.toFixed(3)}&longitude=${lon.toFixed(3)}&daily=precipitation_sum&past_days=3&forecast_days=1&precipitation_unit=inch&timezone=auto`);
    const j = await r.json(); const v = j.daily.precipitation_sum.slice(0, 4).reduce((a, b) => a + (b || 0), 0);
    return Math.round(v * 100) / 100;
  } catch { return null; }
}
function groundReport() {
  const place = currentPlace(); if (!place) { toast('Pick the place first.'); return; }
  const ans = {};
  dialog(`<h2>Ground report</h2>${GROUND.map(([k, q, opts]) => `<p style="margin:14px 0 6px"><b>${esc(q)}</b></p><div class="grid2">${opts.map(o => `<button data-k="${k}" data-v="${esc(o)}">${esc(o)}</button>`).join('')}</div>`).join('')}
    <p id="rain" class="muted">Looking up recent rain...</p>
    <label class="field"><span>Why that many stars? (optional)</span><input id="ge" type="text"></label>
    <label class="field"><span>Anything else? (detector settings, what worked)</span><input id="gn" type="text"></label>
    <div class="row"><button id="gc">Skip</button><button id="gs" class="brass">Save</button></div>`, b => {
    b.querySelectorAll('[data-k]').forEach(x => x.onclick = () => { ans[x.dataset.k] = x.dataset.v; b.querySelectorAll(`[data-k="${x.dataset.k}"]`).forEach(y => y.classList.toggle('brass', y === x)); });
    const p = store.data.places[place]; const c = here ? [here.lat, here.lon] : p?.center;
    if (c) rainLast3Days(c[0], c[1]).then(v => { ans.rainIn = v; $('rain') && ($('rain').textContent = v == null ? 'Could not look up rain (no signal).' : `Rain in the last 3 days here: ${v} inches.`); });
    else $('rain').textContent = '';
    $('gc').onclick = close;
    $('gs').onclick = async () => {
      await put('hunts', uid(), { place, day: dayOf(Date.now()), at: Date.now(), by: me?.id || '', byName: me?.name || '', ...ans, enjoy: ans.enjoy ? ans.enjoy.length : null, enjoyWhy: $('ge').value.trim(), note: $('gn').value.trim() });
      const now = store.data.places[place]; // skip until the place itself has loaded, or its name would be lost
      if (ans.rating && now?.name) await put('places', place, { ...now, rating: ans.rating, status: 'hunted' });
      logEvent('ground_report', { ...ans });
      close(); toast('Ground report saved');
    };
  });
}

// ---------- past hunts near me ----------
function pastNear() {
  const rows = Object.entries(store.data.places).map(([id, p]) => {
    const finds = Object.values(store.data.finds).filter(f => f.place === id && f.cat !== 'Trash');
    const days = [...placeTracks(id).map(t => t.day), ...Object.values(store.data.finds).filter(f => f.place === id).map(f => dayOf(f.at))].sort();
    const cats = {}; finds.forEach(f => cats[f.cat] = (cats[f.cat] || 0) + 1);
    const d = here && p.center ? dist([here.lat, here.lon], p.center) / 1609.34 : null;
    const ej = Object.values(store.data.hunts).filter(h => h.place === id && h.enjoy).sort((a, b) => b.at - a.at)[0];
    return { id, p, d, last: days[days.length - 1], cats, enjoy: ej?.enjoy, why: ej?.enjoyWhy };
  }).filter(r => r.last).sort((a, b) => (a.d ?? 1e9) - (b.d ?? 1e9));
  dialog(`<h2>Past hunts near me</h2>${rows.length ? rows.slice(0, 30).map(r => `<button class="lead" style="width:100%;text-align:left" data-p="${esc(r.id)}"><b>${esc(r.p.name)}</b>${r.d != null ? ` <span class="muted">${r.d.toFixed(1)} miles</span>` : ''}${r.enjoy ? ` <span class="stars">${'★'.repeat(r.enjoy)}</span>${r.why ? ` <span class="muted">${esc(r.why)}</span>` : ''}` : ''}<br><span class="muted">Last hunted ${esc(r.last)}. ${Object.entries(r.cats).map(([c, n]) => `${esc(c)} ${n}`).join(', ') || 'No finds logged'}</span></button>`).join('') : '<p class="muted">No past hunts saved yet.</p>'}
    <div class="row"><button id="pnc">Close</button></div>`, b => {
    $('pnc').onclick = close;
    b.querySelectorAll('[data-p]').forEach(x => x.onclick = () => {
      const id = x.dataset.p; LS.set('place', id);
      [...hidden].filter(h => true).forEach(h => hidden.delete(h)); LS.set('hiddenHunts', []);
      const p = store.data.places[id]; close(); showTab('hunt'); if (p?.center) map.setView(p.center, 17); drawHunt();
    });
  });
}

// ---------- research ----------
let LEADS = [];
const TRUST = (n, l) => l && l.checked === false ? '<span class="trust verify">Unchecked: computer-read mention</span>' : n >= 4 ? '<span class="trust strong">Strong lead</span>' : '<span class="trust verify">Verify this one yourself</span>';
const STAR = n => '★'.repeat(n) + '☆'.repeat(5 - n);
const KIND = { camp: 'Camp', 'winter quarters': 'Winter quarters', 'march halt/route': 'March', 'resupply/depot/trading post': 'Supply depot', 'battle/skirmish': 'Fight', 'hasty retreat/rout': 'Fast retreat' };
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
function niceDate(d) { const m = /^(\d{4})-(\d\d)(?:-(\d\d))?$/.exec(d || ''); return m && MONTHS[m[2] - 1] ? `${MONTHS[m[2] - 1]} ${m[3] ? +m[3] + ', ' : ''}${m[1]}` : (d || 'Date unknown'); }
// Short name: the place text up to the first ";" or "(", about 60 characters.
function leadName(l) {
  const full = (l.place || '').trim(); let n = full.split(/[;(]/)[0].trim().replace(/[,:]$/, '') || full || 'Unnamed place';
  if (n.length > 60) n = n.slice(0, 60).replace(/\s+\S*$/, '').replace(/[,:]$/, '') + '…';
  return n;
}
const leadCounty = l => [l.county ? l.county + ' County' : '', l.state].filter(Boolean).join(', ');
const miles = d => d == null ? '' : d < 10 ? `${d.toFixed(1)} mi` : `${Math.round(d)} mi`;
function leadMiles(l) { return l.dist != null ? l.dist : here && l.lat ? dist([here.lat, here.lon], [l.lat, l.lon]) / 1609.34 : null; }
function leadCard(l) {
  const d = leadMiles(l);
  return `<button class="leadcard" data-open="${esc(l.id)}"><b>${esc(leadName(l))}</b><span class="stars" title="${l.stars} of 5">${STAR(l.stars)}</span> <span>${esc(niceDate(l.date))}${d != null ? ' · <b class="mi">' + miles(d) + '</b>' : ''}</span><br><span class="muted">${esc(leadCounty(l))}${l.lat ? '' : ' · no map spot yet'}</span></button>`;
}

// ---------- one lead, in the slide-up panel ----------
let panelLead = null, selMark = null;
function leadPanelHTML(l) {
  const st = store.data.leadStatus[l.id]?.status || 'not yet', d = here && l.lat ? dist([here.lat, here.lon], [l.lat, l.lon]) / 1609.34 : null, o = store.data.owners[l.id];
  const spot = l.lat ? `${l.lat.toFixed(5)}, ${l.lon.toFixed(5)}` : '', copy = l.addr || spot;
  const link = (u, t) => `<a href="${esc(u)}" target="_blank" rel="noopener">${t}</a>`;
  const top = `<div class="lp"><span class="stars" title="${l.stars} of 5">${STAR(l.stars)}</span> ${TRUST(l.stars, l)}</div>
    <div class="lp"><b>${esc(KIND[l.type] || l.type)}</b>, ${esc(niceDate(l.date))}${l.hurried === 'yes' ? '. Left in a hurry' : ''}<br><span class="muted">${esc(leadCounty(l))}${d != null ? `, ${miles(d)} from you` : ''}</span></div>
    ${l.protected ? '<div class="lp-flag">Check the land rules first. See More.</div>' : ''}${l.underwater ? '<div class="lp-flag">Water may be on this spot. See More.</div>' : ''}
    ${l.lat ? `<div class="lp-btns"><a class="btnlink" href="https://www.google.com/maps/dir/?api=1&destination=${l.lat.toFixed(5)},${l.lon.toFixed(5)}" target="_blank" rel="noopener">Navigate here</a><button data-copy="${esc(copy)}">${l.addr ? 'Copy address' : 'Copy GPS spot'}</button></div>
    <div class="lp muted">${l.addr ? `Nearest address: ${esc(l.addr)}${l.addrM != null ? `, about ${yards(l.addrM)} from the spot` : ''}` : l.geo === 'fit' ? esc(precText(l)) : esc(geoLabel(l))}</div>` : '<p class="muted">No map spot yet. The source doesn\'t say enough to place it.</p>'}`;
  const more = `<label class="field"><span>Where this one stands</span><select id="lpStatus">${STATUS.map(s => `<option value="${s}"${st === s ? ' selected' : ''}>${STATUS_LABEL[s]}</option>`).join('')}</select></label>
    ${l.protected ? `<p class="warn"><b>Land rules:</b> ${esc(l.protected)}</p>` : ''}${l.underwater ? `<p class="warn"><b>Water:</b> ${esc(l.underwater)}</p>` : ''}
    ${leadName(l) !== (l.place || '').trim() && l.place ? `<h3>The place</h3><p>${esc(l.place)}</p>` : ''}
    ${l.quote || l.notes || l.title ? '<h3>What the source says</h3>' : ''}${l.quote ? `<blockquote>${esc(l.quote)}</blockquote>` : ''}
    <p class="muted">${esc(l.title)}${l.page ? ', ' + esc(l.page) : ''}</p>${l.url && /^https:\/\//.test(l.url) ? `<p>${link(l.url, '<b>Read the source</b>')}</p>` : ''}
    ${l.notes ? `<h3>Notes</h3><p>${esc(l.notes)}</p>` : ''}
    ${l.lat ? `<h3>Why this spot</h3>${l.geo === 'fit' ? `<div class="fit"><b>${esc(precText(l))}</b>${l.saidDesc ? `<br><span class="muted">Where he said: ${esc(l.saidDesc)}</span>` : ''}<br><b>Best fit:</b> ${esc(l.fitWhy)}${l.fitMap ? `<br><span class="muted">Placed using: ${esc(l.fitMap)}</span>` : ''}${(l.fitUrls || []).length ? '<br>' + l.fitUrls.map((u, i) => link(u, 'Placement source ' + (i + 1))).join(' · ') : ''}</div>` : `<p>${esc(geoLabel(l)) || 'Added without a note on how it was placed.'}</p>`}
    <p>${spot} <button class="small" data-copy="${spot}">Copy</button></p><p>${link(mapsLink(l), 'Open in Google Maps')}</p>` : ''}
    ${o ? `<p>${o.name ? `<b>Owner on county records:</b> ${esc(o.name)} <span class="muted">(${esc(o.source || 'county property records')}${o.asOf ? ', checked ' + esc(o.asOf) : ''})</span>` : `<span class="muted">Owner: not found in county records (${esc(o.source || '')})</span>`}</p>` : ''}`;
  return `${top}<button id="lpMore" class="wide" aria-expanded="false">More about this lead</button>${l.lat ? '<button id="lpShow" class="wide" style="margin-top:10px">Show on the map</button>' : ''}<div id="lpDetails" hidden>${more}</div>`;
}
// from: 'list' keeps the list open underneath, so closing the panel goes back to it.
function openLead(l, from) {
  const onHunt = !$('hunt').hidden, m = onHunt ? map : rmap;
  panelLead = l; $('leadName').textContent = leadName(l); $('leadBody').innerHTML = leadPanelHTML(l);
  $('leadPanel').classList.add('half');
  if (from !== 'list') { closeSheet('moreSheet'); closeSheet('filterSheet'); closeSheet('listSheet'); }
  openSheet('leadPanel'); markLead(l, m);
  if (from !== 'list') liftPin(l, m);
  if ($('lpShow')) { $('lpShow').hidden = from !== 'list'; $('lpShow').onclick = () => { closeSheet('listSheet'); $('scrim').hidden = true; m.setView([l.lat, l.lon], Math.max(m.getZoom(), rough(l) ? 10 : 13), { animate: false }); $('leadPanel').classList.add('half'); $('leadBody').scrollTop = 0; $('lpShow').hidden = true; markLead(l, m); liftPin(l, m); }; }
  $('lpMore').onclick = () => {
    const open = $('lpDetails').hidden; $('lpDetails').hidden = !open; $('lpMore').textContent = open ? 'Show less' : 'More about this lead'; $('lpMore').setAttribute('aria-expanded', open);
    $('leadPanel').classList.toggle('half', !open);
  };
  $('lpStatus').onchange = e => { put('leadStatus', l.id, { status: e.target.value, at: Date.now(), by: me?.name || '' }); logEvent('lead_status', { lead: l.id, status: e.target.value }); toast('Marked: ' + STATUS_LABEL[e.target.value]); };
}
onSheetClose.leadPanel = () => { panelLead = null; selMark?.remove(); selMark = null; };
function markLead(l, m) {
  selMark?.remove(); selMark = null;
  if (l.lat && m) selMark = L.circleMarker([l.lat, l.lon], { radius: 15, color: '#fff', weight: 4, fill: false, interactive: false }).addTo(m);
}
// Move the map so the tapped pin isn't hidden behind the panel.
function liftPin(l, m) {
  if (!l.lat || !m) return;
  const h = m.getSize().y, box = m.getContainer().getBoundingClientRect(), top = $('leadPanel').getBoundingClientRect().top - box.top;
  const p = m.latLngToContainerPoint([l.lat, l.lon]), want = Math.max(70, Math.min(h, top) / 2 + 20);
  if (p.y > top - 50 || p.y < 70 || p.x < 40 || p.x > box.width - 40) m.panBy([p.x < 40 || p.x > box.width - 40 ? p.x - box.width / 2 : 0, p.y - want]);
}

let geoFilter = null; // {kind:'near'|'spot'|'route', ...}
let shownLeads = [], leadsTotal = 0;
function filterCount() {
  return ['q', 'fState', 'fType', 'fStatus'].filter(id => $(id).value.trim()).length + ($('fStars').value !== '0') + $('rUnchecked').checked + (geoFilter && geoFilter.kind !== 'spot' ? 1 : 0);
}
function geoText() {
  const who = geoFilter?.typed ? 'the typed spot' : 'you';
  return !geoFilter ? '' : geoFilter.kind === 'spot' ? ' around the spot you tapped' : geoFilter.kind === 'near' ? (geoFilter.mi < 1e6 ? ` within ${geoFilter.mi} miles of ${who}` : `, closest to ${who} first`) : ' along your route';
}
const nLeads = n => `${n.toLocaleString('en-US')} lead${n === 1 ? '' : 's'}`;
function filterLeads() {
  const q = $('q').value.trim().toLowerCase(), fs = $('fState').value, ft = $('fType').value, fst = +$('fStars').value, fstat = $('fStatus').value;
  const fstv = $('fStars').value, showUn = $('rUnchecked')?.checked; let list = LEADS.filter(l => (showUn || l.checked !== false) && (!fs || l.state === fs) && (!ft || l.type === ft) && (fstv === 'fit' ? (l.geo === 'fit' && l.prec !== 'town') : fstv === 'field' ? l.prec === 'field' : fst >= 0 ? l.stars >= fst : l.stars <= -fst) && (!fstat || (store.data.leadStatus[l.id]?.status || 'not yet') === fstat) && (!q || (l.place + ' ' + l.quote + ' ' + l.title + ' ' + l.county).toLowerCase().includes(q)));
  list.forEach(l => l.dist = null);
  const all = list;
  if (geoFilter) {
    const mi = geoFilter.kind === 'spot' ? geoFilter.mi : (+$('radius').value || Infinity);
    if (geoFilter.kind === 'near') geoFilter.mi = mi;
    list = list.filter(l => l.lat).map(l => {
      if (geoFilter.kind === 'route') l.dist = routeDist(geoFilter, l) / 1609.34;
      else l.dist = dist([geoFilter.lat, geoFilter.lon], [l.lat, l.lon]) / 1609.34;
      return l;
    }).filter(l => l.dist <= mi).sort((a, b) => a.dist - b.dist);
  } else { const pr = l => ({ field: 3, area: 2, town: 1 }[l.prec] || 0); list.sort((a, b) => b.stars - a.stars || pr(b) - pr(a)); }
  return { list, all };
}
function drawLeads() {
  if (!LEADS.length) return;
  const { list, all } = filterLeads();
  drawResearchMap(geoFilter ? list : all);
  shownLeads = list; leadsTotal = all.filter(l => !l.lat).length;
  const n = filterCount();
  $('rListN').textContent = `List (${list.length.toLocaleString('en-US')})`;
  $('rFiltersN').textContent = n ? `Filters (${n})` : 'Filters';
  $('fDone').textContent = 'Show ' + nLeads(list.length); $('fClear').disabled = !n;
  $('rChip').hidden = !geoFilter; if (geoFilter) $('rChip').innerHTML = `<span>${nLeads(list.length)}${esc(geoText())}</span><span aria-hidden="true">✕</span>`;
  $('rChip').setAttribute('aria-label', 'Show all leads again');
  if (!$('listSheet').hidden) drawLeadList();
}
function drawLeadList() {
  const list = shownLeads;
  $('rcount').innerHTML = `${nLeads(list.length)}${esc(geoText())}${list.length > 200 ? ', showing the first 200' : ''}.${geoFilter ? ' <button id="clearGeo" class="small">Show all leads</button>' : leadsTotal ? ` ${leadsTotal.toLocaleString('en-US')} of these have no map spot yet, so they're in the list but not on the map.` : ''}`;
  if ($('clearGeo')) $('clearGeo').onclick = clearGeo;
  $('leads').innerHTML = list.slice(0, 200).map(leadCard).join('');
  $('leads').querySelectorAll('[data-open]').forEach(b => b.onclick = () => { const l = LEADS.find(x => x.id === b.dataset.open); if (l) openLead(l, 'list'); });
}
function openList() { openSheet('listSheet'); drawLeadList(); }
function clearGeo() { geoFilter = prevGeo = null; drawLeads(); }
let prevGeo = null; // the filter to go back to after looking around a tapped spot
onSheetClose.listSheet = () => { if (geoFilter?.kind === 'spot') { geoFilter = prevGeo; prevGeo = null; drawLeads(); } }; // a tapped spot only lasts while its list is open
function routeDist(r, l) { // straight-line corridor between two points
  const kx = Math.cos(r.a[0] * Math.PI / 180) * 111320, ky = 110540, xy = p => [p[1] * kx, p[0] * ky];
  return segDist(xy([l.lat, l.lon]), xy(r.a), xy(r.b));
}
document.addEventListener('click', async e => {
  const b = e.target.closest?.('[data-copy]'); if (!b) return;
  e.preventDefault(); e.stopPropagation();
  const t = b.dataset.copy;
  try { await navigator.clipboard.writeText(t); toast('Copied: ' + t); }
  catch { const ta = document.createElement('textarea'); ta.value = t; document.body.appendChild(ta); ta.select(); try { document.execCommand('copy'); toast('Copied: ' + t); } catch { toast('Copy did not work. Press and hold the address to copy it.'); } ta.remove(); }
});

// ---------- typed GPS coordinates ----------
// Accepts "36.1234, -87.5678", "36.1234 N 87.5678 W", or degrees-minutes-seconds like 36°07'24"N 87°34'04"W.
function parseCoords(t) {
  t = (t || '').trim().replace(/[′’']/g, "'").replace(/[″”"]/g, '"');
  const dms = /(\d+(?:\.\d+)?)\s*[°d\s]\s*(?:(\d+(?:\.\d+)?)\s*['m\s]\s*)?(?:(\d+(?:\.\d+)?)\s*["s]?\s*)?([NSEW])?/gi;
  const parts = [...t.matchAll(dms)].filter(m => m[0].trim());
  if (/[°'"]/.test(t) && parts.length >= 2) {
    const v = m => (+m[1] + (+m[2] || 0) / 60 + (+m[3] || 0) / 3600) * (/[SW]/i.test(m[4] || '') ? -1 : 1);
    let lat = v(parts[0]), lon = v(parts[1]);
    if (lon > 0 && !/E/i.test(parts[1][4] || '') && lat > 0) lon = -lon; // assume western hemisphere
    return ok(lat, lon);
  }
  const nums = t.match(/-?\d+(?:\.\d+)?/g);
  if (!nums || nums.length < 2) return null;
  let lat = +nums[0], lon = +nums[1];
  if (nums.length === 6) { lat = +nums[0] + nums[1] / 60 + nums[2] / 3600; lon = Math.abs(+nums[3]) + nums[4] / 60 + nums[5] / 3600; }
  else if (nums.length === 4) { lat = +nums[0] + nums[1] / 60; lon = Math.abs(+nums[2]) + nums[3] / 60; }
  if (/S/i.test(t.replace(/[^NSEW]/gi, '')[0] || '')) lat = -Math.abs(lat);
  if (/W/i.test(t) || lon > 0) lon = -Math.abs(lon);
  return ok(lat, lon);
  function ok(a, b) { return a >= -90 && a <= 90 && b >= -180 && b <= 180 ? { lat: a, lon: b } : null; }
}
function fitAround(lat, lon) { const mi = +$('radius').value; if (mi) rmap.fitBounds(L.latLng(lat, lon).toBounds(mi * 2 * 1609.34)); else rmap.setView([lat, lon], 8); }
function goToCoords(inputId, which) {
  const c = parseCoords($(inputId).value);
  if (!c) { toast('Type it like 36.1234, -87.5678'); return; }
  if (which === 'research') {
    geoFilter = { kind: 'near', lat: c.lat, lon: c.lon, typed: true };
    drawLeads();
    closeSheets(); fitAround(c.lat, c.lon);
    logEvent('coords_search', { lat: c.lat, lon: c.lon });
  } else {
    closeSheets(); map.setView([c.lat, c.lon], Math.max(map.getZoom(), 16));
    L.circleMarker([c.lat, c.lon], { radius: 9, color: '#111', weight: 2, fillColor: '#e53935', fillOpacity: 1 }).addTo(layers.me).bindTooltip(`${c.lat.toFixed(5)}, ${c.lon.toFixed(5)}`).openTooltip();
  }
}

// ---------- research map (state map with hotspots) ----------
let rmap, rlayers = {}, routePick = null;
const TN_BOUNDS = [[34.95, -90.3], [36.7, -81.6]];
const PREC = { field: 'Field level', area: 'Area level', town: 'Town level' };
const PREC_COLOR = { field: '#4caf50', area: '#e8c15a', town: '#9e9e9e' };
const yards = m => m >= 1609 ? `${(m / 1609).toFixed(1)} miles` : `${Math.round(m * 1.094 / 10) * 10} yards`;
function precText(l) { return l.geo === 'fit' ? `${PREC[l.prec] || 'Narrowed'}: search within about ${yards(l.radius || 0)} of the spot.` : ''; }
const mapsLink = l => `https://www.google.com/maps/search/?api=1&query=${l.lat.toFixed(5)},${l.lon.toFixed(5)}`;
function geoLabel(l) {
  if (!l.lat) return 'No map spot yet.';
  if (l.geo === 'fit') return '';
  return { source: 'Spot taken from the source.', checked: 'Spot checked by hand.', place: `Placed at ${l.geoAt}. The source puts it at or near there.`, name: `Placed at ${l.geoAt}, the only place by that name in the state. It could be a different spot.`, county: `Rough: placed in the ${l.geoAt}, because the source names only the county.` }[l.geo] || '';
}
const rough = l => l.geo === 'county' || l.geo === 'name' || (l.geo === 'fit' && l.prec === 'town');
const starColor = n => ['#9e9e9e', '#9e9e9e', '#80cbc4', '#e8c15a', '#ff9800', '#e53935'][n] || '#9e9e9e';
// Small home-made heat layer: soft blobs weighted by stars, colored from blue (few) to red (many).
const HeatLayer = L.Layer.extend({
  initialize(pts) { this.pts = pts; },
  setPoints(pts) { this.pts = pts; this._draw(); },
  onAdd(m) { this._m = m; this._c = L.DomUtil.create('canvas', 'heat leaflet-zoom-hide'); this._c.style.pointerEvents = 'none'; m.getPanes().overlayPane.appendChild(this._c); m.on('moveend zoomend resize', this._draw, this); this._draw(); },
  onRemove(m) { this._c.remove(); m.off('moveend zoomend resize', this._draw, this); },
  _draw() {
    const m = this._m; if (!m) return; const size = m.getSize(), c = this._c; c.width = size.x; c.height = size.y;
    L.DomUtil.setPosition(c, m.containerPointToLayerPoint([0, 0]));
    const g = c.getContext('2d'); const r = Math.max(18, Math.min(60, 7 * (m.getZoom() - 3)));
    for (const [lat, lon, w] of this.pts) {
      const p = m.latLngToContainerPoint([lat, lon]); if (p.x < -r || p.y < -r || p.x > size.x + r || p.y > size.y + r) continue;
      const grd = g.createRadialGradient(p.x, p.y, 0, p.x, p.y, r); grd.addColorStop(0, `rgba(0,0,0,${0.12 * w})`); grd.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = grd; g.fillRect(p.x - r, p.y - r, 2 * r, 2 * r);
    }
    const img = g.getImageData(0, 0, size.x, size.y), d = img.data;
    for (let i = 0; i < d.length; i += 4) {
      const a = d[i + 3] / 255; if (!a) continue; const t = Math.min(1, a * 1.25);
      const [R, G, B] = t < .5 ? [40 + 400 * t, 120 + 200 * t, 220 - 300 * t] : [240, 320 - 380 * (t - .5), 70 - 120 * (t - .5)];
      d[i] = R; d[i + 1] = Math.max(0, G); d[i + 2] = Math.max(0, B); d[i + 3] = Math.min(200, 70 + 260 * t);
    }
    g.putImageData(img, 0, 0);
  }
});
// Along my route: two taps on the map, with a banner that says what to do next.
let routeBanner = null;
function startRoute() {
  closeSheets(); endRoute(); routePick = []; rlayers.geo.clearLayers();
  routeBanner = document.createElement('div'); routeBanner.className = 'pinbanner';
  routeBanner.innerHTML = '<span>Tap where you start</span><button class="small">Cancel</button>';
  $('rmap').appendChild(routeBanner); $('rmap').classList.add('picking'); L.DomEvent.disableClickPropagation(routeBanner);
  routeBanner.querySelector('button').onclick = () => { endRoute(); drawResearchMap(); };
}
function endRoute() { routePick = null; routeBanner?.remove(); routeBanner = null; $('rmap').classList.remove('picking'); }
function routeTap(ll) {
  routePick.push(ll); L.circleMarker(ll, { radius: 9, color: '#111', fillColor: '#e8c15a', fillOpacity: 1 }).addTo(rlayers.geo);
  if (routePick.length < 2) { routeBanner.querySelector('span').textContent = 'Now tap where you are going'; return; }
  geoFilter = { kind: 'route', a: routePick[0], b: routePick[1] }; endRoute(); drawLeads(); rmap.fitBounds([geoFilter.a, geoFilter.b], { padding: [40, 60] });
}
function initResearchMap() {
  if (rmap) return;
  rmap = L.map('rmap', { zoomControl: true, maxZoom: 19, renderer: L.canvas({ padding: .3, tolerance: 8 }) }).fitBounds(TN_BOUNDS);
  rmap.attributionControl.setPrefix(false);
  new ResizeObserver(() => rmap.invalidateSize({ pan: false })).observe($('rmap'));
  const topo = L.tileLayer('https://basemap.nationalmap.gov/arcgis/rest/services/USGSTopo/MapServer/tile/{z}/{y}/{x}', { maxNativeZoom: 16, maxZoom: 16, attribution: 'USGS The National Map' });
  const topoClose = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}', { minZoom: 17, maxZoom: 19, attribution: 'Esri' });
  const street = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}', { maxZoom: 19, attribution: 'Esri' });
  const photo = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', { maxZoom: 19, attribution: 'Esri, Maxar' });
  topo.addTo(rmap); topoClose.addTo(rmap);
  let ok = 0, bad = 0; topo.on('tileload', () => ok++); topo.on('tileerror', () => { if (++bad >= 3 && !ok && rmap.hasLayer(topo)) { rmap.removeLayer(topo); street.addTo(rmap); } });
  L.control.layers({ 'Map with roads and towns': topo, 'Street map (backup source)': street, 'Aerial photo': photo }, {}, { collapsed: true }).addTo(rmap);
  rlayers.heat = new HeatLayer([]);
  rlayers.pins = L.layerGroup().addTo(rmap);
  rlayers.geo = L.layerGroup().addTo(rmap);
  emit('research-map', { map: rmap });
  rmap.on('zoomend', drawResearchMap);
  rmap.on('click', e => {
    if (routePick) { routeTap([e.latlng.lat, e.latlng.lng]); return; }
    if (!$('leadPanel').hidden) { closeSheet('leadPanel'); return; }
    // Tap anywhere: list the leads around that spot (about a finger's width on the screen).
    const p = rmap.latLngToContainerPoint(e.latlng), q = rmap.containerPointToLatLng([p.x + 30, p.y]), was = geoFilter;
    geoFilter = { kind: 'spot', lat: e.latlng.lat, lon: e.latlng.lng, mi: Math.max(1, dist([e.latlng.lat, e.latlng.lng], [q.lat, q.lng]) / 1609.34) };
    const hit = filterLeads().list.length; if (!hit) { geoFilter = was; filterLeads(); toast('No leads right there. Tap closer to a dot or a red spot.'); return; }
    prevGeo = was; drawLeads(); openList();
  });
}
function pinClick(l) { if (routePick) routeTap([l.lat, l.lon]); else openLead(l); }
function drawResearchMap(list) {
  if (!rmap) return;
  if (Array.isArray(list)) rmap._list = list; list = rmap._list || [];
  const placed = list.filter(l => l.lat);
  rlayers.heat.setPoints(placed.map(l => [l.lat, l.lon, (l.stars / 5) * (rough(l) ? .5 : l.prec === 'field' ? 1.3 : 1) * (l.hurried === 'yes' ? 1.3 : 1)]));
  if ($('rHeat').checked) rlayers.heat.addTo(rmap); else rmap.removeLayer(rlayers.heat);
  rlayers.pins.clearLayers();
  const z = rmap.getZoom(), showRough = $('rRough').checked;
  if (z >= 9) for (const l of placed.filter(l => l.geo === 'fit' && l.prec !== 'town')) {
    const c = PREC_COLOR[l.prec];
    if (l.saidLat && dist([l.lat, l.lon], [l.saidLat, l.saidLon]) > 60) {
      L.polyline([[l.saidLat, l.saidLon], [l.lat, l.lon]], { color: c, weight: 2, dashArray: '6 6', interactive: false }).addTo(rlayers.pins);
      L.circleMarker([l.saidLat, l.saidLon], { radius: 5, color: c, weight: 2, fill: true, fillOpacity: 0, bubblingMouseEvents: false }).bindTooltip('Where he said').on('click', () => pinClick(l)).addTo(rlayers.pins);
    }
    L.circle([l.lat, l.lon], { radius: Math.max(80, l.radius || 300), color: c, weight: 2, fillColor: c, fillOpacity: .18, bubblingMouseEvents: false }).on('click', () => pinClick(l)).addTo(rlayers.pins);
  }
  if (z >= 8 || !$('rHeat').checked) for (const l of placed) {
    if (rough(l) && !showRough) continue;
    const m = rough(l)
      ? L.circleMarker([l.lat, l.lon], { radius: 7, color: starColor(l.stars), weight: 2, dashArray: '3 3', fill: true, fillOpacity: 0, bubblingMouseEvents: false })
      : L.circleMarker([l.lat, l.lon], { radius: 4 + l.stars, color: l.geo === 'fit' ? PREC_COLOR[l.prec] : '#111', weight: l.geo === 'fit' ? 3 : 1.5, fillColor: starColor(l.stars), fillOpacity: .95, bubblingMouseEvents: false });
    m.on('click', () => pinClick(l)).addTo(rlayers.pins);
  }
  rlayers.geo.clearLayers();
  if (geoFilter?.kind === 'near') { L.circleMarker([geoFilter.lat, geoFilter.lon], { radius: 8, color: '#fff', weight: 3, fillColor: '#2196f3', fillOpacity: 1 }).addTo(rlayers.geo); if (geoFilter.mi < 1e6) L.circle([geoFilter.lat, geoFilter.lon], { radius: geoFilter.mi * 1609.34, color: '#2196f3', weight: 2, fill: false }).addTo(rlayers.geo); }
  if (geoFilter?.kind === 'spot') L.circle([geoFilter.lat, geoFilter.lon], { radius: geoFilter.mi * 1609.34, color: '#e8c15a', weight: 2, fillOpacity: .1 }).addTo(rlayers.geo);
  if (geoFilter?.kind === 'route') L.polyline([geoFilter.a, geoFilter.b], { color: '#e8c15a', weight: 3, dashArray: '8 6' }).addTo(rlayers.geo);
}
function fitResearch() {
  if (!rmap) return; const fs = $('fState').value;
  const pts = LEADS.filter(l => l.lat && (!fs || l.state === fs)).map(l => [l.lat, l.lon]);
  if (fs && pts.length) rmap.fitBounds(pts, { padding: [20, 20], maxZoom: 10 }); else if (!fs) rmap.fitBounds(TN_BOUNDS);
}

async function loadLeads() {
  try { LEADS = await (await fetch('leads.json')).json(); } catch { LEADS = []; }
  const states = [...new Set(LEADS.map(l => l.state))].sort();
  $('fState').innerHTML = '<option value="">All states</option>' + states.map(s => `<option>${esc(s)}</option>`).join('');
  drawLeads(); if (map) drawHuntLeads();
}

// ---------- Ask Claude (research helper) ----------
// Talks to the family's Cloudflare helper (DIGMAP_CONFIG.chatUrl), which holds the API key. Hidden until that is set up.
let chat = { id: uid(), messages: [] };
function chatContext(q) {
  const words = (q.toLowerCase().match(/[a-z]{4,}/g) || []).filter(w => !['camp', 'camped', 'where', 'there', 'about', 'that', 'this', 'with', 'from', 'were', 'they'].includes(w));
  const hits = LEADS.map(l => ({ l, n: words.filter(w => (l.place + ' ' + l.county + ' ' + l.quote).toLowerCase().includes(w)).length })).filter(x => x.n).sort((a, b) => b.n - a.n).slice(0, 25);
  return hits.map(({ l }) => `- ${l.place}, ${l.county ? l.county + ' County, ' : ''}${l.state} (${l.type}, ${l.date || 'no date'}, ${l.stars} stars): "${(l.quote || '').slice(0, 200)}" Source: ${l.title} ${l.page || ''}`).join('\n');
}
function chatHTML(text) {
  return esc(text).replace(/&lt;lead&gt;[\s\S]*?&lt;\/lead&gt;/g, '').replace(/(https:\/\/[^\s<)]+)/g, '<a href="$1" target="_blank" rel="noopener">$1</a>');
}
function drawChat() {
  $('chatLog').innerHTML = chat.messages.map((m, i) => {
    const lead = m.role === 'assistant' && (m.content.match(/<lead>([\s\S]*?)<\/lead>/) || [])[1];
    return `<div class="msg${m.role === 'user' ? ' me' : ''}">${chatHTML(m.content)}${lead ? `<div class="row"><button class="brass" data-addlead="${i}">Add to map</button></div>` : ''}</div>`;
  }).join('');
  const cs = $('chatScroll'), last = $('chatLog').lastElementChild; if (last) cs.scrollTop = Math.max(0, last.offsetTop - cs.offsetTop - 8);
  $('chatLog').querySelectorAll('[data-addlead]').forEach(b => b.onclick = () => {
    const m = chat.messages[+b.dataset.addlead]; let L; try { L = JSON.parse(m.content.match(/<lead>([\s\S]*?)<\/lead>/)[1]); } catch { toast('That lead could not be read.'); return; }
    const id = 'chat-' + uid();
    put('chatLeads', id, { ...L, id, from: 'Ask Claude', chat: chat.id, at: Date.now(), by: me?.id || '', byName: me?.name || '' });
    LEADS.unshift({ id, state: L.state || '', county: L.county || '', type: L.type || 'camp', place: L.place || '', date: L.date || '', stars: Math.max(1, Math.min(5, +L.stars || 2)), hurried: '', quote: L.quote || '', title: (L.source || '') + ' (added from Ask Claude)', page: '', url: L.url || '', notes: L.why || '', lat: L.lat ?? null, lon: L.lon ?? null });
    logEvent('chat_lead_added', { place: L.place }); drawLeads(); drawHunt(); b.disabled = true; b.textContent = 'Added';
  });
}
async function chatSend() {
  const q = $('chatIn').value.trim(); if (!q) return;
  chat.messages.push({ role: 'user', content: q }); $('chatIn').value = ''; drawChat();
  $('chatSend').disabled = true; $('chatSend').textContent = 'Thinking...';
  try {
    const r = await fetch(window.DIGMAP_CONFIG.chatUrl, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ family: familyCode(), messages: chat.messages, context: chatContext(q) }) });
    const j = await r.json();
    chat.messages.push({ role: 'assistant', content: j.text || j.error || 'No answer came back.' });
  } catch { chat.messages.push({ role: 'assistant', content: 'Ask Claude needs signal. Try again when you have it.' }); }
  $('chatSend').disabled = false; $('chatSend').textContent = 'Ask'; drawChat();
  put('chats', chat.id, { messages: chat.messages, at: Date.now(), by: me?.id || '', byName: me?.name || '' });
}
// leads added from Ask Claude on any phone show in the Research list
function mergeChatLeads() {
  for (const [id, L] of Object.entries(store.data.chatLeads)) if (!LEADS.some(x => x.id === id))
    LEADS.unshift({ id, state: L.state || '', county: L.county || '', type: L.type || 'camp', place: L.place || '', date: L.date || '', stars: Math.max(1, Math.min(5, +L.stars || 2)), hurried: '', quote: L.quote || '', title: (L.source || '') + ' (added from Ask Claude)', page: '', url: L.url || '', notes: L.why || '', lat: L.lat ?? null, lon: L.lon ?? null });
}

// ---------- wiring ----------
function showTab(t) {
  closeSheets(); if (t !== 'research' && routePick) endRoute();
  $('hunt').hidden = t !== 'hunt'; $('research').hidden = t !== 'research'; $('ask').hidden = t !== 'ask'; $('placeChip').hidden = t !== 'hunt';
  $('tab-hunt').classList.toggle('on', t === 'hunt'); $('tab-research').classList.toggle('on', t === 'research'); $('tab-ask').classList.toggle('on', t === 'ask');
  if (t === 'hunt') { map?.invalidateSize({ pan: false }); setTimeout(() => map?.invalidateSize(), 50); } // at once too, so a fit right after this knows the real size
  if (t === 'research') { const first = !rmap; initResearchMap(); setTimeout(() => { rmap.invalidateSize(); if (first) rmap.fitBounds(TN_BOUNDS); drawLeads(); }, 50); }
}
// The bars' heights, so the GPS look can run the map underneath them.
const barSizes = new ResizeObserver(() => { const r = document.documentElement.style; r.setProperty('--hdr', $('topbar').offsetHeight + 'px'); r.setProperty('--nav', $('tabs').offsetHeight + 'px'); r.setProperty('--tally', $('tallyStrip').offsetHeight + 'px'); });
['topbar', 'tallyStrip'].forEach(id => barSizes.observe($(id)));
{
  $('tab-hunt').onclick = () => showTab('hunt');
  $('tab-research').onclick = () => showTab('research');
  if (window.DIGMAP_CONFIG?.chatUrl) { $('tab-ask').hidden = false; $('tab-ask').onclick = () => showTab('ask'); $('chatSend').onclick = chatSend; $('chatNew').onclick = () => { chat = { id: uid(), messages: [] }; drawChat(); }; }
  $('prop').onchange = e => { LS.set('place', e.target.value); if (e.target.value) closeSheets(); const p = store.data.places[e.target.value]; if (p?.center) map.setView(p.center, 17); drawHunt(); };
  $('newprop').onclick = () => newPlace();
  $('dug').onclick = dug;
  $('dropNote').onclick = dropNote;
  $('startHunt').onclick = () => checklist('Start a hunt', START_STEPS, () => { logEvent('hunt_start'); toast('Happy hunting'); });
  $('endHunt').onclick = () => checklist('End the hunt', END_STEPS, () => { logEvent('hunt_end'); emit('hunt-ended', { place: currentPlace() }); groundReport(); });
  $('pastNear').onclick = pastNear;
  $('upload').onclick = () => $('file').click();
  $('file').onchange = e => { const f = e.target.files[0]; if (f) upload(f); e.target.value = ''; };
  $('showGaps').onchange = drawHunt; $('showLeads').onchange = drawHunt; $('showPast').onchange = drawHunt;
  $('pastFinds').onclick = pastMenu;
  $('saveArea').onclick = saveArea;
  ['q', 'fState', 'fType', 'fStars', 'fStatus', 'radius'].forEach(id => $(id).addEventListener('input', drawLeads));
  $('near').onclick = () => { closeSheets(); if (!here) { toast('Waiting for GPS. Step outside and try again in a moment.'); return; } geoFilter = { kind: 'near', lat: here.lat, lon: here.lon }; drawLeads(); fitAround(here.lat, here.lon); };
  $('route').onclick = startRoute;
  $('rList').onclick = openList; $('rFilters').onclick = () => openSheet('filterSheet'); $('rChip').onclick = clearGeo;
  $('fDone').onclick = () => closeSheet('filterSheet');
  $('fClear').onclick = () => { $('q').value = $('fState').value = $('fType').value = $('fStatus').value = ''; $('fStars').value = '0'; $('rUnchecked').checked = false; clearGeo(); };
  $('huntMore').onclick = $('placeChip').onclick = () => openSheet('moreSheet');
  $('scrim').onclick = closeSheets;
  document.querySelectorAll('.sheet').forEach(dragSheet);
  document.querySelectorAll('.sheet [data-close]').forEach(b => b.onclick = () => closeSheet(b.closest('.sheet').id));
  // An action in the More sheet puts the sheet away first, so its own window or the map shows.
  $('moreSheet').addEventListener('click', e => { if (e.target.closest('.acts button, #newprop, #saveArea')) closeSheet('moreSheet'); }, true);
  drawLooks($('moreSheet'));
  $('rHeat').onchange = () => drawResearchMap(); $('rUnchecked').onchange = drawLeads; $('rRough').onchange = () => drawResearchMap();
  $('fState').addEventListener('change', fitResearch);
  $('omHelp').onclick = organicHelp;
  $('rGo').onclick = () => goToCoords('rCoords', 'research'); $('rCoords').addEventListener('keydown', e => { if (e.key === 'Enter') goToCoords('rCoords', 'research'); });
  $('hGo').onclick = () => goToCoords('hCoords', 'hunt'); $('hCoords').addEventListener('keydown', e => { if (e.key === 'Enter') goToCoords('hCoords', 'hunt'); });
  window.addEventListener('online', () => $('net').textContent = ''); window.addEventListener('offline', () => $('net').textContent = 'No signal: saving on this phone');
  $('who').textContent = me ? me.name : '';
  $('help').onclick = () => dialog(`<h2>Help</h2>
    <div class="row"><button id="hTour" class="brass">Show me around again</button></div>
    <div class="row"><button id="hSites">Confirmed sites and route guesses</button></div>
    <h3>How Dig Map looks</h3><div data-looks></div>
    <div class="row"><button id="hReset">Start over as a new person</button></div>
    <p class="muted">Starting over only resets this phone (your name, color, swing and the tour). Everyone's hunts and finds stay on the shared map.</p>
    <div class="row"><button id="hClose">Close</button></div>`, b => {
      drawLooks(b);
      $('hSites').onclick = () => window.DigSites?.help();
      $('hTour').onclick = () => { logEvent('tour_again'); firstRun(true); };
      $('hReset').onclick = () => { logEvent('start_over'); ['me', 'tourDone', 'place', 'hiddenHunts', 'localdata'].forEach(k => { try { localStorage.removeItem('digmap.' + k); } catch {} }); location.reload(); };
      $('hClose').onclick = close;
    });
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
  initMap();
  initStore().then(() => { drawHunt(); if (LS.get('tourDone', false)) whatsNew(); else firstRun(); });
  loadLeads();
}
