// Checks for coords.js: node tools/test_sites.mjs   (made-up spots only)
import '../coords.js';
const { findSpot, parseSites, findDates, findUnit, sameUnit } = globalThis.DigCoords;
let bad = 0; const near = (a, b, t = .0005) => a && Math.abs(a.lat - b[0]) < t && Math.abs(a.lon - b[1]) < t;
const eq = (name, got, want) => { const g = JSON.stringify(got), w = JSON.stringify(want); if (g !== w) { bad++; console.log('FAIL', name, '\n  got ', g, '\n  want', w); } };
const P = [36.5219, -87.3594];
for (const t of ['36.5219, -87.3594', '36.5219,-87.3594 two bullets', '36.5219 -87.3594', '36.5219\t-87.3594', '(36.5219, -87.3594)', '-87.3594, 36.5219', '36.5219, 87.3594', '36.5219 N, 87.3594 W', '36.5219N 87.3594W', 'N36.5219 W87.3594', 'N 36.5219, W 87.3594', '36.5219° N, 87.3594° W', '36.5219°, -87.3594°',
  `36°31'18.8"N 87°21'33.8"W`, '36°31′18.8″N, 87°21′33.8″W', `36° 31' 18.8" N 87° 21' 33.8" W`, `N 36° 31' 18.8" W 87° 21' 33.8"`, `N36° 31.314' W087° 21.564'`, `36° 31.314' N, 87° 21.564' W`, 'N36 31.314 W087 21.564', 'N 36 31 18.8 W 87 21 33.8', '36 31 18.8 N 87 21 33.8 W', '36:31:18.8N 87:21:33.8W', "36º31’18.8”N 87º21’33.8”W", '36 degrees 31.314\' N 87 degrees 21.564\' W',
  'Lat: 36.5219 Lon: -87.3594', 'lat 36.5219, long -87.3594', 'Latitude 36.5219 Longitude -87.3594', 'https://www.google.com/maps/place/x/@36.5219,-87.3594,17z', 'https://maps.google.com/?q=36.5219,-87.3594', 'https://www.google.com/maps/search/?api=1&query=36.5219%2C-87.3594', 'geo:36.5219,-87.3594', '1. 36.5219, -87.3594 - camp', '3) Johnson farm: 36.5219, -87.3594 bullets', '\u221287.3594, 36.5219', '36.5219, \u221287.3594'])
  if (!near(findSpot(t), P)) { bad++; console.log('FAIL spot', t, findSpot(t)); }
// UTM and military grid for the same made-up spot, worked out with an independent formula below
{ const [e, n] = toUtm(...P, 16); if (!near(findSpot(`16S ${e.toFixed(0)} ${n.toFixed(0)}`), P)) { bad++; console.log('FAIL utm', findSpot(`16S ${e.toFixed(0)} ${n.toFixed(0)}`)); }
  if (!near(findSpot(`16S ${e.toFixed(0)}mE ${n.toFixed(0)}mN old camp`), P)) { bad++; console.log('FAIL utm2'); }
  // published example: White House is 18S UJ 23394 07396 (38.8977, -77.0365)
  if (!near(findSpot('18S UJ 23394 07396'), [38.8977, -77.0365], .001) || !near(findSpot('18SUJ2339407396 lawn'), [38.8977, -77.0365], .001)) { bad++; console.log('FAIL mgrs', findSpot('18S UJ 23394 07396')); } }
function toUtm(lat, lon, z) { const r = Math.PI / 180, a = 6378137, f = 1 / 298.257223563, n = f / (2 - f), A = a / (1 + n) * (1 + n * n / 4 + n ** 4 / 64), al = [n / 2 - 2 * n * n / 3 + 5 * n ** 3 / 16, 13 * n * n / 48 - 3 * n ** 3 / 5, 61 * n ** 3 / 240], e = 2 * Math.sqrt(n) / (1 + n), t = Math.sinh(Math.atanh(Math.sin(lat * r)) - e * Math.atanh(e * Math.sin(lat * r))), dl = (lon - (z * 6 - 183)) * r, x = Math.atan2(t, Math.cos(dl)), y = Math.atanh(Math.sin(dl) / Math.sqrt(1 + t * t));
  let E = y, N = x; al.forEach((c, j) => { const k = 2 * (j + 1); E += c * Math.cos(k * x) * Math.sinh(k * y); N += c * Math.sin(k * x) * Math.cosh(k * y); }); return [500000 + .9996 * A * E, .9996 * A * N]; }
for (const t of ['three bullets, 1863', 'Dover, TN, 2014, three minie balls', '3 miles east, 12 inches deep', 'Nov 4, 1863 to Nov 6, 1863', '31st Ohio 1863']) if (findSpot(t)) { bad++; console.log('FAIL should not be a spot', t, findSpot(t)); }
for (const [t, a, b] of [['Nov 4, 1863', '1863-11-04', ''], ['November 4th 1863', '1863-11-04', ''], ['Nov 4-6, 1863', '1863-11-04', '1863-11-06'], ['Nov 28 to Dec 3, 1863', '1863-11-28', '1863-12-03'], ['Dec 30, 1862 to Jan 3, 1863', '1862-12-30', '1863-01-03'], ['4 Nov 1863', '1863-11-04', ''], ['11/4/1863', '1863-11-04', ''], ['11/4/63', '1863-11-04', ''], ['1863-11-04', '1863-11-04', ''], ['winter 1863-64', '1863-12', '1864-02'], ['winter of 1863-1864', '1863-12', '1864-02'], ['Nov 1863', '1863-11', ''], ['June-July 1863', '1863-06', '1863-07'], ['1863', '1863', ''], ['1862-63', '1862', '1863'], ['dug in 2009', '', ''], ['June 24, 1863 found 2011', '1863-06-24', ''], ['Feb 30, 1863', '1863', '']])
  eq('date ' + t, findDates(t), { start: a, end: b });
for (const [t, u] of [['31st Ohio Infantry camp', '31st Ohio Infantry'], ['camp of the 8th Tenn Cav', '8th Tenn Cav'], ["Wilder's brigade, 2 nights", "Wilder's brigade"], ['three bullets', ''], ['13th USCT railroad guard', '13th USCT']]) eq('unit ' + t, findUnit(t), u);
eq('same', [sameUnit('31st Ohio', '31st Ohio Infantry'), sameUnit("Wilder's brigade", "17th Indiana Mounted Infantry (Wilder's brigade)"), sameUnit('8th Tenn Cav', '8th Tennessee Cavalry'), sameUnit('8th Tennessee Infantry', '8th Tennessee Cavalry'), sameUnit('31st Ohio', '31st Indiana Infantry'), sameUnit('13th USCT', '13th US Colored Infantry')], [2, 1, 2, 0, 0, 2]);
const L = parseSites(`36.5219, -87.3594, Johnson farm, 31st Ohio, Nov 4-6, 1863. Eagle buttons, two bullets
N36 31.314 W087 21.564 camp by the spring
second line of the note

Hilltop camp
35.9000, -86.8000
36.12, -86.77 rounded one
99.5000, 12.2222 nonsense
36.4 87 not enough
nothing here`);
eq('list', L.map(r => [r.lat, r.lon, r.note, r.start, r.end, r.unit, !!r.bad, r.warn.length]), [
  [36.5219, -87.3594, 'Johnson farm, 31st Ohio, Nov 4-6, 1863. Eagle buttons, two bullets', '1863-11-04', '1863-11-06', '31st Ohio', false, 0],
  [36.5219, -87.3594, 'camp by the spring. second line of the note', '', '', '', false, 0], [35.9, -86.8, 'Hilltop camp', '', '', '', false, 0],
  [36.12, -86.77, 'rounded one', '', '', '', false, 1], [null, null, 'nonsense', '', '', '', true, 0], [null, null, '36.4 87 not enough', '', '', '', true, 0], [null, null, 'nothing here', '', '', '', true, 0]]);
const C = parseSites(`Name,Latitude,Longitude,Date,Unit,Notes\n"Smith, back field",36.5219,-87.3594,"Nov 4, 1863",31st Ohio,"camp, two bullets"\nHill,36.1,-86.9,,,`);
eq('csv', C.map(r => [r.lat, r.lon, r.note, r.start, r.unit]), [[36.5219, -87.3594, 'Smith, back field. camp, two bullets', '1863-11-04', '31st Ohio'], [36.1, -86.9, 'Hill', '', '']]);
console.log(bad ? bad + ' failed' : 'all good'); process.exitCode = bad ? 1 : 0;
