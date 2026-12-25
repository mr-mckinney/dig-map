// Dig Map: confirmed sites (typed or pasted in batches) and route guesses between two of them.
// Reading the text is in coords.js and the route math in routes.js. This file is the screens.
//
// Saved in the family's private database only, never in the public repo:
//   sites  {lat, lon, note, start, end, unit, at, by, byName, edited, holdout, source}
//   routes {from, to, mode, at, by, byName, holdout, best}   (a saved pair; the route itself is worked out again when opened)
// holdout: the blind test must not be spoiled by a confirmed site sitting next to a held-back find, so everything within a mile
// shares one mark. A site near a held-back find or site is held back too; otherwise about one in three is, at random. Anything that
// trains the model must skip sites, finds and saved routes with holdout true. Guessed routes and stops are never evidence.
(() => {
const D = window.DigMap, C = window.DigCoords, G = window.DigRoutes, { esc } = D, $ = id => document.getElementById(id);
const COLORS = ['#ff5722', '#29b6f6', '#d500f9'], MILE = 1609.344;
const sites = () => Object.entries(D.store.data.sites || {}).map(([id, s]) => ({ id, ...s })).sort((a, b) => (a.start || '9').localeCompare(b.start || '9') || (a.at || 0) - (b.at || 0));
const site = id => D.store.data.sites[id] ? { id, ...D.store.data.sites[id] } : null;
const cut = (t, n) => t.length > n ? t.slice(0, n).replace(/\s+\S*$/, '') + '…' : t;
const title = s => cut((s.note || '').split(/[.;](?=\s|$)|\n/)[0].trim(), 48) || s.unit || `${s.lat.toFixed(4)}, ${s.lon.toFixed(4)}`;
const when = s => { // Nov 4 to 6, 1863
  if (!s.start) return ''; const a = D.niceDate(s.start), b = s.end ? D.niceDate(s.end) : ''; if (!b) return a;
  const x = /^(\w+) (\d+), (\d+)$/.exec(a), y = /^(\w+) (\d+), (\d+)$/.exec(b); return x && y && x[3] === y[3] ? `${x[1]} ${x[2]} to ${x[1] === y[1] ? '' : y[1] + ' '}${y[2]}, ${y[3]}` : `${a} to ${b}`; };
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

// ---------- the blind test ----------
function heldNear(lat, lon) { // true or false when something within a mile already carries a mark, else null
  let m = null;
  for (const x of [...Object.values(D.store.data.sites || {}), ...Object.values(D.store.data.finds).filter(f => f.past)]) if (typeof x.holdout === 'boolean' && D.dist([lat, lon], [x.lat, x.lon]) < MILE) { if (x.holdout) return true; m = false; }
  return m;
}
window.DigMapHooks.heldNear = (lat, lon) => { // for new past finds: follow a confirmed site close by, if there is one
  let m = null; for (const x of Object.values(D.store.data.sites || {})) if (typeof x.holdout === 'boolean' && D.dist([lat, lon], [x.lat, x.lon]) < MILE) { if (x.holdout) return true; m = false; } return m;
};

// ---------- adding a batch ----------
function addSites(text) {
  D.dialog(`<h2>Add confirmed sites</h2>
    <p>Put each site on its own line: the GPS spot, then your notes. Paste as many as you like.</p>
    <p class="exh muted">For example:</p>
    <pre class="ex">36.5219, -87.3594 camp on Miller's hill, 31st Ohio, Nov 4-6, 1863</pre>
    <pre class="ex">36.4880, -87.2101 two bullets and a button by the spring</pre>
    <label class="field"><textarea id="csT" rows="7" placeholder="Paste or type your list here" aria-label="Your list of sites"></textarea></label>
    <p class="muted">A date and a unit help it guess routes later, but you can leave them out.</p>
    <details><summary>Where do I get the GPS numbers?</summary>
      <p>In Google Maps, press and hold on the spot. The two numbers show in the search box at the top. Copy them and paste them here.</p>
      <p>Numbers from a handheld GPS work too, like N36 31.314 W087 21.564.</p></details>
    <label class="field"><span>Or pick a file (spreadsheet saved as CSV, or GPX, KML or KMZ)</span><input id="csF" type="file" accept=".csv,.txt,.tsv,.gpx,.kml,.kmz,text/csv,text/plain,application/gpx+xml,application/octet-stream"></label>
    <div class="row"><button id="csC">Cancel</button><button id="csGo" class="brass">Check my list</button></div>`, () => {
    $('csT').value = text || ''; $('csC').onclick = D.close;
    $('csF').onchange = async e => {
      const f = e.target.files[0]; if (!f) return;
      try { $('csT').value = /\.(gpx|kml|kmz)$/i.test(f.name) ? pins(await D.readFileAsGeo(f)) : await f.text(); if (!$('csT').value.trim()) D.toast('That file has no pins in it'); } catch { D.toast('That file could not be read'); }
    };
    $('csGo').onclick = () => { const t = $('csT').value, rows = C.parseSites(t); if (!rows.length) { D.toast('Paste or type a list first'); return; } if (rows.length > 300) { D.toast('Please add 300 sites or fewer at a time'); return; } check(rows, t); };
  });
}
function pins(gj) { return (gj.features || []).filter(f => f.geometry?.type === 'Point').map(f => `${f.geometry.coordinates[1]}, ${f.geometry.coordinates[0]} ${[f.properties?.name, f.properties?.desc || f.properties?.description].filter(Boolean).join('. ').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ')}`).join('\n'); }

function twin(r, i, rows) { // the same place and note, already saved or higher up in this list
  const same = s => s.lat != null && D.dist([r.lat, r.lon], [s.lat, s.lon]) < 15 && (s.note || '') === (r.note || '') && (s.start || '') === (r.start || '');
  return sites().some(same) ? 'You already saved this one.' : rows.slice(0, i).some(same) ? 'This is on your list twice.' : '';
}
function check(rows, text) {
  rows.forEach((r, i) => { r.twin = r.lat == null ? '' : twin(r, i, rows); r.on ??= r.lat != null && !r.twin; });
  const good = rows.filter(r => r.lat != null).length, bad = rows.length - good;
  const card = (r, i) => `<div class="sitecard${r.lat == null ? ' bad' : ''}" data-i="${i}"><div class="top">
      <input type="checkbox" data-on="${i}" aria-label="Save site ${i + 1}"${r.on ? ' checked' : ''}${r.lat == null ? ' disabled' : ''}>
      <div>${r.lat == null ? `<b class="warn">${esc(r.bad)}</b><br><span class="muted">${esc(r.line)}</span>` : `<b>${esc(r.note || 'No note')}</b><br><span class="muted">${r.lat.toFixed(5)}, ${r.lon.toFixed(5)}${r.start ? '<br>Date: ' + esc(when(r)) : ''}${r.unit ? '<br>Unit: ' + esc(r.unit) : ''}</span>${[...(r.warn || []), r.twin].filter(Boolean).map(w => `<br><span class="warn">${esc(w)}</span>`).join('')}`}</div>
      <button class="small" data-ed="${i}">${r.lat == null ? 'Fix' : 'Change'}</button></div><div class="edit" hidden></div></div>`;
  D.dialog(`<h2>Look these over</h2>
    <p>${good ? `${plural(good, 'site')} ready.` : 'None of these can be saved yet.'}${bad ? ` ${plural(bad, 'line')} need${bad === 1 ? 's' : ''} a fix.` : ''} Untick any you don't want.</p>
    ${rows.map(card).join('')}
    <div class="row"><button id="ckBack">Back</button><button id="ckSave" class="brass"></button></div>`, b => {
    const count = () => { const n = rows.filter(r => r.on && r.lat != null).length; $('ckSave').textContent = n ? `Save ${plural(n, 'site')}` : 'Nothing ticked'; $('ckSave').disabled = !n; }; count();
    b.querySelectorAll('[data-on]').forEach(x => x.onchange = () => { rows[+x.dataset.on].on = x.checked; count(); });
    b.querySelectorAll('[data-ed]').forEach(x => x.onclick = () => {
      const i = +x.dataset.ed, r = rows[i], box = x.closest('.sitecard').querySelector('.edit'); if (!box.hidden) { box.hidden = true; return; }
      box.hidden = false; box.innerHTML = fields(r, r.lat == null ? '' : `${r.lat}, ${r.lon}`) + '<button class="wide brass" data-ok>Use this</button>';
      box.querySelector('[data-ok]').onclick = () => { const v = readFields(box); if (!v) return; Object.assign(r, v, { bad: '', warn: [], on: true }); const y = b.parentElement.scrollTop; check(rows, text); b.parentElement.scrollTop = y; };
    });
    $('ckBack').onclick = () => addSites(text);
    $('ckSave').onclick = () => {
      const pick = rows.filter(r => r.on && r.lat != null), src = 'typed list';
      for (const r of pick) save(D.uid(), { lat: r.lat, lon: r.lon, note: r.note || '', start: r.start || '', end: r.end || '', unit: r.unit || '', source: src });
      D.logEvent('sites_added', { count: pick.length }); D.close(); D.showTab('hunt'); $('showSites').checked = true; draw();
      if (D.map) D.map.fitBounds(pick.map(r => [r.lat, r.lon]), { maxZoom: 15, padding: [50, 90] });
      D.alertBox(plural(pick.length, 'site') + ' saved', `They show as <b>green check marks</b> on the map. Tap one to read or change it.${sites().length > 1 ? ' To see how troops may have gone between two of them, tap <b>More</b>, then <b>Guess a route</b>.' : ''}`);
    };
  });
}
function save(id, v) {
  const old = D.store.data.sites[id] || {}, moved = !old.lat || D.dist([old.lat, old.lon], [v.lat, v.lon]) > 5;
  const rec = { ...old, ...v, at: old.at || Date.now(), by: old.by ?? (D.me?.id || ''), byName: old.byName ?? (D.me?.name || ''), edited: Date.now() };
  if (typeof old.holdout !== 'boolean') rec.holdout = heldNear(v.lat, v.lon) ?? Math.random() < 1 / 3;
  else if (moved && heldNear(v.lat, v.lon)) rec.holdout = true;
  D.put('sites', id, rec);
}
const dateIn = d => /^\d{4}$/.test(d || '') ? d : d ? D.niceDate(d) : '';
const fields = (r, gps) => `<label class="field"><span>GPS spot</span><input type="text" data-f="gps" value="${esc(gps)}" placeholder="36.5219, -87.3594"></label>
    <label class="field"><span>Notes</span><textarea rows="3" data-f="note">${esc(r.note || '')}</textarea></label>
    <div class="two"><label class="field"><span>First day there</span><input type="text" data-f="start" value="${esc(dateIn(r.start))}" placeholder="Nov 4, 1863"></label>
    <label class="field"><span>Last day there</span><input type="text" data-f="end" value="${esc(dateIn(r.end))}" placeholder="Nov 6, 1863"></label></div>
    <label class="field"><span>Unit</span><input type="text" data-f="unit" value="${esc(r.unit || '')}" placeholder="31st Ohio Infantry"></label>`;
function readFields(box) {
  const v = k => box.querySelector(`[data-f="${k}"]`).value.trim(), s = C.findSpot(v('gps')) || null, a = C.findDates(v('start')), b = C.findDates(v('end'));
  if (!s) { D.toast('Type the GPS spot like 36.5219, -87.3594'); return null; }
  if (s.lat < 24 || s.lat > 50 || s.lon < -125 || s.lon > -66) { D.toast("That spot isn't in the United States"); return null; }
  if (v('start') && !a.start) { D.toast('Type the first day like Nov 4, 1863'); return null; }
  if (v('end') && !b.start) { D.toast('Type the last day like Nov 6, 1863'); return null; }
  const end = b.end || b.start || a.end; if (end && a.start && C.span(end)[1] < C.span(a.start)[0]) { D.toast('The last day is before the first day'); return null; }
  return { lat: s.lat, lon: s.lon, note: v('note'), start: a.start || b.start, end: a.start && end && end !== a.start ? end : '', unit: v('unit') };
}
function edit(id) {
  const s = site(id); if (!s) return;
  D.dialog(`<h2>Change this site</h2>${fields(s, `${s.lat}, ${s.lon}`)}<div class="row"><button id="seC">Cancel</button><button id="seS" class="brass">Save</button></div>`, b => {
    $('seC').onclick = D.close; $('seS').onclick = () => { const v = readFields(b); if (!v) return; save(id, v); D.logEvent('site_changed', { site: id }); D.close(); D.toast('Saved'); };
  });
}

// ---------- on the maps ----------
let layer = null, rlayer = null, routeLayer = null, pick = null, banner = null;
const pinIcon = end => L.divIcon({ className: '', iconSize: [30, 30], iconAnchor: [15, 15], popupAnchor: [0, -14], html: `<div class="sitepin${end ? ' end' : ''}">✓</div>` });
function popup(s) {
  return `<b>Confirmed site</b><br>${esc(s.note || 'No note')}${s.start ? `<br><b>Date:</b> ${esc(when(s))}` : ''}${s.unit ? `<br><b>Unit:</b> ${esc(s.unit)}` : ''}<br><span class="muted">${s.lat.toFixed(5)}, ${s.lon.toFixed(5)}${s.byName ? '. Added by ' + esc(s.byName) : ''}</span>
    <br><button class="small brass" data-sroute="${esc(s.id)}" style="margin-top:8px;width:100%">Guess a route from here</button>
    <div class="bar"><button class="small" data-sedit="${esc(s.id)}" style="flex:1">Change</button><button class="small" data-sdel="${esc(s.id)}" style="flex:1">Remove</button></div>`;
}
function draw() {
  const show = $('showSites').checked, ends = shown ? [shown.from.id, shown.to.id] : [];
  for (const [m, get, set] of [[D.map, () => layer, v => layer = v], [D.rmap, () => rlayer, v => rlayer = v]]) {
    if (!m) continue; if (!get()) { m.createPane('sites').style.zIndex = 640; set(L.layerGroup().addTo(m)); m.on('popupopen', bindPopup); }
    if (m._popup?.isOpen() && m._popup.getElement()?.querySelector('[data-sroute]')) continue; // don't shut one someone is reading
    get().clearLayers(); if (!show) continue;
    for (const s of sites()) L.marker([s.lat, s.lon], { pane: 'sites', icon: pinIcon(ends.includes(s.id)), title: title(s) }).on('click', () => pinTap(m, s)).addTo(get());
  }
}
// Pins that sit on top of each other: ask which one.
function pinTap(m, s) {
  const p = m.latLngToContainerPoint([s.lat, s.lon]), pile = sites().filter(o => m.latLngToContainerPoint([o.lat, o.lon]).distanceTo(p) < 22 && !(pick && o.id === pick.from)), go = o => { if (pick) tapped(o.id); else L.popup({ offset: [0, -12] }).setLatLng([o.lat, o.lon]).setContent(popup(o)).openOn(m); };
  if (pile.length < 2) { go(pile[0] || s); return; }
  D.dialog(`<h2>Which one?</h2><p>${pile.length} confirmed sites are close together here.</p>${pile.map(o => `<button class="leadcard" data-pk="${esc(o.id)}"><b>${esc(title(o))}</b><span class="muted">${esc([when(o), o.unit].filter(Boolean).join('. ') || 'No date')}</span></button>`).join('')}<div class="row"><button id="pkC">Cancel</button></div>`, b => { $('pkC').onclick = D.close; b.querySelectorAll('[data-pk]').forEach(x => x.onclick = () => { D.close(); go(site(x.dataset.pk)); }); });
}
function bindPopup(e) {
  const el = e.popup.getElement(), q = k => el?.querySelector(`[data-${k}]`), m = e.target; if (!q('sroute')) return; const id = q('sroute').dataset.sroute;
  q('sedit').onclick = () => { m.closePopup(); edit(id); };
  q('sdel').onclick = async () => { if (!confirm('Remove this confirmed site for everyone?')) return; m.closePopup(); if (shown && [shown.from.id, shown.to.id].includes(id)) clearRoute(); for (const [rid, r] of Object.entries(D.store.data.routes || {})) if (r.from === id || r.to === id) await D.del('routes', rid); await D.del('sites', id); D.logEvent('site_removed', { site: id }); draw(); D.toast('Site removed'); };
  q('sroute').onclick = () => { m.closePopup(); if (sites().length < 2) { chooser(); return; } D.showTab('hunt'); startPick(id); };
}
function startPick(from) {
  endPick(); D.closeSheets(); $('showSites').checked = true; draw(); pick = { from };
  banner = document.createElement('div'); banner.className = 'pinbanner'; banner.innerHTML = '<span></span><button class="small">Cancel</button>';
  $('map').appendChild(banner); L.DomEvent.disableClickPropagation(banner); banner.querySelector('button').onclick = endPick; say();
  const c = from ? site(from) : null, near = sites().filter(x => !c || D.dist([c.lat, c.lon], [x.lat, x.lon]) < 150 * MILE); // the ones it could be, all in view
  if (near.length) D.map.fitBounds(near.map(x => [x.lat, x.lon]), { paddingTopLeft: [40, 110], paddingBottomRight: [40, 120], maxZoom: 14, animate: false });
  function say() { banner.querySelector('span').textContent = pick.from ? 'Now tap the other green check mark' : 'Tap the first green check mark'; } pick.say = say;
}
function endPick() { pick = null; banner?.remove(); banner = null; }
function tapped(id) { if (!pick.from) { pick.from = id; pick.say(); return; } if (id === pick.from) { D.toast('Tap a different one'); return; } const a = pick.from; endPick(); chooser(a, id); }

// ---------- picking two sites ----------
function inOrder(a, b) { const x = C.span(a.start), y = C.span(b.start); return x && y && y[0] < x[0] ? [b, a] : [a, b]; }
function chooser(a, b) {
  const all = sites();
  if (all.length < 2) { D.dialog(`<h2>Guess a route</h2><p>This draws the ways troops may have gone between two confirmed sites. ${all.length ? 'You have one so far, so add at least one more.' : 'Add your confirmed sites first.'}</p><div class="row"><button id="rcC">Cancel</button><button id="rcA" class="brass">Add confirmed sites</button></div>`, () => { $('rcC').onclick = D.close; $('rcA').onclick = () => addSites(); }); return; }
  if (a && b) [a, b] = inOrder(site(a), site(b)).map(s => s.id);
  const opt = sel => `<option value="">Pick a site</option>` + all.map(s => `<option value="${esc(s.id)}"${s.id === sel ? ' selected' : ''}>${esc((s.start ? D.niceDate(s.start) + ': ' : 'No date: ') + title(s))}</option>`).join('');
  const saved = Object.entries(D.store.data.routes || {}).filter(([, r]) => site(r.from) && site(r.to)).sort((x, y) => (site(x[1].from).start || '9').localeCompare(site(y[1].from).start || '9'));
  D.dialog(`<h2>Guess a route</h2>
    <p>Pick two confirmed sites, the earlier one first.</p>
    <label class="field"><span>They were here first</span><select id="rcF">${opt(a)}</select></label><div id="rcFd"></div>
    <label class="field"><span>Then they were here</span><select id="rcT">${opt(b)}</select></label><div id="rcTd"></div>
    <button id="rcTap" class="wide">Pick them on the map instead</button>
    <label class="field"><span>How did they travel?</span><select id="rcM"><option value="foot">On foot, with wagons</option><option value="horse">On horseback</option></select></label>
    <div class="row"><button id="rcC">Cancel</button><button id="rcGo" class="brass">Guess the route</button></div>
    ${saved.length ? `<h3>Routes you saved</h3>${saved.map(([id, r]) => `<button class="leadcard" data-sv="${esc(id)}"><b>${esc(title(site(r.from)))} to ${esc(title(site(r.to)))}</b><span class="muted">${esc([when(site(r.from)), when(site(r.to))].filter(Boolean).join(', then ') || 'No dates')}${r.byName ? '. Saved by ' + esc(r.byName) : ''}</span></button>`).join('')}` : ''}`, bx => {
    const dates = (sel, box) => { const s = site($(sel).value); $(box).innerHTML = !s || s.start ? '' : `<label class="field"><span>This site has no date. Add one if you know it.</span><input type="text" data-d="${esc(s.id)}" placeholder="Nov 4, 1863"></label>`; if (s && /cav|mounted|rangers/i.test(s.unit || '')) $('rcM').value = 'horse'; };
    $('rcF').onchange = () => dates('rcF', 'rcFd'); $('rcT').onchange = () => dates('rcT', 'rcTd'); dates('rcF', 'rcFd'); dates('rcT', 'rcTd');
    $('rcC').onclick = D.close; $('rcTap').onclick = () => { D.close(); D.showTab('hunt'); startPick($('rcF')?.value || ''); };
    bx.querySelectorAll('[data-sv]').forEach(x => x.onclick = () => { const r = D.store.data.routes[x.dataset.sv]; run(r.from, r.to, r.mode); });
    $('rcGo').onclick = () => {
      const f = $('rcF').value, t = $('rcT').value; if (!f || !t) { D.toast('Pick both sites first'); return; } if (f === t) { D.toast('Pick two different sites'); return; }
      const typed = []; for (const i of bx.querySelectorAll('[data-d]')) if (i.value.trim()) { const d = C.findDates(i.value); if (!d.start) { D.toast('Type the date like Nov 4, 1863'); i.focus(); return; } typed.push([i.dataset.d, d]); }
      for (const [id, d] of typed) save(id, { ...D.store.data.sites[id], start: d.start, end: d.end });
      const mode = $('rcM').value, A = site(f), B = site(t), order = G.timing(A, B).order;
      if (order === 'wrong') { D.dialog(`<h2>Those dates run the other way</h2><p><b>${esc(title(B))}</b> (${esc(when(B))}) comes before <b>${esc(title(A))}</b> (${esc(when(A))}).</p><div class="row"><button id="owB">Back</button><button id="owS" class="brass">Switch them</button></div>`, () => { $('owB').onclick = () => chooser(f, t); $('owS').onclick = () => run(t, f, mode); }); return; }
      run(f, t, mode);
    };
  });
}

// ---------- working it out ----------
const tiles = new Map(); let data = null;
async function loadTile(z, x, y) { // one picture of the ground, as raw pixels
  const k = `${z}/${x}/${y}`; if (tiles.has(k)) return tiles.get(k);
  let r = null; for (let i = 0; i < 2 && !r?.ok; i++) { const stop = new AbortController(), t = setTimeout(() => stop.abort(), 20000); try { r = await fetch(`https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${k}.png`, { signal: stop.signal }); } catch { r = null; } clearTimeout(t); }
  if (!r?.ok) return null;
  const img = await createImageBitmap(await r.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' }), c = document.createElement('canvas'); c.width = c.height = 256;
  const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0); const d = g.getImageData(0, 0, 256, 256).data; tiles.set(k, d); if (tiles.size > 60) tiles.delete(tiles.keys().next().value); return d;
}
const pause = () => new Promise(r => setTimeout(r, 0));
let shown = null; // {from, to, mode, res, on: which route, stops: {}}
let job = 0;
async function run(fid, tid, mode) {
  const from = site(fid), to = site(tid), mine = ++job; if (!from || !to) return;
  D.dialog(`<h2>Working out the ways they could have gone</h2><p id="rgP" role="status">Reading the shape of the ground…</p><p class="muted">This can take up to a minute on a slow signal.</p><div class="row"><button id="rgStop">Cancel</button></div>`, () => { $('rgStop').onclick = () => { job++; D.close(); }; });
  let res; const opts = { from, to, mode, leads: D.leads.filter(l => l.lat), loadTile, pause, tick: n => { if ($('rgP')) $('rgP').textContent = `Reading the shape of the ground, piece ${n}…`; } };
  try {
    if (!data) data = await (await fetch('route-data.json')).json(); opts.data = data;
    res = await G.guess(opts);
  } catch (e) {
    if (mine !== job) return; console.warn(e);
    const [h, p] = e.code === 'far' ? ['Those two are too far apart', `They're about ${Math.round(e.miles)} miles apart, and this works up to 150. Add a confirmed site in between, then do it in two parts.`] : e.code === 'close' ? ['Those two are right next to each other', "They're less than half a mile apart, so there's no route to guess."] : ['It needs a signal', "I couldn't load the shape of the ground. Try again when you have a better signal. After it works once, the same two sites work without one."];
    D.dialog(`<h2>${h}</h2><p>${esc(p)}</p><div class="row"><button id="rgB" class="brass">Back</button></div>`, () => { $('rgB').onclick = () => chooser(fid, tid); }); return;
  }
  if (mine !== job) return; D.close();
  if (!res.routes.length) { D.alertBox('No way found', "I couldn't find a way between those two."); return; }
  shown = { from, to, mode, res, on: 0, stops: {}, opts }; D.logEvent('route_guess', { from: fid, to: tid, mode, best: res.routes[0].name });
  D.showTab('hunt'); draw(); panel(); $('routePanel').classList.add('half'); D.openSheet('routePanel'); drawRoute(true); findStops();
}
async function findStops() {
  const s = shown, i = s.on; if (s.stops[i]) return; s.stops[i] = 'busy'; panelStops();
  await pause(); try { s.stops[i] = await G.stops(s.res.routes[i], s.res, s.opts); } catch (e) { console.warn(e); s.stops[i] = Object.assign([], { lost: true }); }
  if (shown === s) { if (s.on === i) panelStops(); drawRoute(); }
}

// ---------- drawing a guess ----------
function drawRoute(fit) {
  if (!D.map) return; if (!routeLayer) { D.map.createPane('guess').style.zIndex = 395; routeLayer = L.layerGroup().addTo(D.map); } routeLayer.clearLayers(); if (!shown) return;
  const { routes } = shown.res;
  [...routes.keys()].filter(i => i !== shown.on).concat(shown.on).forEach(i => {
    const r = routes[i], on = i === shown.on, tap = () => choose(i);
    L.polyline(r.pts, { pane: 'guess', color: '#fff', weight: on ? 10 : 6, opacity: on ? .9 : .5 }).on('click', tap).addTo(routeLayer);
    L.polyline(r.pts, { pane: 'guess', color: COLORS[i], weight: on ? 6 : 4, opacity: on ? 1 : .75, dashArray: '12 9' }).on('click', tap).addTo(routeLayer);
  });
  const st = shown.stops[shown.on]; if (Array.isArray(st)) st.forEach((s, i) => L.marker([s.lat, s.lon], { pane: 'sites', icon: L.divIcon({ className: '', iconSize: [28, 28], iconAnchor: [14, 14], html: `<div class="stoppin">${i + 1}</div>` }), title: `Likely stop ${i + 1}` }).on('click', () => { D.openSheet('routePanel'); const el = $('routeBody').querySelector(`[data-stop="${i}"]`); el?.scrollIntoView({ block: 'nearest' }); }).addTo(routeLayer));
  if (fit) fitTo(routes.flatMap(r => r.pts));
}
function fitTo(pts, max) { const h = D.map.getSize().y, half = $('routePanel').hidden ? 0 : Math.max(0, h - ($('routePanel').getBoundingClientRect().top - D.map.getContainer().getBoundingClientRect().top)); D.map.fitBounds(pts, { paddingTopLeft: [56, 56], paddingBottomRight: [36, Math.min(half, h * .7) + 24], maxZoom: max || 15, animate: false }); }
function choose(i) { if (!shown) return; if (shown.on !== i) { shown.on = i; panel(); drawRoute(); findStops(); } if ($('routePanel').hidden) D.openSheet('routePanel'); }
function clearRoute() { shown = null; job++; routeLayer?.clearLayers(); $('routeChip').hidden = true; if (!$('routePanel').hidden) D.closeSheet('routePanel'); draw(); }
D.onSheetClose('routePanel', () => { if (shown) $('routeChip').hidden = false; });
new MutationObserver(() => { if (!$('routePanel').hidden) $('routeChip').hidden = true; }).observe($('routePanel'), { attributes: true, attributeFilter: ['hidden'] });

const SRC = { usual: 'https://www.civilwarmed.org/quick-facts/onthego/', army: 'https://www.armyheritage.org/wp-content/uploads/ref-bibs/subjects/Marching/Marching%20Rates.pdf' };
const link = (u, t) => /^https:\/\//.test(u || '') ? `<a href="${esc(u)}" target="_blank" rel="noopener">${t}</a>` : '';
const leadBtn = (l, t) => `<button class="lnk" data-lead="${esc(l.id)}">${esc(t || G.short(l) || 'this lead')}</button>`;
const len = m => m < 400 ? `${Math.max(10, Math.round(m * 1.0936 / 10) * 10)} yards` : `${(m / MILE).toFixed(1)} miles`;
const byId = id => D.leads.find(l => l.id === id);
const names = a => a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1];
function why(r) {
  const { res, mode } = shown, o = [], many = res.routes.length > 1;
  if (r.same.length) o.push(`<b>The same troops are on record along it:</b> ${r.same.slice(0, 5).map(x => `${leadBtn(x.l)} (${esc(D.niceDate(x.l.date))})`).join(', ')}.`);
  for (const q of r.roads.slice(0, 3)) { const ls = q.e.map(byId).filter(l => l?.url).slice(0, 2); o.push(`Follows the <b>${esc(q.n)}</b> for about ${plural(Math.max(1, Math.round(q.miles)), 'mile')}. ${q.c} of our leads name it${ls.length ? `, like ${ls.map(l => leadBtn(l)).join(' and ')}` : ''}.`); }
  if (!r.roads.length) o.push('It keeps to the easiest ground. None of the main roads I know of go this way, so they would have used smaller roads.');
  const by = new Map(); for (const x of r.crossings) if (x.at || x.road || x.s >= 3) { const k = x.river; if (!by.has(k)) by.set(k, []); by.get(k).push(x); } // a winding river is one line, not five
  for (const [river, xs] of [...by].sort((a, b) => b[1][0].s - a[1][0].s).slice(0, 4).sort((a, b) => a[1][0].m - b[1][0].m)) if (xs.length > 1 && river !== 'a river') {
    const at = [...new Set(xs.map(x => x.at).filter(Boolean))].slice(0, 3);
    o.push(`Crosses ${riverName(river)} ${xs.length === 2 ? 'twice' : xs.length + ' times'}, because it winds.${at.length ? ` Old crossings along the way: ${esc(names(at))}.` : ''}${xs.some(x => !x.at && !x.road) ? ' At least one of these has no ford or ferry I know of, which counts against it.' : ''}`);
  } else for (const x of xs.slice(0, 1)) o.push(x.lead ? `Crosses ${riverName(x.river)} at <b>${esc(x.at)}</b>, named in ${leadBtn(x.lead, 'this lead')}.` : x.at ? `Crosses ${riverName(x.river)} near <b>${esc(x.at)}</b>, an old crossing on the federal place-name list.` : x.road ? `Crosses ${riverName(x.river)} where the ${esc(x.road.replace(/\s*\(.*\)$/, ''))} did.` : `Crosses ${riverName(x.river)} where I know of no ford or ferry. That counts against it.`);
  if (r.gaps.length) o.push(`Goes through or close by ${esc(names(r.gaps.map(x => x.n)))}.`);
  const least = many && r.upFt === Math.min(...res.routes.map(x => x.upFt)), most = many && r.upFt === Math.max(...res.routes.map(x => x.upFt));
  if (r.upFt > 0) o.push(`Climbs about ${r.upFt.toLocaleString('en-US')} feet in all${least ? ', the least of these' : most ? ', the most of these' : ''}.`);
  o.push(esc(r.pace.say) + (r.pace.perDay && mode !== 'horse' ? ` ${link(r.pace.perDay > 13 ? SRC.army : SRC.usual, 'Source')}` : ''));
  if (r.others.length) o.push(`Others were along it around those days: ${r.others.slice(0, 4).map(x => `${leadBtn(x.l)} (${esc(D.niceDate(x.l.date))})`).join(', ')}.`);
  if (r.more > 0) o.push(`${plural(r.more, 'more lead')} from other dates ${r.more === 1 ? 'sits' : 'sit'} within 2 miles of it.`);
  return o;
}
const riverName = n => n === 'a river' ? 'a small river' : 'the ' + esc(n);
function cannot() {
  const { res, from, to } = shown, o = [], t = res.t, mid = [(from.lat + to.lat) / 2, (from.lon + to.lon) / 2];
  o.push("<b>Old roads:</b> I couldn't find a free map of 1860s roads that a computer can follow. I drew the main ones straight from town to town, so they can be a mile or two off. Farm lanes and small roads aren't there at all.");
  o.push("<b>The ground is today's.</b> Lakes, dams and road cuts made since the war are still in it.");
  o.push(`<b>How close:</b> I checked the ground in squares of about ${len(res.cell)}, so the line is a path to search along, not an exact track.`);
  if (t.wide) o.push('<b>Other troops:</b> with dates this far apart, I left out who else was around.'); else if (!t.known) o.push('<b>Dates:</b> without a date on both sites, I can\'t check how fast they went or which other troops were around.'); else if (!t.exact) o.push('<b>Dates:</b> a day, month and year on both sites would let me check their speed.');
  if (!res.unit) o.push("<b>Unit:</b> with a unit on either site, I'd look for the same troops in between.");
  o.push(`<b>Check it against an old map:</b> ${link(`https://ngmdb.usgs.gov/topoview/viewer/#10/${mid[0].toFixed(3)}/${mid[1].toFixed(3)}`, 'free old survey maps')}. Most start in the 1880s or later, but many wartime roads are still on them.`);
  return o;
}
function panel() {
  const { from, to, res, on } = shown, r = res.routes[on], saved = savedId();
  $('routeBody').innerHTML = `<div class="rg-guess"><b>These are guesses, not records.</b> They come from the lay of the land, the main roads and your leads.</div>
    <p style="margin:6px 0"><b>${esc(title(from))}</b>${from.start ? ` <span class="muted">(${esc(when(from))})</span>` : ''}<br>to <b>${esc(title(to))}</b>${to.start ? ` <span class="muted">(${esc(when(to))})</span>` : ''}</p>
    ${res.routes.map((x, i) => `<button class="rgcard${i === on ? ' on' : ''}" data-r="${i}" aria-pressed="${i === on}"><i style="background:${COLORS[i]}"></i><span style="flex:1"><b>${esc(x.name)}</b>${Math.round(x.miles)} miles · <span class="stars" title="${x.stars} of 5">${D.stars(x.stars)}</span></span></button>`).join('')}
    ${res.routes.length === 1 ? '<p class="muted">Every other way I tried came out nearly the same as this one.</p>' : ''}
    <h3>Why ${res.routes.length > 1 ? 'this one' : 'this way'}</h3><ul class="rgwhy">${why(r).map(x => `<li>${x}</li>`).join('')}</ul>
    <h3>Where they may have stopped</h3><div id="rgStops"></div>
    <h3>What I couldn't check</h3><ul class="rgwhy">${cannot().map(x => `<li>${x}</li>`).join('')}</ul>
    <p class="muted">Stars show how sure I am. A route never gets more than 3 unless the same troops are on record along it, and never 5.</p>
    <div class="row"><button id="rgSave"${saved ? '' : ' class="brass"'}>${saved ? 'Remove from saved routes' : 'Save this route for everyone'}</button><button id="rgClear">Take it off the map</button></div>
    <p class="muted" style="font-size:13px">Shape of the ground: Terrain Tiles on AWS, from U.S. Geological Survey 3DEP, SRTM and GMTED2010 data. Rivers and place names: U.S. Geological Survey.</p>`;
  const b = $('routeBody'); b.querySelectorAll('[data-r]').forEach(x => x.onclick = () => choose(+x.dataset.r));
  $('rgClear').onclick = clearRoute;
  $('rgSave').onclick = async () => { const id = savedId(); if (id) { await D.del('routes', id); D.toast('Removed'); } else { D.put('routes', D.uid(), { from: from.id, to: to.id, mode: shown.mode, at: Date.now(), by: D.me?.id || '', byName: D.me?.name || '', holdout: !!(from.holdout || to.holdout), best: { name: res.routes[0].name, miles: Math.round(res.routes[0].miles), stars: res.routes[0].stars } }); D.toast('Saved. Find it under Guess a route.'); } const y = b.scrollTop; panel(); b.scrollTop = y; };
  panelStops(); bindLeads(b);
}
function bindLeads(b) { b.querySelectorAll('[data-lead]').forEach(x => x.onclick = () => { const l = byId(x.dataset.lead); if (l) D.openLead(l); }); }
const savedId = () => Object.entries(D.store.data.routes || {}).find(([, r]) => r.from === shown.from.id && r.to === shown.to.id && r.mode === shown.mode)?.[0];
function stopHTML(s, i, r) {
  const day = s.when ? `, night of ${esc(D.niceDate(s.when))}` : '', park = D.leads.find(l => l.protected && l.lat && D.dist([l.lat, l.lon], [s.lat, s.lon]) < 1600);
  let t;
  if (s.lead) t = `<b>Stop ${i + 1}${day}</b> <span class="stars" title="${s.stars} of 5">${D.stars(s.stars)}</span><br>${leadBtn(s.lead)}, already on your leads (${esc(D.niceDate(s.lead.date))}). ${s.same ? 'The same troops are on record here.' : `Other troops used it around then${s.lead.unit ? ': ' + esc(cut(s.lead.unit, 70)) : ''}.`}`;
  else {
    const w = s.water < 700 ? `Fresh water about ${len(s.water)} away${s.waterName ? `, on or near ${esc(s.waterName)}` : ', in a creek or hollow'}` : '', sp = s.spring ? `${esc(s.spring)} is about ${len(s.springM)} away` : '';
    t = `<b>Stop ${i + 1}${day}</b> <span class="stars" title="${s.stars} of 5">${D.stars(s.stars)}</span><br>${[w, sp].filter(Boolean).join('. ')}. ${s.south ? `It's raised ground on the south side of a hill, about ${Math.max(5, Math.round(s.above / 5) * 5)} feet above the water, with the hill rising ${Math.round(s.rise / 10) * 10} feet behind it.${s.winter ? ' That counts most in cold months.' : ''}` : `It's ${s.slope < .04 ? 'nearly flat' : 'gently sloping'} ground about ${Math.max(5, Math.round(s.above / 5) * 5)} feet above the water. I found nothing better on the south side of a hill here.`} About ${len(s.road)} from the route.`;
  }
  return `<div class="rgstop" data-stop="${i}">${t}${park ? `<br><span class="warn">Check the land rules here: a lead close by is marked "${esc(cut(park.protected, 90))}"</span>` : ''}<div class="bar"><button class="small" data-see="${i}">Show on the map</button><button class="small" data-copy="${s.lat.toFixed(5)}, ${s.lon.toFixed(5)}">Copy GPS spot</button></div></div>`;
}
function panelStops() {
  const box = $('rgStops'); if (!box || !shown) return; const st = shown.stops[shown.on], r = shown.res.routes[shown.on];
  if (st === 'busy' || !st) { box.innerHTML = '<p class="muted" role="status">Looking for water and good camp ground…</p>'; return; }
  box.innerHTML = st.length ? `<p class="muted">Spaced at a day's ${shown.mode === 'horse' ? 'ride' : 'march'} apart. Unless a stop is one of your leads, it's my pick from the ground alone: water first, then raised ground on the south side of a hill.</p>${st.map((s, i) => stopHTML(s, i, r)).join('')}` : st.lost ? '<p class="muted">I couldn\'t load the ground close up. Try again with a better signal.</p>' : '<p>It\'s short enough that they likely went straight through.</p>';
  if (st.length && st.lost) box.innerHTML += '<p class="muted">Some stops are missing because the ground wouldn\'t load.</p>';
  box.querySelectorAll('[data-see]').forEach(x => x.onclick = () => { const s = st[+x.dataset.see]; $('routePanel').classList.add('half'); fitTo([[s.lat, s.lon], [s.lat, s.lon]], 15); }); bindLeads(box);
}

function help() {
  D.dialog(`<h2>Confirmed sites and route guesses</h2>
    <h3>Add a list of sites</h3><ol><li>On <b>Hunting</b>, tap <b>More</b>, then <b>Add confirmed sites</b>.</li><li>Paste your list, one site to a line: the GPS spot, then your notes.</li><li>Tap <b>Check my list</b>, look it over, then tap <b>Save</b>.</li></ol>
    <p>They show as green check marks. Only the family sees them.</p>
    <h3>Guess a route</h3><ol><li>Tap a green check mark, then <b>Guess a route from here</b>.</li><li>Tap the other green check mark.</li><li>Tap <b>Guess the route</b>.</li></ol>
    <p>It needs a signal the first time. The dashed lines are guesses, not records.</p>
    <div class="row"><button id="shC" class="brass">Got it</button></div>`, () => { $('shC').onclick = D.close; });
}

// ---------- wiring ----------
$('addSites').onclick = () => addSites(); $('guessRoute').onclick = () => chooser(); $('showSites').onchange = draw;
$('routeChip').innerHTML = '<button id="rchO">Route guess</button><button id="rchX" aria-label="Take the route off the map">✕</button>';
$('rchO').onclick = () => { if (shown) D.openSheet('routePanel'); }; $('rchX').onclick = clearRoute;
window.addEventListener('digmap:hunt-drawn', draw); window.addEventListener('digmap:research-map', draw);
window.DigSites = { help, add: addSites, guess: chooser, run };
draw();
})();
