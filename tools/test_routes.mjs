// Runs routes.js on famous marches whose real road is known, to see how close the guesses come. Needs internet for the ground
// pictures (kept in the temp folder).   node tools/test_routes.mjs [number]
import '../coords.js'; import '../routes.js';
import fs from 'fs'; import os from 'os'; import path from 'path'; import zlib from 'zlib'; import { fileURLToPath } from 'url'; import { execFileSync } from 'child_process';
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), keep = path.join(os.tmpdir(), 'digmap-ground'); fs.mkdirSync(keep, { recursive: true });
const data = JSON.parse(fs.readFileSync(path.join(root, 'route-data.json'))), leads = JSON.parse(fs.readFileSync(path.join(root, 'leads.json')));
function png(buf) { let p = 8, w, h, ct, id = []; while (p < buf.length) { const n = buf.readUInt32BE(p), t = buf.toString('latin1', p + 4, p + 8), d = buf.subarray(p + 8, p + 8 + n); if (t === 'IHDR') { w = d.readUInt32BE(0); h = d.readUInt32BE(4); ct = d[9]; } else if (t === 'IDAT') id.push(d); p += 12 + n; } const r = zlib.inflateSync(Buffer.concat(id)), b = ct === 6 ? 4 : 3, L = w * b, o = Buffer.alloc(h * L), out = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) { const f = r[y * (L + 1)]; for (let x = 0; x < L; x++) { const v = r[y * (L + 1) + 1 + x], a = x >= b ? o[y * L + x - b] : 0, u = y ? o[(y - 1) * L + x] : 0, c = x >= b && y ? o[(y - 1) * L + x - b] : 0, q = a + u - c, pa = Math.abs(q - a), pb = Math.abs(q - u), pc = Math.abs(q - c); o[y * L + x] = v + (f === 1 ? a : f === 2 ? u : f === 3 ? (a + u) >> 1 : f === 4 ? (pa <= pb && pa <= pc ? a : pb <= pc ? u : c) : 0); } for (let x = 0; x < w; x++) for (let k = 0; k < 4; k++) out[(y * w + x) * 4 + k] = k < b ? o[y * L + x * b + k] : 255; } return out; }
const loadTile = async (z, x, y) => { const f = path.join(keep, `${z}-${x}-${y}.png`); if (!fs.existsSync(f)) execFileSync('curl', ['-sf', '-m', '30', '-o', f, `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${x}/${y}.png`]); return png(fs.readFileSync(f)); };
const S = (lat, lon, start, unit = '', end = '') => ({ lat, lon, start, end, unit });
const TESTS = [
  ['Columbia to Franklin, Nov 29 to 30, 1864: real road is the Franklin and Columbia Pike through Spring Hill', S(35.615, -87.035, '1864-11-29'), S(35.925, -86.869, '1864-11-30'), [[35.7512, -86.93], [35.8023, -86.9114]]],
  ['Fort Henry to Fort Donelson, Feb 12, 1862', S(36.496, -88.04, '1862-02-12'), S(36.493, -87.856, '1862-02-12'), []],
  ['Murfreesboro to Manchester, June 24 to 27, 1863: Wilder through Hoover\'s Gap', S(35.846, -86.392, '1863-06-24', "Wilder's brigade"), S(35.482, -86.089, '1863-06-27', "Wilder's brigade"), [[35.61, -86.27]]],
  ['Columbia to Savannah, Mar 31 to Apr 6, 1862: Buell by Waynesboro', S(35.615, -87.035, '1862-03-31'), S(35.225, -88.249, '1862-04-06'), [[35.5342, -87.207], [35.3195, -87.762]]],
  ['Winchester to New Market up the Valley Pike', S(39.186, -78.163, '1864-05-09'), S(38.648, -78.671, '1864-05-14'), [[38.989, -78.36], [38.882, -78.506]]],
  ['Knoxville to Cumberland Gap', S(35.96, -83.92, '1863-09-05'), S(36.6, -83.665, '1863-09-09'), []]
  ,['Dates 17 months apart: Manchester to Columbia', S(35.482, -86.089, '1863-06-27', "Wilder's brigade"), S(35.615, -87.035, '1864-11-29'), []]
  ,['Nashville to Clarksville, two sites with no unit and only a month', S(36.1622, -86.7744, '1863-12'), S(36.5298, -87.3595, '1864-01'), []],
  ['A long one: Chattanooga to Knoxville, Nov 28 to Dec 6, 1863 (Sherman)', S(35.0456, -85.3097, '1863-11-28'), S(35.9606, -83.9207, '1863-12-06'), [[35.443, -84.593]]]
];
const only = process.argv[2];
for (const [i, [name, from, to, through]] of TESTS.entries()) {
  if (only && +only !== i + 1) continue; const t0 = Date.now(), res = await DigRoutes.guess({ from, to, data, leads, loadTile, mode: 'foot' });
  console.log(`\n${i + 1}. ${name}  [${Date.now() - t0} ms, squares of ${Math.round(res.cell)} m, straight ${res.straight.toFixed(1)} mi]`);
  for (const r of res.routes) {
    const off = through.map(q => (Math.min(...r.pts.map(p => DigRoutes.dist(p, q))) / 1609).toFixed(1));
    console.log(`  ${r.n}. ${r.name}: ${r.miles.toFixed(1)} mi, ${r.stars} stars (${r.score.toFixed(2)}), up ${r.upFt} ft, ${r.kind}; miles off the real road at check points: ${off.join(', ') || 'none'}\n     roads ${r.roads.map(x => x.n + ' ' + x.miles.toFixed(0)).join('; ')} | rivers ${r.crossings.map(x => x.river + (x.at ? ' at ' + x.at : x.road ? ' on ' + x.road : ' OPEN')).join('; ')} | gaps ${r.gaps.map(x => x.n).join(', ')} | same ${r.same.map(x => x.l.id).join()} others ${r.others.length} more ${r.more}\n     ${r.pace.say}`);
  }
  const t1 = Date.now(), st = await DigRoutes.stops(res.routes[0], res, { data, leads, loadTile, mode: 'foot' });
  for (const s of st) console.log('     stop', s.k, s.when, s.lead ? `lead ${s.lead.id} ${DigRoutes.short(s.lead)} (${s.lead.date}, ${s.lead.unit})` : `${s.lat},${s.lon} ${s.stars}* water ${Math.round(s.water)}m ${s.waterName} spring ${s.spring} above ${s.above.toFixed(0)}ft slope ${(s.slope * 100).toFixed(1)}% south ${s.south} rise ${s.rise.toFixed(0)}ft road ${s.road.toFixed(0)}m`); console.log('     stops took', Date.now() - t1, 'ms');
}
