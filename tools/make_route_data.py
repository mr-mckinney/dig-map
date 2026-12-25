# Build route-data.json (repo root), which the app reads to guess march routes between two confirmed sites.
#
# What goes in:
#   rivers  National Atlas 1:1,000,000 streams (USGS, public domain), Strahler order 2 and up (2 is a good-sized creek, 3 a small river like the Duck, 5 the Cumberland), thinned.
#   cross   fords, ferries and shoals from the federal place-name files (USGS GNIS), most marked "(historical)".
#   gaps, springs   from the same files.
#   roads   tools/route_roads.csv: main period roads and railroads, drawn town to town through GNIS town points.
#           Each is kept only if at least two of our own leads name it in period_road_or_route and sit within
#           8 miles of the line. Those lead ids are stored, so the app can show the source for every road.
#
# Usage: python3 tools/make_route_data.py <GNIS Text folder> <streaml010g without extension>
#   GNIS:    https://prd-tnm.s3.amazonaws.com/StagedProducts/GeographicNames/DomesticNames/DomesticNames_TN_Text.zip (and the other states)
#   Streams: https://prd-tnm.s3.amazonaws.com/StagedProducts/Small-scale/data/Hydrography/streaml010g.shp_nt00885.tar.gz
import csv, json, math, os, re, struct, sys, collections
base = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
gnis_dir, streams = sys.argv[1], sys.argv[2]
STATES = ['TN', 'KY', 'VA', 'WV', 'GA', 'AL', 'MS', 'NC']
BOX = (-91.2, 32.3, -76.0, 40.0)

def miles(a, b):
    k = math.cos(math.radians((a[0] + b[0]) / 2))
    return math.hypot((a[0] - b[0]) * 69.0, (a[1] - b[1]) * 69.17 * k)
def seg_miles(p, a, b):
    k = math.cos(math.radians(p[0])) * 69.17
    ax, ay, bx, by = (a[1] - p[1]) * k, (a[0] - p[0]) * 69, (b[1] - p[1]) * k, (b[0] - p[0]) * 69
    dx, dy = bx - ax, by - ay; l = dx * dx + dy * dy
    t = max(0, min(1, -(ax * dx + ay * dy) / l)) if l else 0
    return math.hypot(ax + t * dx, ay + t * dy)

# ---- place names ----
places, cross, gaps, springs = collections.defaultdict(list), [], [], []
for st in STATES:
    for r in csv.DictReader(open(os.path.join(gnis_dir, f'DomesticNames_{st}.txt'), encoding='utf-8-sig'), delimiter='|'):
        try: la, lo = round(float(r['prim_lat_dec']), 4), round(float(r['prim_long_dec']), 4)
        except ValueError: continue
        if not la: continue
        n, c = r['feature_name'], r['feature_class']; short = n.replace(' (historical)', '')
        if c == 'Populated Place': places[(short.lower(), st)].append((r['county_name'], la, lo))
        elif c in ('Crossing', 'Rapids') and re.search(r'\b(Ford|Ferry|Shoals?|Landing)\b', short): cross.append([short, la, lo])
        elif c == 'Gap': gaps.append([short, la, lo])
        elif c == 'Spring': springs.append([short, la, lo])

# ---- roads ----
leads = {l['id']: l for l in json.load(open(os.path.join(base, 'leads.json')))}
rows = [r for r in csv.DictReader(open(os.path.join(base, 'data', 'camp_mentions.csv'))) if r['period_road_or_route'].strip()]
def hit(words, text):
    return any(all(re.search(w, text, re.I) for w in alt.split('+')) for alt in words.split(';'))
roads, dropped, missing = [], [], []
for r in csv.DictReader(open(os.path.join(base, 'tools', 'route_roads.csv'))):
    pts = []
    for p in r['points'].split(';'):
        n, co, st = p.split(':'); c = [x for x in places.get((n.lower(), st), []) if x[0].lower().startswith(co.lower())] 
        if not c: missing.append((r['name'], p)); continue
        pts.append([c[0][1], c[0][2]])
    ev = []
    for m in rows:
        l = leads.get(m['id']); t = m['period_road_or_route']
        if r['kind'] != 'rail': t = re.sub(r'[\w&., ]*\b(Rail ?road|Railway|R\. ?R\.)[^;/]*', ' ', t)  # a railroad's name says nothing about a wagon road
        if not l or not l.get('lat') or l.get('checked') is False or not hit(r['words'], t): continue
        d = min(seg_miles((l['lat'], l['lon']), a, b) for a, b in zip(pts, pts[1:]))
        if d <= 8: ev.append((-l['stars'], d, l['id']))
    ev.sort()
    if len(ev) < 2: dropped.append((r['name'], len(ev))); continue
    roads.append({'n': r['name'], 'k': r['kind'], 'p': pts, 'c': len(ev), 'e': [e[2] for e in ev[:12]]})

# ---- rivers ----
def dbf(fn):
    f = open(fn, 'rb'); h = f.read(32); n, hl, rl = struct.unpack('<IHH', h[4:12]); F = []
    while True:
        d = f.read(32)
        if d[0] == 13: break
        F.append((d[:11].split(b'\0')[0].decode(), d[16]))
    f.seek(hl)
    for _ in range(n):
        r = f.read(rl); p = 1; o = {}
        for k, l in F: o[k] = r[p:p + l].decode('latin1').strip(); p += l
        yield o
def thin(P, tol):  # Douglas-Peucker, tolerance in degrees
    if len(P) < 3: return P
    keep = {0, len(P) - 1}; st = [(0, len(P) - 1)]
    while st:
        a, b = st.pop(); A, B = P[a], P[b]; dx, dy = B[1] - A[1], B[0] - A[0]; l = dx * dx + dy * dy; m, mi = tol, -1
        for i in range(a + 1, b):
            t = max(0, min(1, ((P[i][1] - A[1]) * dx + (P[i][0] - A[0]) * dy) / l)) if l else 0
            d = math.hypot(P[i][1] - A[1] - t * dx, P[i][0] - A[0] - t * dy)
            if d > m: m, mi = d, i
        if mi > 0: keep.add(mi); st += [(a, mi), (mi, b)]
    return [P[i] for i in sorted(keep)]
def enc(P):  # Google polyline format, 1e-4 degrees
    out, pa, pb = [], 0, 0
    for a, b in P:
        a, b = round(a * 1e4), round(b * 1e4)
        for v in (a - pa, b - pb):
            v = ~(v << 1) if v < 0 else v << 1
            while v >= 32: out.append(chr((32 | (v & 31)) + 63)); v >>= 5
            out.append(chr(v + 63))
        pa, pb = a, b
    return ''.join(out)
shx = open(streams + '.shx', 'rb').read()[100:]; shp = open(streams + '.shp', 'rb'); segs = collections.defaultdict(list)
for i, r in enumerate(dbf(streams + '.dbf')):
    s = int(r['Strahler'] or 0)
    if s < 2: continue
    o, l = struct.unpack('>ii', shx[i * 8:i * 8 + 8]); shp.seek(o * 2 + 8); b = shp.read(l * 2)
    if struct.unpack('<i', b[:4])[0] not in (3, 13): continue
    x0, y0, x1, y1 = struct.unpack('<4d', b[4:36])
    if x1 < BOX[0] or x0 > BOX[2] or y1 < BOX[1] or y0 > BOX[3]: continue
    np, n = struct.unpack('<ii', b[36:44]); parts = list(struct.unpack('<%di' % np, b[44:44 + 4 * np])) + [n]
    pt = struct.unpack('<%dd' % (2 * n), b[44 + 4 * np:44 + 4 * np + 16 * n])
    for a, z in zip(parts, parts[1:]): segs[(r['Name'], min(s, 6))].append([(pt[2 * k + 1], pt[2 * k]) for k in range(a, z)])
rivers = []
for (name, s), L in segs.items():  # join pieces end to end
    key = lambda p: (round(p[0], 5), round(p[1], 5)); starts = collections.defaultdict(list); ends = set()
    for q in L: starts[key(q[0])].append(q); ends.add(key(q[-1]))
    used = set()
    for q in sorted(L, key=lambda q: key(q[0]) in ends):
        if id(q) in used: continue
        used.add(id(q)); c = list(q)
        while True:
            nx = next((x for x in starts[key(c[-1])] if id(x) not in used), None)
            if nx is None: break
            used.add(id(nx)); c += nx[1:]
        rivers.append([name, s, enc(thin(c, .0011 if s > 2 else .0016))])
rivers.sort(key=lambda r: (-r[1], r[0]))
out = {'rivers': rivers, 'cross': cross, 'gaps': gaps, 'springs': springs, 'roads': roads}
json.dump(out, open(os.path.join(base, 'route-data.json'), 'w'), separators=(',', ':'))
print({k: len(v) for k, v in out.items()}, os.path.getsize(os.path.join(base, 'route-data.json')) // 1024, 'KB')
print('towns not found:', missing); print('roads dropped (fewer than two leads name them):', dropped)
print('roads kept:', [(r['n'], r['c']) for r in roads])
