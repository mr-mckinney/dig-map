# Rough map spots for leads, from USGS place names (GNIS Domestic Names, downloaded Dec 22, 2026).
# Order: (1) coordinates the source itself gives, (2) a named town/creek/ford/gap/spring in the lead's
# county (or unique in the state when no county), (3) the middle of the county. Nothing found: no spot.
# Every spot says how it was placed, so the map can be honest about how rough it is.
# Output: geo/lead_places.csv (id, lat, lon, how, matched, note)
import csv, os, re, glob, collections
base = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ST = {'Tennessee': 'TN', 'Virginia': 'VA', 'Georgia': 'GA', 'West Virginia': 'WV', 'Kentucky': 'KY', 'Alabama': 'AL', 'Mississippi': 'MS', 'North Carolina': 'NC'}
RANK = {'Populated Place': 0, 'Crossing': 1, 'Military': 1, 'Spring': 2, 'Gap': 2, 'Stream': 3, 'Bend': 3, 'Island': 4, 'Valley': 4, 'Summit': 5, 'Ridge': 5, 'Falls': 4, 'Flat': 5, 'Bar': 6, 'Lake': 6}
SKIP_CLASS = {'Census', 'Civil', 'Reservoir', 'Canal', 'Levee', 'Area', 'Range', 'Basin', 'Bay', 'Gut', 'Swamp', 'Pillar', 'Cliff', 'Cape', 'Rapids'}
def norm(s):
    s = s.lower().replace("'s ", ' ').replace("'", '').replace('’', '')
    s = re.sub(r'\(historical\)', '', s)
    s = re.sub(r'[^a-z0-9 ]', ' ', s)
    s = re.sub(r'\bmt\b', 'mount', s); s = re.sub(r'\bft\b', 'fort', s); s = re.sub(r'\bst\b', 'saint', s)
    return ' '.join(s.split())
idx = collections.defaultdict(list)          # (state, name) -> features
county_pts = collections.defaultdict(list)   # (state, county) -> points
for fn in glob.glob(os.path.join(base, 'geo', 'gnis', 'Text', 'DomesticNames_*.txt')):
    for r in csv.DictReader(open(fn, encoding='utf-8-sig'), delimiter='|'):
        st = ST.get(r['state_name'])
        if not st: continue
        try: lat, lon = float(r['prim_lat_dec']), float(r['prim_long_dec'])
        except ValueError: continue
        if not lat or not lon: continue
        cty = norm(r['county_name'])
        if r['feature_class'] not in SKIP_CLASS:
            county_pts[(st, cty)].append((lat, lon))
            idx[(st, norm(r['feature_name']))].append((r['feature_class'], cty, lat, lon, r['feature_name']))
COORD = re.compile(r'(?<![\d.])(3[0-9]\.\d{3,})\s*,\s*(-(?:7[5-9]|8[0-9]|9[0-1])\.\d{3,})')
COORD_NW = re.compile(r'(3[0-9]\.\d{2,})\s*\u00b0?\s*N\s*,?\s*((?:7[5-9]|8[0-9]|9[0-1])\.\d{2,})\s*\u00b0?\s*W')
STOP = {'camp', 'camped', 'near', 'the', 'and', 'on', 'at', 'of', 'in', 'to', 'union', 'confederate', 'army', 'battle', 'road', 'pike', 'march', 'headquarters', 'hospital', 'church', 'house', 'farm', 'county', 'river', 'creek', 'mill', 'ford', 'ferry', 'gap', 'station', 'depot', 'mountain', 'valley', 'spring', 'springs'}
SUFFIX_FIX = [('rivers', 'river'), ('creeks', 'creek'), ('forks', 'fork')]
FEATURE_WORDS = {'creek', 'river', 'gap', 'ford', 'ferry', 'mountain', 'ridge', 'church', 'crossing', 'mill', 'mills', 'spring', 'springs', 'fork', 'branch', 'run', 'knob', 'hill', 'island', 'shoals', 'bridge', 'station', 'depot', 'cove', 'hollow', 'bluff', 'landing'}
def phrases(text):
    # Capitalized word runs in order of appearance, e.g. "Cain Mill"; "Holston and Nolichucky Rivers" -> each river.
    found = []
    for m in re.finditer(r"(?:[A-Z][a-zA-Z'’.]+(?:\s+(?:of|the|de|du)\s+)?\s*){1,5}", text):
        p = m.group(0).strip().rstrip('.')
        if p: found.append((m.start(), p))
    for m in re.finditer(r"([A-Z][a-z]+) and ([A-Z][a-z]+) (Rivers|Creeks)", text):
        k = m.group(3)[:-1]; found += [(m.start(), m.group(1) + ' ' + k), (m.start() + 1, m.group(2) + ' ' + k)]
    out = []
    for _, p in sorted(found):
        n = norm(p)
        for a, b in SUFFIX_FIX: n = re.sub(r'\b%s\b' % a, b, n)
        words = n.split(); subs = []
        for L in range(len(words), 0, -1):
            for i in range(len(words) - L + 1):
                sub = ' '.join(words[i:i + L])
                if L == 1 and (sub in STOP or len(sub) < 4): continue
                if all(w in STOP for w in sub.split()): continue
                subs.append(sub)
        if subs: out.append((n, subs))
    return out
STATES_OF = collections.defaultdict(set)
for (st, nm), feats in idx.items():
    if any(f[0] == 'Populated Place' for f in feats): STATES_OF[nm].add(st)
def place(row):
    st, cty = row['state'].strip(), norm(row['county'] or '')
    text = ' '.join([row['place_clue'] or '', row['notes'] or '', row['quote'] or ''])
    m = COORD.search(text)
    if m: return float(m.group(1)), float(m.group(2)), 'source', 'coordinates given in the source notes', ''
    m = COORD_NW.search(text)
    if m: return float(m.group(1)), -float(m.group(2)), 'source', 'coordinates given in the source notes', ''
    for full, subs in phrases(row['place_clue'] or ''):
        for ph in subs:
            feats = idx.get((st, ph), [])
            if not feats: continue
            inc = [f for f in feats if cty and f[1] == cty]
            if cty and not inc: continue
            dropped = set(full.split()) - set(ph.split())
            if not inc:
                # no county to check against: only the whole name counts, and it must not also be a town in another state
                if ph != full: continue
                if len(STATES_OF.get(ph, set()) - {st}) > 0: continue
            elif dropped & FEATURE_WORDS and not (set(ph.split()) & FEATURE_WORDS):
                continue  # "Mason's Creek" must not land on the town of Mason
            pool = sorted(inc or feats, key=lambda f: RANK.get(f[0], 7))
            top = [f for f in pool if RANK.get(f[0], 7) == RANK.get(pool[0][0], 7)]
            if not inc and len(top) > 1: continue
            if not inc and len(ph.split()) == 1 and pool[0][0] != 'Populated Place': continue
            f = top[0]; lat = sum(x[2] for x in top) / len(top); lon = sum(x[3] for x in top) / len(top)
            how = 'place' if inc or len(ph.split()) > 1 else 'name'
            return lat, lon, how, f"{f[4]} ({f[0].lower()}{', ' + f[1].title() + ' County' if f[1] else ''})", (f'{len(top)} features with this name in the county; placed between them' if len(top) > 1 else '')
    pts = county_pts.get((st, cty)) if cty else None
    if pts:
        return sum(p[0] for p in pts) / len(pts), sum(p[1] for p in pts) / len(pts), 'county', f"middle of {row['county'].strip()} County", ''
    return None
rows = list(csv.DictReader(open(os.path.join(base, 'camp_mentions.csv'))))
out = []; c = collections.Counter()
for r in rows:
    p = place(r)
    if p: out.append({'id': r['id'], 'lat': round(p[0], 5), 'lon': round(p[1], 5), 'how': p[2], 'matched': p[3], 'note': p[4]}); c[p[2]] += 1
    else: c['none'] += 1
with open(os.path.join(base, 'geo', 'lead_places.csv'), 'w', newline='') as fh:
    w = csv.DictWriter(fh, fieldnames=['id', 'lat', 'lon', 'how', 'matched', 'note']); w.writeheader(); w.writerows(out)
print(len(rows), 'leads', dict(c))
