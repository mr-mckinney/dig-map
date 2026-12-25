// Dig Map: reads GPS spots, dates and army units out of pasted text. No screen code here, so it can be tested on its own
// (tools/test_sites.mjs). Used by sites.js for "Add confirmed sites".
(() => {
const NUM = String.raw`\d{1,3}(?:\.\d+)?`;
const clean = t => String(t ?? '').replace(/\u00a0|\u2009|\u202f/g, ' ').replace(/[\u2032\u2019\u2018\u00b4`]/g, "'").replace(/[\u2033\u201c\u201d]|''/g, '"').replace(/[\u00ba\u02da]|&deg;|\bdeg(?:rees?)?\b\.?/gi, '°').replace(/[\u2212\u2013\u2014](?=\d)/g, '-');

// ---------- UTM and military grid ----------
function utmToLatLon(zone, e, n) {
  const a = 6378137, f = 1 / 298.257223563, k0 = .9996, e2 = f * (2 - f), ep = e2 / (1 - e2), x = e - 500000, M = n / k0;
  const mu = M / (a * (1 - e2 / 4 - 3 * e2 ** 2 / 64 - 5 * e2 ** 3 / 256)), e1 = (1 - Math.sqrt(1 - e2)) / (1 + Math.sqrt(1 - e2));
  const p = mu + (3 * e1 / 2 - 27 * e1 ** 3 / 32) * Math.sin(2 * mu) + (21 * e1 ** 2 / 16 - 55 * e1 ** 4 / 32) * Math.sin(4 * mu) + 151 * e1 ** 3 / 96 * Math.sin(6 * mu);
  const C = ep * Math.cos(p) ** 2, T = Math.tan(p) ** 2, N = a / Math.sqrt(1 - e2 * Math.sin(p) ** 2), R = a * (1 - e2) / (1 - e2 * Math.sin(p) ** 2) ** 1.5, D = x / (N * k0);
  const lat = p - N * Math.tan(p) / R * (D ** 2 / 2 - (5 + 3 * T + 10 * C - 4 * C * C - 9 * ep) * D ** 4 / 24 + (61 + 90 * T + 298 * C + 45 * T * T - 252 * ep - 3 * C * C) * D ** 6 / 720);
  const lon = (D - (1 + 2 * T + C) * D ** 3 / 6 + (5 - 2 * C + 28 * T - 3 * C * C + 8 * ep + 24 * T * T) * D ** 5 / 120) / Math.cos(p);
  return [lat * 180 / Math.PI, lon * 180 / Math.PI + (zone - 1) * 6 - 180 + 3];
}
const BAND_LAT = { R: 24, S: 32, T: 40, U: 48 };
function mgrsToLatLon(zone, band, sq, digits) {
  const setCol = ['ABCDEFGH', 'JKLMNPQR', 'STUVWXYZ'][(zone - 1) % 3], c = setCol.indexOf(sq[0]);
  const rows = zone % 2 ? 'ABCDEFGHJKLMNPQRSTUV' : 'FGHJKLMNPQRSTUVABCDE', r = rows.indexOf(sq[1]);
  if (c < 0 || r < 0 || digits.length % 2 || !(band in BAND_LAT)) return null;
  const h = digits.length / 2, k = 10 ** (5 - h), e = (c + 1) * 1e5 + (+digits.slice(0, h) + .5) * k; let n = r * 1e5 + (+digits.slice(h) + .5) * k;
  const low = BAND_LAT[band] * 110574 - 60000; while (n < low) n += 2e6;
  return utmToLatLon(zone, e, n);
}

// ---------- one GPS spot in a line of text ----------
const deg = (d, m, s) => Math.abs(+d) + (+m || 0) / 60 + (+s || 0) / 3600;
const SEP = String.raw`[\s,;/|)]*(?:(?:lon|lng|long|longitude)\s*[:=]?\s*)?`;
const D3 = String.raw`(\d{1,3})\s*°\s*(\d{1,2})\s*'\s*(\d{1,2}(?:\.\d+)?)\s*"?`, D2 = String.raw`(\d{1,3})\s*°\s*(\d{1,2}(?:\.\d+)?)\s*'?`, D1 = String.raw`(-?\d{1,3}(?:\.\d+)?)\s*°`;
const S3 = String.raw`(\d{1,3})[\s:]+(\d{1,2})[\s:]+(\d{1,2}(?:\.\d+)?)`, S2 = String.raw`(\d{1,3})\s+(\d{1,2}\.\d+)`, S1 = String.raw`(-?\d{1,3}\.\d+)`;
const pair = (P, needLetters) => {
  const out = [new RegExp(String.raw`\b([NS])\s*-?${P}${SEP}([EW])\s*-?${P}(?![\d.]*\d)`, 'i'), new RegExp(String.raw`(?<![\d.])-?${P}\s*([NS])\b${SEP}-?${P}\s*([EW])\b`, 'i')];
  if (!needLetters) out.push(new RegExp(String.raw`(?<![\d.])(-?)${P}${SEP}(-?)${P}(?![\d.]*\d)`, 'i'));
  return out;
};
const PATS = [[3, pair(D3)], [2, pair(D2)], [1, pair(D1)], [3, pair(S3, true)], [2, pair(S2, true)], [1, pair(S1, true)]];
const URLS = [/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/, /[?&](?:q|query|ll|destination|daddr|center)=(?:loc:)?(-?\d+\.\d+)(?:,|%2C)\s*\+?(-?\d+\.\d+)/i, /@(-?\d+\.\d+),(-?\d+\.\d+)/, /\bgeo:(-?\d+\.\d+),(-?\d+\.\d+)/i];
const PLAIN = /(?:\blat(?:itude)?\s*[:=]?\s*)?(?<![\d.\-])([-+]?\d{1,3}\.\d{2,})[\s,;/|)]*(?:\b(?:lon|lng|long|longitude)\s*[:=]?\s*)?(?<![\d.])([-+]?\d{1,3}\.\d{2,})(?![\d.]*\d)/i;

function findSpot(line) { // {lat, lon, used: the text it came from, digits: decimals given} or null
  const t = clean(line); let m;
  for (const re of URLS) if ((m = t.match(re))) { const u = t.match(new RegExp(String.raw`\S*` + m[0].replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + String.raw`\S*`)); return fin(+m[1], +m[2], u ? u[0] : m[0], t, 5); }
  if ((m = t.match(/\b(1[4-9])\s*([RSTU])\s*([A-HJ-NP-Z]{2})\s*(\d{2,5}\s+\d{2,5}|\d{4,10})\b/i))) {
    const p = mgrsToLatLon(+m[1], m[2].toUpperCase(), m[3].toUpperCase(), m[4].replace(/\s+/g, '')); if (p) return fin(p[0], p[1], m[0], t, 5);
  }
  if ((m = t.match(/\b(?:zone\s*)?(1[4-9])\s*([A-HJ-NP-Z])?[\s,]*(?:E(?:asting)?\s*[:=]?\s*)?(\d{6}(?:\.\d+)?)\s*(?:m\s*)?E?[\s,]+(?:N(?:orthing)?\s*[:=]?\s*)?(\d{7}(?:\.\d+)?)\s*(?:m\s*)?N?\b/i))) { const p = utmToLatLon(+m[1], +m[3], +m[4]); return fin(p[0], p[1], m[0], t, 5); }
  for (const [k, res] of PATS) for (let i = 0; i < res.length; i++) {
    if (!(m = t.match(res[i]))) continue; const g = m.slice(1); let a, b, ns, ew;
    if (i === 0) { ns = g[0]; a = g.slice(1, 1 + k); ew = g[1 + k]; b = g.slice(2 + k); } else if (i === 1) { a = g.slice(0, k); ns = g[k]; b = g.slice(k + 1, 2 * k + 1); ew = g[2 * k + 1]; }
    else { a = g.slice(1, 1 + k); b = g.slice(2 + k); ns = g[0] === '-' || +a[0] < 0 ? 'S' : 'N'; ew = 'W'; }
    if (+a[1] >= 60 || +b[1] >= 60 || +a[2] >= 60 || +b[2] >= 60) continue;
    const dec = k === 1 ? (String(a[0]).split('.')[1] || '').length : 5;
    return fin(deg(...a) * (/s/i.test(ns) ? -1 : 1), deg(...b) * (/e/i.test(ew) ? 1 : -1), m[0], t, dec);
  }
  if ((m = t.match(PLAIN))) return fin(+m[1], +m[2], m[0], t, Math.min(...[m[1], m[2]].map(x => x.split('.')[1].length)));
  return null;
}
function fin(lat, lon, used, t, digits) {
  let swapped = false;
  if (Math.abs(lat) > 60 && Math.abs(lon) < 60) { [lat, lon] = [lon, lat]; swapped = true; }
  lat = Math.abs(lat); lon = -Math.abs(lon); // every site is in the United States
  const i = t.indexOf(used), rest = (t.slice(0, i) + '\n' + t.slice(i + used.length));
  return { lat: +lat.toFixed(6), lon: +lon.toFixed(6), digits, swapped, rest };
}
// Tidy what is left of a line once the GPS spot is taken out: that's the note, in his words.
function noteFrom(rest) {
  return rest.split('\n').map(s => s.replace(/\b(?:GPS|coords?|coordinates|lat(?:itude)?|lon(?:gitude)?|lng)\b\s*[:=]?\s*$/i, '').replace(/^[\s,;:|)\]"\-\u2013\u2014.]+|[\s,;:|(\["\-\u2013\u2014]+$/g, '')).filter(Boolean).join(', ').replace(/^(?:\d{1,3}[.)]|[-*\u2022])(?:[\s,]+|$)/, '').trim();
}

// ---------- dates ----------
const MON = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
const M = '(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|June?|July?|Aug(?:ust)?|Sept?(?:ember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\\.?', Y = '(186[0-6])', DD = '(\\d{1,2})(?:st|nd|rd|th)?', TO = '\\s*(?:-|\\u2013|\\u2014|to|until|till|through|thru|and)\\s*';
const p2 = n => String(n).padStart(2, '0'), mo = s => MON[s.slice(0, 3).toLowerCase()];
const day = (y, m, d) => { const t = new Date(Date.UTC(y, m - 1, d)); return d >= 1 && t.getUTCMonth() === m - 1 ? `${y}-${p2(m)}-${p2(d)}` : null; };
const RX = s => new RegExp('\\b' + s + '\\b', 'i');
const DATES = [
  [RX(`(186[0-6])-(\\d\\d)-(\\d\\d)(?:${TO}(186[0-6])-(\\d\\d)-(\\d\\d))?`), g => [day(g[0], g[1], g[2]), g[3] ? day(g[3], g[4], g[5]) : '']],
  [RX(`(\\d{1,2})/(\\d{1,2})/(?:18)?(6[0-6])(?:${TO}(\\d{1,2})/(\\d{1,2})/(?:18)?(6[0-6]))?`), g => [day('18' + g[2], +g[0], +g[1]), g[3] ? day('18' + g[5], +g[3], +g[4]) : '']],
  [RX(`${M}\\s+${DD},?\\s+${Y}${TO}${M}\\s+${DD},?\\s+${Y}`), g => [day(g[2], mo(g[0]), +g[1]), day(g[5], mo(g[3]), +g[4])]],
  [RX(`${M}\\s+${DD}${TO}${M}\\s+${DD},?\\s+${Y}`), g => [day(g[4], mo(g[0]), +g[1]), day(g[4], mo(g[2]), +g[3])]],
  [RX(`${M}\\s+${DD}${TO}${DD},?\\s+${Y}`), g => [day(g[3], mo(g[0]), +g[1]), day(g[3], mo(g[0]), +g[2])]],
  [RX(`${M}\\s+${DD},?\\s+${Y}`), g => [day(g[2], mo(g[0]), +g[1]), '']],
  [RX(`${DD}${TO}${DD}\\s+${M},?\\s+${Y}`), g => [day(g[3], mo(g[2]), +g[0]), day(g[3], mo(g[2]), +g[1])]],
  [RX(`${DD}\\s+${M},?\\s+${Y}`), g => [day(g[2], mo(g[1]), +g[0]), '']],
  [RX(`winter(?:\\s+of)?\\s+${Y}\\s*(?:-|\\u2013|/|to)\\s*(?:18)?(6[1-6])`), g => [`${g[0]}-12`, `18${g[1]}-02`]],
  [RX(`${M},?\\s+${Y}${TO}${M},?\\s+${Y}`), g => [`${g[1]}-${p2(mo(g[0]))}`, `${g[3]}-${p2(mo(g[2]))}`]],
  [RX(`${M}${TO}${M},?\\s+${Y}`), g => [`${g[2]}-${p2(mo(g[0]))}`, `${g[2]}-${p2(mo(g[1]))}`]],
  [RX(`${M},?\\s+${Y}`), g => [`${g[1]}-${p2(mo(g[0]))}`, '']],
  [RX(`${Y}\\s*(?:-|\\u2013|to)\\s*(?:18)?(6[1-6])`), g => [g[0], '18' + g[1]]],
  [RX('(186[1-5])'), g => [g[0], '']]
];
function findDates(t) {
  t = String(t || '');
  for (const [re, f] of DATES) { const m = t.match(re); if (!m) continue; const [a, b] = f(m.slice(1)); if (a && b !== null) return { start: a, end: b && b > a ? b : '' }; }
  return { start: '', end: '' };
}
// First and last possible day of a written date, as day numbers. '1863-11' covers the whole month.
function span(s) {
  const m = /^(\d{4})(?:-(\d\d))?(?:-(\d\d))?$/.exec(s || ''); if (!m) return null; const D = 864e5, u = (y, a, b) => Date.UTC(y, a, b) / D;
  return m[3] ? [u(+m[1], m[2] - 1, +m[3]), u(+m[1], m[2] - 1, +m[3])] : m[2] ? [u(+m[1], m[2] - 1, 1), u(+m[1], +m[2], 0)] : [u(+m[1], 0, 1), u(+m[1], 12, 0)];
}

// ---------- units ----------
const ST = 'Alabama|Arkansas|Connecticut|Delaware|Florida|Georgia|Illinois|Indiana|Iowa|Kansas|Kentucky|Louisiana|Maine|Maryland|Massachusetts|Michigan|Minnesota|Mississippi|Missouri|New Hampshire|New Jersey|New York|North Carolina|Ohio|Pennsylvania|Rhode Island|South Carolina|Tennessee|Texas|Vermont|West Virginia|Virginia|Wisconsin';
const AB = { ala: 'alabama', ark: 'arkansas', ga: 'georgia', ill: 'illinois', ind: 'indiana', kan: 'kansas', ky: 'kentucky', la: 'louisiana', mich: 'michigan', minn: 'minnesota', miss: 'mississippi', mo: 'missouri', ny: 'new york', nc: 'north carolina', pa: 'pennsylvania', penn: 'pennsylvania', sc: 'south carolina', tenn: 'tennessee', tn: 'tennessee', tex: 'texas', va: 'virginia', wis: 'wisconsin', usct: 'us', usci: 'us', us: 'us', 'u.s': 'us', 'u.s.': 'us', 'united states': 'us' };
const STX = `${ST}|Ala|Ark|Ga|Ill|Ind|Kan|Ky|La|Mich|Minn|Miss|Mo|N\\.?Y|N\\.?C|Pa|Penn|S\\.?C|Tenn|TN|Tex|Va|Wis|USCT|USCI|U\\.?S\\.?(?:C\\.?T\\.?)?|United States`;
const ARM = '(?:Mounted |Colored |Volunteer |Heavy |Light )*(?:Infantry|Cavalry|Artillery|Battery|Regiment|Volunteers|Inf\\b\\.?|Cav\\b\\.?|Vols?\\b\\.?)';
const UNIT = new RegExp(`\\b\\d{1,3}(?:st|nd|rd|th|d)\\s+(?:${STX})\\b\\.?(?:\\s+${ARM})?|\\b[A-Z][a-z]+(?:'s|s')\\s+(?:brigade|division|corps|cavalry|battery|command|army|regiment)\\b|\\bArmy of (?:the )?[A-Z][a-z]+\\b`);
function findUnit(t) { const m = clean(t).match(UNIT); return m ? m[0].trim() : ''; }
// Keys that let "31st Ohio" match "31st Ohio Infantry", or "Wilder's brigade" match "17th Indiana Mounted Infantry (Wilder's brigade)".
function unitKeys(t) {
  t = clean(t); const reg = [], cmd = []; let m;
  const re = new RegExp(`\\b(\\d{1,3})(?:st|nd|rd|th|d)\\s+(${STX})\\b\\.?(?:\\s+(${ARM}))?`, 'gi');
  while ((m = re.exec(t))) { const s = m[2].toLowerCase().replace(/\.$/, ''); reg.push([m[1] + ' ' + (AB[s] || AB[s.replace(/\./g, '')] || s), /cav|mounted/i.test(m[3] || '') ? 'cav' : /inf/i.test(m[3] || '') ? 'inf' : /art|batt/i.test(m[3] || '') ? 'art' : '']); }
  const rc = /\b([A-Z][a-z]{2,})(?:'s|s')\s+(?:[A-Za-z]+\s+){0,2}?(brigade|division|corps|cavalry|command|battery|army|regiment|rangers)\b/gi;
  while ((m = rc.exec(t))) cmd.push(m[1].toLowerCase());
  return { reg, cmd };
}
function sameUnit(a, b) { // 2 same regiment, 1 same brigade or commander, 0 no match
  const x = unitKeys(a), y = unitKeys(b);
  for (const [n, k] of x.reg) for (const [n2, k2] of y.reg) if (n === n2 && (!k || !k2 || k === k2 || (k + k2).includes('cav') && /mounted/i.test(a + b))) return 2;
  return x.cmd.some(c => y.cmd.includes(c)) ? 1 : 0;
}

// ---------- a whole pasted list ----------
function splitRow(line) {
  const sep = line.includes('\t') ? '\t' : ','; const out = []; let cur = '', q = false;
  for (let i = 0; i < line.length; i++) { const ch = line[i]; if (ch === '"') { if (q && line[i + 1] === '"') { cur += '"'; i++; } else q = !q; } else if (ch === sep && !q) { out.push(cur.trim()); cur = ''; } else cur += ch; }
  out.push(cur.trim()); return out;
}
function finish(r) {
  const d = r.start ? { start: r.start, end: r.end || '' } : findDates(r.note); r.start = d.start; r.end = d.end;
  if (!r.unit) r.unit = findUnit(r.note);
  r.warn = [];
  if (r.lat == null) return r;
  if (!(r.lat >= 24 && r.lat <= 50 && r.lon >= -125 && r.lon <= -66)) { r.bad = "That spot isn't in the United States. Check the numbers."; r.lat = r.lon = null; return r; }
  if (!(r.lat >= 29.5 && r.lat <= 41 && r.lon >= -92.5 && r.lon <= -75)) r.warn.push('This is a long way from your usual area. Check the numbers.');
  if (r.digits < 3) r.warn.push('Only two digits after the decimal point, so it could be off by half a mile.');
  if (r.swapped) r.warn.push('The two numbers were in the other order, so I switched them.');
  return r;
}
function parseSites(text) {
  const lines = String(text || '').split(/\r?\n/), rows = [];
  const first = lines.find(l => l.trim()) || '', head = splitRow(first).map(h => h.toLowerCase().replace(/[^a-z ]/g, '').trim());
  const col = (...n) => head.findIndex(h => n.some(x => h === x || h.startsWith(x + ' ')));
  const hc = { lat: col('lat', 'latitude', 'y'), lon: col('lon', 'lng', 'long', 'longitude', 'x'), gps: col('gps', 'coordinates', 'coords', 'coordinate', 'location'), name: col('name', 'site', 'title', 'place'), note: col('note', 'notes', 'comment', 'comments', 'description', 'desc'), date: col('date', 'dates', 'when', 'start', 'from'), end: col('end', 'until', 'to'), unit: col('unit', 'regiment', 'who') };
  if (((hc.lat >= 0 && hc.lon >= 0) || hc.gps >= 0) && head.length > 1 && !findSpot(first)) {
    for (const line of lines.slice(lines.indexOf(first) + 1)) {
      if (!line.trim()) continue; const c = splitRow(line), g = i => i >= 0 ? c[i] || '' : '';
      const s = findSpot(hc.lat >= 0 && hc.lon >= 0 ? g(hc.lat) + ', ' + g(hc.lon) : g(hc.gps)) || (hc.lat >= 0 && +g(hc.lat) && +g(hc.lon) ? fin(+g(hc.lat), +g(hc.lon), '', '', 1) : null);
      const known = Object.values(hc).filter(i => i >= 0), extra = c.filter((v, i) => v && !known.includes(i));
      const d = findDates(g(hc.date)), e = findDates(g(hc.end));
      const r = { line, lat: s?.lat ?? null, lon: s?.lon ?? null, digits: s?.digits ?? 0, swapped: s?.swapped, note: [g(hc.name), g(hc.note), ...extra].filter(Boolean).join('. '), start: d.start, end: d.end || (e.start > d.start ? e.start : ''), unit: g(hc.unit) };
      if (!s) r.bad = 'No GPS numbers I can read in this line.'; rows.push(finish(r));
    }
    return rows;
  }
  let open = null, loose = '';
  for (const line of lines) {
    const t = line.trim(); if (!t) { if (open) open.closed = true; continue; }
    const s = findSpot(t);
    if (s) { const note = noteFrom(s.rest); open = { line: t, lat: s.lat, lon: s.lon, digits: s.digits, swapped: s.swapped, note, bare: !note }; rows.push(open); if (!note && loose && loose.row) { rows.splice(rows.indexOf(loose.row), 1); open.note = loose.row.note; open.line = loose.row.line + ' / ' + t; open.bare = false; } loose = ''; }
    else if (/\d{1,3}\.\d{3,}|\d\s*°|^\W*[NSEW]?\s*\d{2,3}\.\d+\b/i.test(clean(t))) { rows.push(open = { line: t, lat: null, lon: null, note: t, bad: 'I could only read part of the GPS spot in this line.' }); loose = ''; }
    else if (open && !open.closed && !open.bad) { open.note = [open.note, t].filter(Boolean).join('. ').replace(/\.\. /g, '. '); open.line += ' / ' + t; } // a line of words under a spot belongs to it
    else { const r = { line: t, lat: null, lon: null, note: t, bad: 'No GPS numbers I can read in this line.' }; rows.push(r); open = null; loose = { row: r }; } // or it may be the name above the next spot
  }
  return rows.map(finish);
}
globalThis.DigCoords = { findSpot, parseSites, findDates, findUnit, sameUnit, unitKeys, span, utmToLatLon };
})();
