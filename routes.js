// Dig Map: guesses how troops marched from one confirmed site to another. No screen code here, so it can be tested on its own
// (tools/test_routes.mjs). sites.js draws the answer.
//
// How it works: the ground between the two sites is cut into squares using elevation pictures (AWS Terrain Tiles, from USGS data).
// Each square costs more when it's steep or needs a river crossed, and less along a main period road or railroad (route-data.json).
// Known fords, ferries, bridges and road crossings make a river cheap to cross. The cheapest way across is the first guess; the
// others come from making that way dearer and looking again, and from leads for the same unit dated in between.
// Everything here is a guess from today's ground and town-to-town road lines, and the app says so.
(() => {
const RAD = Math.PI / 180, MI = 1609.344, FT = 3.28084;
const dist = (a, b) => { const x = Math.sin((b[0] - a[0]) * RAD / 2) ** 2 + Math.cos(a[0] * RAD) * Math.cos(b[0] * RAD) * Math.sin((b[1] - a[1]) * RAD / 2) ** 2; return 12742000 * Math.asin(Math.sqrt(x)); };
const px = (lat, lon, z) => { const n = 256 * 2 ** z, s = Math.sin(lat * RAD); return [(lon + 180) / 360 * n, (.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n]; };
const ll = (x, y, z) => { const n = 256 * 2 ** z; return [Math.atan(Math.sinh(Math.PI * (1 - 2 * y / n))) / RAD, x / n * 360 - 180]; };
const mppx = (lat, z) => 156543.03392 * Math.cos(lat * RAD) / 2 ** z;
function decode(s) { const o = []; let i = 0, a = 0, b = 0; while (i < s.length) for (const w of [0, 1]) { let r = 0, sh = 0, c; do { c = s.charCodeAt(i++) - 63; r |= (c & 31) << sh; sh += 5; } while (c >= 32); const v = r & 1 ? ~(r >> 1) : r >> 1; if (w) { b += v; o.push([a / 1e4, b / 1e4]); } else a += v; } return o; }
class Heap { // smallest first
  constructor() { this.k = []; this.v = []; }
  get size() { return this.k.length; }
  push(k, v) { const K = this.k, V = this.v; let i = K.length; K.push(k); V.push(v); while (i) { const p = (i - 1) >> 1; if (K[p] <= k) break; K[i] = K[p]; V[i] = V[p]; i = p; } K[i] = k; V[i] = v; }
  pop() { const K = this.k, V = this.v, out = V[0]; this.top = K[0]; const k = K.pop(), v = V.pop(), n = K.length; if (n) { let i = 0; for (;;) { let c = 2 * i + 1; if (c >= n) break; if (c + 1 < n && K[c + 1] < K[c]) c++; if (K[c] >= k) break; K[i] = K[c]; V[i] = V[c]; i = c; } K[i] = k; V[i] = v; } return out; }
}

// ---------- ground ----------
async function elevation(x0, y0, w, h, z, loadTile, tick) { // grid of meters, from terrarium pictures
  const E = new Float32Array(w * h).fill(NaN), jobs = []; let done = 0, lost = 0;
  for (let ty = Math.floor(y0 / 256); ty <= Math.floor((y0 + h - 1) / 256); ty++) for (let tx = Math.floor(x0 / 256); tx <= Math.floor((x0 + w - 1) / 256); tx++) jobs.push([tx, ty]);
  const run = async () => { for (let j; (j = jobs.shift());) { const [tx, ty] = j; let d = null; try { d = await loadTile(z, tx, ty); } catch {} tick?.(++done);
    if (!d) { lost++; continue; }
    for (let y = Math.max(0, ty * 256 - y0); y < Math.min(h, ty * 256 + 256 - y0); y++) for (let x = Math.max(0, tx * 256 - x0); x < Math.min(w, tx * 256 + 256 - x0); x++) { const i = ((y + y0 - ty * 256) * 256 + x + x0 - tx * 256) * 4; E[y * w + x] = d[i] * 256 + d[i + 1] + d[i + 2] / 256 - 32768; } } };
  await Promise.all(Array.from({ length: 6 }, run));
  if (lost) { const e = new Error('ground'); e.code = 'ground'; throw e; }
  return E;
}

// River crossings cost this many extra meters of marching, by size of the river (2 = big creek, 3 = small river, 5 = the Cumberland).
const CROSS = { 2: 120, 3: 1200, 4: 5000, 5: 14000, 6: 30000 };
const ROAD = { pike: .5, road: .6, rail: .8 };
const climbCost = { foot: s => 1 + 5 * s + 110 * s * s, horse: s => 1 + 3 * s + 60 * s * s };

async function ground({ from, to, data, leads, loadTile, tick }) {
  const A = [from.lat, from.lon], B = [to.lat, to.lon], D = dist(A, B), lat = (A[0] + B[0]) / 2;
  const pad = Math.max(4000, D * .3); let z = 12, x0, y0, w, h;
  for (; z >= 7; z--) { const m = pad / mppx(lat, z), a = px(...A, z), b = px(...B, z); x0 = Math.floor(Math.min(a[0], b[0]) - m); y0 = Math.floor(Math.min(a[1], b[1]) - m); w = Math.ceil(Math.abs(a[0] - b[0]) + 2 * m); h = Math.ceil(Math.abs(a[1] - b[1]) + 2 * m); if (w * h <= 230000) break; }
  const E = await elevation(x0, y0, w, h, z, loadTile, tick), N = w * h, cell = mppx(lat, z);
  const at = p => { const q = px(p[0], p[1], z); return [Math.floor(q[0]) - x0, Math.floor(q[1]) - y0]; }, inside = (x, y) => x >= 0 && y >= 0 && x < w && y < h, pos = i => ll(x0 + i % w + .5, y0 + Math.floor(i / w) + .5, z);
  const sw = ll(x0, y0 + h, z), ne = ll(x0 + w, y0, z), near = p => p[0] > sw[0] - .02 && p[0] < ne[0] + .02 && p[1] > sw[1] - .02 && p[1] < ne[1] + .02;
  // rivers: drawn so that no diagonal step can slip through
  const riv = new Int16Array(N).fill(-1), size = new Uint8Array(N), rivers = [];
  for (const [name, s, enc] of data.rivers) {
    const P = decode(enc); if (!P.some(near)) { let a0 = 90, a1 = -90, o0 = 180, o1 = -180; for (const p of P) { a0 = Math.min(a0, p[0]); a1 = Math.max(a1, p[0]); o0 = Math.min(o0, p[1]); o1 = Math.max(o1, p[1]); } if (a1 < sw[0] || a0 > ne[0] || o1 < sw[1] || o0 > ne[1]) continue; }
    const id = rivers.length; rivers.push({ name, s, pts: P.filter(near) }); let u = null;
    for (const p of P) { const c = at(p); if (u) { let [x, y] = u; const [X, Y] = c, dx = Math.abs(X - x), dy = Math.abs(Y - y), sx = Math.sign(X - x), sy = Math.sign(Y - y); let ix = 0, iy = 0; if (Math.max(x, X) >= 0 && Math.max(y, Y) >= 0 && Math.min(x, X) < w && Math.min(y, Y) < h) for (;;) { if (inside(x, y) && size[y * w + x] < s) { size[y * w + x] = s; riv[y * w + x] = id; } if (ix >= dx && iy >= dy) break; if (iy >= dy || (ix < dx && (.5 + ix) / dx < (.5 + iy) / dy)) { x += sx; ix++; } else { y += sy; iy++; } } } u = c; }
  }
  // main roads and railroads of the time
  const mult = new Float32Array(N).fill(1), rid = new Int16Array(N).fill(-1), rd = new Float32Array(N).fill(1e9), roads = [];
  const FAR = 2400;
  for (const r of data.roads) {
    if (!r.p.some((p, i) => near(p) || (i && Math.max(p[0], r.p[i - 1][0]) > sw[0] && Math.min(p[0], r.p[i - 1][0]) < ne[0] && Math.max(p[1], r.p[i - 1][1]) > sw[1] && Math.min(p[1], r.p[i - 1][1]) < ne[1]))) continue;
    const id = roads.length; roads.push(r); const R = Math.ceil(FAR / cell);
    for (let k = 1; k < r.p.length; k++) {
      const a = at(r.p[k - 1]), b = at(r.p[k]), dx = b[0] - a[0], dy = b[1] - a[1], L = dx * dx + dy * dy || 1;
      for (let y = Math.max(0, Math.min(a[1], b[1]) - R); y <= Math.min(h - 1, Math.max(a[1], b[1]) + R); y++) for (let x = Math.max(0, Math.min(a[0], b[0]) - R); x <= Math.min(w - 1, Math.max(a[0], b[0]) + R); x++) {
        const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / L)), d = Math.hypot(x - a[0] - t * dx, y - a[1] - t * dy) * cell; if (d > FAR) continue;
        const m = ROAD[r.k] + (1 - ROAD[r.k]) * Math.max(0, d - 700) / (FAR - 700), i = y * w + x; if (m < mult[i]) { mult[i] = m; rid[i] = id; } if (d < rd[i]) rd[i] = d;
      }
    }
  }
  // known crossings: places named Ford or Ferry on the federal list, and fords, ferries and bridges named in our own leads
  const xing = new Int16Array(N).fill(-1), known = [];
  const addX = (name, p, lead) => { const c = at(p), R = Math.max(1, Math.round(700 / cell)); if (!inside(...c)) return; let hit = false; const id = known.length; for (let y = Math.max(0, c[1] - R); y <= Math.min(h - 1, c[1] + R); y++) for (let x = Math.max(0, c[0] - R); x <= Math.min(w - 1, c[0] + R); x++) { const i = y * w + x; if (size[i]) { if (xing[i] < 0 || lead) xing[i] = id; hit = true; } } if (hit) known.push({ name, p, lead }); };
  for (const [n, a, o] of data.cross) if (near([a, o])) addX(n, [a, o]);
  for (const l of leads) { if (!l.lat || l.checked === false || l.geo === 'county' || (l.geo === 'fit' && l.prec === 'town') || !near([l.lat, l.lon])) continue; const m = (l.place || '').split(/[;(]/)[0].match(/((?:(?!(?:At|Near|The|From|Below|Above|Old|Railroad|River|North|South|East|West|Camp|Bridge)\b)[A-Z][\w.]*(?:'s|s'|')?\s+){1,3})([Ff]ord|[Ff]erry|[Bb]ridge)\b/); if (m) addX(m[1] + m[2][0].toUpperCase() + m[2].slice(1), [l.lat, l.lon], l); }
  return { A, B, D, z, w, h, N, cell, E, at, pos, near, inside, riv, size, rivers, mult, rid, rd, roads, xing, known };
}

function search(g, a, b, mode, useRoads, extra) {
  const { w, h, N, E, cell, mult, size, xing, rd } = g, f = climbCost[mode] || climbCost.foot, best = new Float32Array(N).fill(Infinity), prev = new Int32Array(N).fill(-1), H = new Heap();
  const S = a[1] * w + a[0], T = b[1] * w + b[0]; best[S] = 0; H.push(0, S);
  const tx = b[0], ty = b[1], guess = i => Math.hypot(i % w - tx, Math.floor(i / w) - ty) * cell * .49, shut = new Uint8Array(N);
  while (H.size) {
    const i = H.pop(); if (shut[i]) continue; shut[i] = 1; if (i === T) break; const x = i % w, y = (i - x) / w;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      if (!dx && !dy) continue; const X = x + dx, Y = y + dy; if (X < 0 || Y < 0 || X >= w || Y >= h) continue; const j = Y * w + X; if (shut[j]) continue;
      const d = cell * (dx && dy ? Math.SQRT2 : 1); let c = d * f(Math.abs(E[j] - E[i]) / d) * (useRoads ? (mult[i] + mult[j]) / 2 : 1);
      if (size[j]) { if (!size[i]) { const s = size[j]; c += CROSS[s] * (xing[j] >= 0 ? .2 : useRoads && rd[j] < Math.max(900, cell) ? .3 : 1); } else c += d * 1.5; } // going down the river bed itself is slow
      if (extra) c *= extra[j];
      const n = best[i] + c; if (n < best[j]) { best[j] = n; prev[j] = i; H.push(n + guess(j), j); }
    }
  }
  if (!isFinite(best[T])) return null;
  const P = []; for (let i = T; i >= 0; i = prev[i]) P.push(i); return P.reverse();
}
const lineMiles = P => { let d = 0; for (let i = 1; i < P.length; i++) d += dist(P[i - 1], P[i]); return d / MI; };
function smooth(P) { for (let k = 0; k < 3; k++) P = P.map((p, i) => i && i < P.length - 1 ? [(P[i - 1][0] + 2 * p[0] + P[i + 1][0]) / 4, (P[i - 1][1] + 2 * p[1] + P[i + 1][1]) / 4] : p); return P; }
function offPath(p, P) { let m = 1e9, at = 0; for (let i = 0; i < P.length; i++) { const d = dist(p, P[i]); if (d < m) { m = d; at = i; } } return [m, at]; }

// ---------- time ----------
function timing(from, to) {
  const { span } = globalThis.DigCoords, a0 = span(from.start), a1 = span(from.end) || a0, b0 = span(to.start), b1 = span(to.end) || b0;
  if (!a0 || !b0) return { known: false };
  const exact = a1[0] === a1[1] && b0[0] === b0[1], days = exact ? b0[0] - a1[1] : null;
  return { known: true, exact, days, gap: b0[1] - a1[0], wide: b0[0] - a1[1] > 60,  order: b1[1] < a0[0] ? 'wrong' : exact && days < 0 ? 'overlap' : 'ok', lo: a0[0], leave: a1[1], arrive: b0[0], hi: b1[1], winter: [a1[1], b0[0]].some(d => [10, 11, 0, 1, 2].includes(new Date(d * 864e5).getUTCMonth())) };
}
function pace(miles, t, mode) {
  const horse = mode === 'horse';
  if (t.wide) return { perDay: null, fit: 0, say: `These dates are about ${Math.round(t.gap / 30.4)} months apart, so they likely went other places in between. Take this as the natural way from one to the other, not as one march.` };
  if (!t.exact || t.days < 0) return { perDay: null, fit: 0, say: t.known ? "The dates aren't exact, so I can't check the speed." : "One of the sites has no date, so I can't check the speed." };
  const d = Math.max(1, t.days), v = miles / d, r = v < 10 ? v.toFixed(1) : Math.round(v), o = { perDay: v, days: t.days };
  const head = `About ${Math.round(miles)} miles in ${t.days === 0 ? 'the same day' : d === 1 ? 'a day' : d + ' days, or ' + r + ' miles a day'}. `;
  if (horse) return { ...o, fit: v <= 35 ? 1 : v <= 60 ? 0 : -1, say: head + (v <= 35 ? 'Easy enough for cavalry.' : v <= 60 ? 'A hard ride, like a raid or a chase.' : 'Too far even for cavalry, so these may not be the same troops.') };
  return { ...o, fit: v <= 20 ? 1 : v <= 30 ? 0 : -1, say: head + (v < 4 && t.days > 2 ? 'Far less than a normal march, so they likely stopped for days along the way or took a longer way round.' : Math.round(v) <= 13 ? 'That fits a normal march of 8 to 13 miles a day.' : v <= 20 ? 'A long march, but armies did 15 to 20 miles a day on good roads.' : v <= 30 ? 'A forced march. It could be done, but not often.' : 'Too far on foot. They went by rail, boat or horse, or these are not the same troops.') };
}

// ---------- the guesses ----------
async function guess(o) {
  const { from, to, mode = 'foot', leads, data } = o, { sameUnit, span } = globalThis.DigCoords;
  const straight = dist([from.lat, from.lon], [to.lat, to.lon]) / MI;
  if (straight > 150) { const e = new Error('far'); e.code = 'far'; e.miles = straight; throw e; }
  if (straight < .5) { const e = new Error('close'); e.code = 'close'; throw e; }
  const g = await ground(o), t = timing(from, to), a = g.at(g.A), b = g.at(g.B), unit = from.unit || to.unit || '';
  const unitHit = l => l.unit ? Math.max(from.unit ? sameUnit(from.unit, l.unit) : 0, to.unit ? sameUnit(to.unit, l.unit) : 0) : 0;
  const usable = l => l.lat && l.checked !== false && l.geo !== 'county' && l.geo !== 'name' && !l.off;
  // leads dated in between: whose and where
  const between = !t.known || t.wide ? [] : leads.filter(l => usable(l) && g.near([l.lat, l.lon])).map(l => { const s = span(l.date), e = span(l.end) || s; return s && s[1] - s[0] < 32 && e[1] - s[0] <= 120 && e[1] >= t.leave - 1 && s[0] <= t.arrive + 1 ? { l, day: s[0], same: unitHit(l) } : null; }).filter(Boolean);
  const same = between.filter(x => x.same && x.day >= t.leave && x.day <= t.arrive && dist([x.l.lat, x.l.lon], g.A) > 1600 && dist([x.l.lat, x.l.lon], g.B) > 1600).sort((x, y) => x.day - y.day);
  const raw = [];
  if (same.length) { // through the places the same troops are already known to have been
    const via = []; for (const x of same) if (!via.length || dist([via[via.length - 1].l.lat, via[via.length - 1].l.lon], [x.l.lat, x.l.lon]) > 1600) via.push(x);
    const stops = [a, ...via.slice(0, 6).map(x => g.at([x.l.lat, x.l.lon])), b]; let P = [], ok = true;
    for (let i = 1; i < stops.length && ok; i++) { const Q = search(g, stops[i - 1], stops[i], mode, true); if (Q) P = P.concat(i > 1 ? Q.slice(1) : Q); else ok = false; }
    const L = ok ? lineMiles(P.map(g.pos)) : 1e9; if (L < straight * 2.6 + 5) raw.push({ P, kind: 'same', via });
  }
  await o.pause?.(); const base = search(g, a, b, mode, true); if (base) raw.push({ P: base, kind: 'main' });
  const spread = Math.max(1300, g.D * .035, g.cell * 1.5);
  const block = (list, k) => { const m = new Float32Array(g.N).fill(1), R = Math.ceil(spread * 1.3 / g.cell); for (const P of list) for (const i of P) { const x = i % g.w, y = (i - x) / g.w; if (Math.min(Math.hypot(x - a[0], y - a[1]), Math.hypot(x - b[0], y - b[1])) * g.cell < g.D * .1) continue; for (let Y = Math.max(0, y - R); Y <= Math.min(g.h - 1, y + R); Y++) for (let X = Math.max(0, x - R); X <= Math.min(g.w - 1, x + R); X++) m[Y * g.w + X] = k; } return m; };
  await o.pause?.(); const cross = search(g, a, b, mode, false); if (cross) raw.push({ P: cross, kind: 'ground' });
  for (const k of [1.6, 2.4]) { await o.pause?.(); const Q = search(g, a, b, mode, true, block(raw.map(r => r.P), k)); if (Q) raw.push({ P: Q, kind: 'other' }); }
  const kept = [], shortest = Math.min(...raw.filter(r => r.kind !== 'same').map(r => lineMiles(r.P.map(g.pos))));
  for (const r of raw) {
    r.pts = smooth(r.P.map(g.pos)); r.pts[0] = g.A; r.pts[r.pts.length - 1] = g.B; r.miles = lineMiles(r.pts);
    if (r.kind !== 'same' && r.miles > shortest * 1.7 + 2) continue;
    const mid = r.pts.filter(p => Math.min(dist(p, g.A), dist(p, g.B)) > g.D * .12);
    if (kept.some(k => mid.filter(p => offPath(p, k.pts)[0] < spread).length > mid.length * .65)) continue;
    kept.push(r); if (kept.length === 3) break;
  }
  const routes = kept.map(r => describe(r, g, { t, mode, between, unitHit, leads, usable, data, unit })).sort((x, y) => (y.kind === 'same') - (x.kind === 'same') || y.score - x.score);
  routes.forEach((r, i) => { r.n = i + 1; const twin = routes.slice(0, i).some(q => q.name === r.name); if (twin) r.name = r.side ? 'Swinging ' + r.side : r.crossings.find(x => x.at) ? 'By ' + r.crossings.find(x => x.at).at : r.name + ', another way'; });
  return { routes, t, straight, unit, cell: g.cell, same: same.length, held: !!(from.holdout || to.holdout) };
}

function describe(r, g, c) {
  const { w, E, size, riv, rivers, xing, known, rid, rd, roads } = g, P = r.P, step = (i, j) => dist(g.pos(i), g.pos(j)), total = { m: 0 }, by = {}, crossings = [];
  let up = 0, low = E[P[0]], hi = low, high = P[0];
  for (let k = 1; k < P.length; k++) {
    const i = P[k - 1], j = P[k], d = step(i, j); total.m += d;
    if (rid[j] >= 0 && rd[j] < 1700) by[rid[j]] = (by[rid[j]] || 0) + d;
    if (E[j] > E[high]) high = j; if (E[j] < low) low = E[j]; else if (E[j] - low > 12) { up += E[j] - low; low = E[j]; }
    if (size[j] >= 2 && !size[i]) { const v = rivers[riv[j]], x = xing[j] >= 0 ? known[xing[j]] : null, road = rd[j] < Math.max(900, g.cell) && rid[j] >= 0 ? roads[rid[j]] : null, last = crossings[crossings.length - 1]; if (!v.name && v.s < 3) continue; if (last && last.river === v.name && total.m - last.m < 3000) { if (!last.at && x) { last.at = x.name; last.lead = x.lead; } continue; } crossings.push({ river: v.name || 'a river', s: v.s, at: x?.name || '', lead: x?.lead, road: !x && road ? road.n : '', p: g.pos(j), m: total.m }); }
  }
  const R = Object.entries(by).map(([id, m]) => ({ ...roads[id], miles: m / MI })).filter(x => x.miles > 2 || x.miles * MI > total.m * .15).sort((a, b) => b.miles - a.miles), onRoad = Object.values(by).reduce((a, b) => a + b, 0) / total.m;
  const gaps = c.data.gaps.filter(q => g.near([q[1], q[2]])).map(q => { const [d, i] = offPath([q[1], q[2]], r.pts); return { n: q[0], d, i }; }).filter(q => q.d < Math.max(500, g.cell)).sort((a, b) => a.d - b.d).slice(0, 4).sort((a, b) => a.i - b.i);
  const alongAll = c.leads.filter(l => c.usable(l) && g.near([l.lat, l.lon])).map(l => { const [d, i] = offPath([l.lat, l.lon], r.pts); return { l, d, i }; }).filter(x => x.d < 3200);
  const then = c.between.map(x => ({ ...x, ...(alongAll.find(y => y.l === x.l) || { d: 1e9 }) })).filter(x => x.d < 3200), same = then.filter(x => x.same && Math.min(dist([x.l.lat, x.l.lon], g.A), dist([x.l.lat, x.l.lon], g.B)) > Math.max(1600, g.D * .08)).sort((a, b) => a.day - b.day), others = then.filter(x => !same.includes(x)).sort((a, b) => b.l.stars - a.l.stars);
  const pc = pace(r.miles, c.t, c.mode), big = crossings.filter(x => x.s >= 4), open = big.filter(x => !x.at && !x.road);
  let score = 1 + Math.min(1, onRoad * 1.3) + (big.length && !open.length ? .5 : 0) - open.length * .4 + (pc.fit > 0 ? .5 : pc.fit < 0 ? -1 : 0) + (same.length ? Math.min(1.5, .8 + .4 * same.length) : 0) + (r.kind === 'main' ? .4 : 0) + (others.length ? .2 : 0);
  score = Math.max(1, Math.min(c.t.wide ? 2 : same.length ? 4 : 3, score)); // never 5, and more than 3 only when the same troops are known along it
  // which side of the straight line it swings to
  const mid = r.pts.map(p => { const kx = Math.cos(p[0] * RAD), ax = (g.B[1] - g.A[1]) * kx, ay = g.B[0] - g.A[0], bx = (p[1] - g.A[1]) * kx, by2 = p[0] - g.A[0], q = Math.max(0, Math.min(1, (bx * ax + by2 * ay) / (ax * ax + ay * ay || 1))); return [bx - q * ax, by2 - q * ay]; }).sort((a, b) => Math.hypot(...b) - Math.hypot(...a))[0];
  const side = Math.hypot(...mid) * 111 < 1.2 ? '' : Math.abs(mid[1]) > Math.abs(mid[0]) ? (mid[1] > 0 ? 'north' : 'south') : mid[0] > 0 ? 'east' : 'west';
  const name = R[0] && R[0].miles * MI > total.m * .3 ? 'By the ' + R[0].n.replace(/\s*\(.*\)$/, '') : r.kind === 'same' ? 'By way of ' + short(r.via[Math.floor((r.via.length - 1) / 2)].l) : big[0]?.at ? 'By ' + big[0].at : gaps[0] ? 'Through ' + gaps[0].n : crossings.find(x => x.at) ? 'By ' + crossings.find(x => x.at).at : r.kind === 'main' ? 'The easiest ground' : side ? 'Swinging ' + side : 'Across country';
  return { kind: r.kind, pts: r.pts, miles: r.miles, name, side, stars: Math.round(score), score, upFt: Math.round(up * FT / 10) * 10, roads: R, onRoad, crossings, open, gaps, same, others: others.slice(0, 8), more: alongAll.length - then.length, along: alongAll, pace: pc };
}
const short = l => { let n = (l.place || '').split(/[;(,]/)[0].trim(); return n.length > 40 ? n.slice(0, 40).replace(/\s+\S*$/, '') + '…' : n; };

// ---------- likely stopping places along one route ----------
function nights(route, t, mode) {
  const usual = mode === 'horse' ? 30 : 12, need = Math.ceil(route.miles / usual) - 1;
  if (!t.exact || t.days < 1) return Math.min(6, Math.max(0, need));
  return Math.min(6, Math.max(0, Math.min(t.days - 1, Math.max(need, t.days > 1 && route.miles > 6 ? 1 : 0))));
}
async function stops(route, res, o) {
  const n = nights(route, res.t, o.mode), P = route.pts, cum = [0]; for (let i = 1; i < P.length; i++) cum.push(cum[i - 1] + dist(P[i - 1], P[i]));
  const tot = cum[cum.length - 1], out = [], used = new Set();
  for (let k = 1; k <= n; k++) {
    const goal = tot * k / (n + 1), day = res.t.exact && res.t.days - 1 === n ? res.t.leave + k : null, i = cum.findIndex(c => c >= goal), when = day ? new Date(day * 864e5).toISOString().slice(0, 10) : '';
    // a lead for the same troops, or for anyone on those dates, beats a guess from the ground
    const c = [...route.same, ...route.others].filter(x => !used.has(x.l.id) && Math.abs(cum[x.i] - goal) < Math.min(6500, tot / (n + 1) * .45) && (!day || !x.same || Math.abs(x.day - day) <= 1)).sort((x, y) => y.same - x.same || y.l.stars - x.l.stars)[0];
    if (c) { used.add(c.l.id); out.push({ k, when, lead: c.l, same: c.same, lat: c.l.lat, lon: c.l.lon, stars: c.same ? c.l.stars : Math.min(3, c.l.stars) }); continue; }
    try { const s = await bestCamp(P[i], P, res, o); if (s) out.push({ k, when, ...s }); } catch (e) { if (e.code === 'ground') { out.lost = true; } else throw e; }
    await o.pause?.();
  }
  return out;
}
// The best camp ground near one point on the route: fresh water first, then dry, gently sloping ground above it, then raised ground
// on the south side of a hill (Mac's rule, Dec 25: it counts, and most in winter), all close to the route.
async function bestCamp(c, path, res, o) {
  const z = 13, m = mppx(c[0], z), half = Math.round(3000 / m), q = px(...c, z), x0 = Math.floor(q[0]) - half, y0 = Math.floor(q[1]) - half, w = 2 * half + 1, h = w, N = w * h, E = await elevation(x0, y0, w, h, z, o.loadTile);
  // where water gathers: fill the hollows, then count how much ground drains through each square
  const F = new Float32Array(E), to = new Int32Array(N).fill(-1), seen = new Uint8Array(N), H = new Heap(), order = [];
  for (let i = 0; i < N; i++) { const x = i % w, y = (i - x) / w; if (!x || !y || x === w - 1 || y === h - 1) { seen[i] = 1; H.push(F[i], i); } }
  while (H.size) { const i = H.pop(), x = i % w, y = (i - x) / w; order.push(i); for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const X = x + dx, Y = y + dy; if (X < 0 || Y < 0 || X >= w || Y >= h) continue; const j = Y * w + X; if (seen[j]) continue; seen[j] = 1; to[j] = i; if (F[j] < F[i]) F[j] = F[i]; H.push(F[j] + (dx && dy ? .001 : 0), j); } }
  const acc = new Float32Array(N).fill(1); for (let k = order.length - 1; k >= 0; k--) { const i = order[k]; if (to[i] >= 0) acc[to[i]] += acc[i]; }
  const need = 5e5 / (m * m), wet = new Uint8Array(N), wd = new Float32Array(N).fill(1e9), wh = new Float32Array(N), Q = new Heap(); // 0.5 square km of ground feeds a creek
  for (let i = 0; i < N; i++) if (acc[i] >= need) wet[i] = 1;
  const cell = p => { const v = px(p[0], p[1], z); return [Math.floor(v[0]) - x0, Math.floor(v[1]) - y0]; }, named = [];
  for (const [n, s, enc] of o.data.rivers) { if (!n) continue; const L = decode(enc); for (let i = 1; i < L.length; i++) { const [a, b] = [cell(L[i - 1]), cell(L[i])]; if (Math.max(a[0], b[0]) < 0 || Math.max(a[1], b[1]) < 0 || Math.min(a[0], b[0]) >= w || Math.min(a[1], b[1]) >= h) continue; const k = Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]), 1); for (let j = 0; j <= k; j += 6) named.push([n, a[0] + (b[0] - a[0]) * j / k, a[1] + (b[1] - a[1]) * j / k]); } }
  for (let i = 0; i < N; i++) if (wet[i]) { wd[i] = 0; wh[i] = E[i]; Q.push(0, i); }
  while (Q.size) { const i = Q.pop(), x = i % w, y = (i - x) / w, d0 = wd[i]; if (Q.top > d0 + .01 || d0 > 900) continue; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const X = x + dx, Y = y + dy; if (X < 0 || Y < 0 || X >= w || Y >= h) continue; const j = Y * w + X, d = Math.fround(d0 + m * (dx && dy ? Math.SQRT2 : 1)); if (d < wd[j]) { wd[j] = d; wh[j] = wh[i]; Q.push(d, j); } } }
  const springs = o.data.springs.map(s => [s[0], ...cell([s[1], s[2]])]).filter(s => s[1] >= 0 && s[2] >= 0 && s[1] < w && s[2] < h), near = path.map(cell).filter(p => p[0] > -w && p[0] < 2 * w && p[1] > -h && p[1] < 2 * h);
  const winter = res.t.winter, lim = 1800 / m, e = (x, y) => E[y * w + x]; let best = null;
  for (let y = 32; y < h - 32; y += 3) for (let x = 32; x < w - 32; x += 3) {
    if (Math.hypot(x - half, y - half) > lim) continue; const i = y * w + x, dw = wd[i]; if (dw > 700 || wet[i]) continue;
    const gx = (e(x + 3, y) - e(x - 3, y)) / (6 * m), gy = (e(x, y + 3) - e(x, y - 3)) / (6 * m), sl = Math.hypot(gx, gy); if (sl > .1) continue; // y grows southward
    let dr = 1e9; for (let k = 0; k < near.length; k++) { const d = Math.hypot(near[k][0] - x, near[k][1] - y); if (d < dr) dr = d; } dr *= m; if (dr > 1500) continue;
    const above = E[i] - wh[i]; let sp = null, sd = 600; for (const s of springs) { const d = Math.hypot(s[1] - x, s[2] - y) * m; if (d < sd) { sd = d; sp = s[0]; } }
    let rise = 0; if (above > 3) for (let k = Math.round(80 / m); k <= Math.round(450 / m); k += 3) if (y - k >= 0) rise = Math.max(rise, e(x, y - k) - E[i]); // the hill to the north
    const south = above >= 4 && sl > .012 && -gy > 0 && Math.abs(gx) < -gy && rise >= 10; // falls away to the south, with a hill behind it
    const v = 3 * Math.exp(-((Math.max(0, dw - 60) / 260) ** 2)) + (sp ? 1.2 * (1 - sd / 900) : 0) + (above < 2 ? -1.5 : above <= 30 ? 1 : .2) + (sl < .04 ? .8 : .8 - (sl - .04) * 26) + (south ? (winter ? 1.6 : .9) : 0) + 1.2 * Math.exp(-dr / 500);
    if (!best || v > best.v) best = { v, x, y, dw, above, sl, south, rise, sp, sd, dr };
  }
  if (!best) return null; const p = ll(x0 + best.x + .5, y0 + best.y + .5, z); let nm = '', nd = 1e9; for (const [n, x, y] of named) { const d = Math.hypot(x - best.x, y - best.y) * m; if (d < nd) { nd = d; nm = n; } }
  return { lat: +p[0].toFixed(5), lon: +p[1].toFixed(5), stars: best.sp || (nd < 700 && best.south) ? 2 : best.v > 6 ? 2 : 1, water: best.dw, waterName: nd < Math.max(500, best.dw + 350) ? nm : '', spring: best.sp, springM: best.sd, above: best.above * FT, slope: best.sl, south: best.south, rise: best.rise * FT, road: best.dr, winter };
}
globalThis.DigRoutes = { guess, stops, nights, timing, pace, dist, decode, lineMiles, short, MI };
})();
