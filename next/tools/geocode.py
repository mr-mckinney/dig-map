# Rough map spots for leads, from USGS place names (GNIS Domestic Names, downloaded Dec 22, 2026).
# Order: (1) coordinates the source itself gives, (2) a named town/creek/ford/gap/spring in the lead's
# county (or unique in the state when no county), (3) the middle of the county. Nothing found: no spot.
# Every spot says how it was placed, so the map can be honest about how rough it is.
# Input: data/camp_mentions.csv and the GNIS state files in geo/gnis/Text/DomesticNames_<ST>.txt
# (download DomesticNames_<ST>_Text.zip for TN KY VA WV GA AL MS NC MD PA from
# https://prd-tnm.s3.amazonaws.com/StagedProducts/GeographicNames/DomesticNames/ and unzip into geo/gnis/;
# geo/ is a working folder and isn't kept in the repo).
# tools/geocode_by_hand.csv names the exact USGS place for leads read by hand; tools/geocode_skip.csv lists leads to leave without a spot.
# Output: geo/lead_places.csv (id, lat, lon, how, matched, note).
# By default only leads that have no map spot in leads.json yet are placed (new leads), so spots made
# earlier stay exactly as they were. --all places every lead again; --redo <file> places the listed ids again.
import csv, os, re, glob, collections
base = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ST = {'Tennessee': 'TN', 'Virginia': 'VA', 'Georgia': 'GA', 'West Virginia': 'WV', 'Kentucky': 'KY', 'Alabama': 'AL', 'Mississippi': 'MS', 'North Carolina': 'NC', 'Maryland': 'MD', 'Pennsylvania': 'PA'}
RANK = {'Populated Place': 0, 'Crossing': 1, 'Military': 1, 'Spring': 2, 'Gap': 2, 'Stream': 3, 'Bend': 3, 'Island': 4, 'Valley': 4, 'Summit': 5, 'Ridge': 5, 'Falls': 4, 'Flat': 5, 'Bar': 6, 'Lake': 6}
SKIP_CLASS = {'Census', 'Civil', 'Reservoir', 'Canal', 'Levee', 'Area', 'Range', 'Basin', 'Bay', 'Gut', 'Swamp', 'Pillar', 'Cliff', 'Cape', 'Rapids'}
def norm(s):
    s = s.lower().replace("'s ", ' ').replace("'", '').replace('’', '')
    s = re.sub(r'\(historical\)', '', s)
    s = re.sub(r'[^a-z0-9 ]', ' ', s)
    s = re.sub(r'\bmt\b', 'mount', s); s = re.sub(r'\bft\b', 'fort', s); s = re.sub(r'\bst\b', 'saint', s)
    return ' '.join(s.split())
# Virginia's independent cities are their own "county" in GNIS; period sources put them in the county around them.
CITY_IN = {'winchester': 'frederick', 'harrisonburg': 'rockingham', 'staunton': 'augusta', 'waynesboro': 'augusta', 'lexington': 'rockbridge', 'buena vista': 'rockbridge', 'covington': 'alleghany', 'fredericksburg': 'spotsylvania', 'charlottesville': 'albemarle', 'manassas': 'prince william', 'manassas park': 'prince william', 'fairfax': 'fairfax', 'falls church': 'fairfax', 'alexandria': 'fairfax', 'petersburg': 'dinwiddie', 'hopewell': 'prince george', 'colonial heights': 'chesterfield', 'emporia': 'greensville', 'franklin': 'southampton', 'radford': 'montgomery', 'salem': 'roanoke', 'roanoke': 'roanoke', 'lynchburg': 'campbell', 'danville': 'pittsylvania', 'bristol': 'washington', 'williamsburg': 'james city', 'richmond': 'henrico'}
city_idx = collections.defaultdict(list)     # same, for features in those cities, filed under the county around them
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
            if st == 'VA' and cty.endswith(' city') and '(city)' in r['county_name']:
                city = cty[:-5]
                city_idx[norm(r['feature_name'])].append((r['feature_class'], CITY_IN.get(city, city), lat, lon, r['feature_name']))
                if city not in CITY_IN: county_pts[(st, city)].append((lat, lon))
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
def place(row, county_middle=True):
    st, cty = row['state'].strip(), norm(row['county'] or '')
    text = ' '.join([row['place_clue'] or '', row['notes'] or '', row['quote'] or ''])
    m = COORD.search(text)
    if m: return float(m.group(1)), float(m.group(2)), 'source', 'coordinates given in the source notes', ''
    m = COORD_NW.search(text)
    if m: return float(m.group(1)), -float(m.group(2)), 'source', 'coordinates given in the source notes', ''
    for full, subs in phrases(row['place_clue'] or ''):
        for ph in subs:
            feats = idx.get((st, ph), [])
            inc = [f for f in feats if cty and f[1] == cty]
            if cty and not inc and st == 'VA': inc = [f for f in city_idx.get(ph, []) if f[1] == cty]
            if not feats and not inc: continue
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
            if not inc and pool[0][0] == 'Stream': continue  # GNIS puts a stream at its mouth, which can be 100 miles from the camp
            f = top[0]; lat = sum(x[2] for x in top) / len(top); lon = sum(x[3] for x in top) / len(top)
            how = 'place' if inc or len(ph.split()) > 1 else 'name'
            return lat, lon, how, f"{f[4]} ({f[0].lower()}{', ' + f[1].title() + ' County' if f[1] else ''})", (f'{len(top)} features with this name in the county; placed between them' if len(top) > 1 else '')
    pts = county_pts.get((st, cty)) if cty and county_middle else None
    if pts:
        return sum(p[0] for p in pts) / len(pts), sum(p[1] for p in pts) / len(pts), 'county', f"middle of {row['county'].strip()} County", ''
    return None
import json, sys
rows = list(csv.DictReader(open(os.path.join(base, 'data', 'camp_mentions.csv'))))
if not idx: sys.exit('No GNIS files found in geo/gnis/Text/; see the note at the top of this file.')
done = set()
if '--all' not in sys.argv and os.path.exists(os.path.join(base, 'leads.json')):
    done = {o['id'] for o in json.load(open(os.path.join(base, 'leads.json'))) if o.get('lat') is not None}
if '--redo' in sys.argv:   # --redo <file>: place these lead ids again (one per line), e.g. after a checking pass changed their place
    done -= {x.strip() for x in open(sys.argv[sys.argv.index('--redo') + 1]) if x.strip()}
gp = os.path.join(base, 'geo', 'lead_places.csv')
keep = [r for r in csv.DictReader(open(gp))] if done and os.path.exists(gp) else []
skip = {r['id'] for r in csv.DictReader(open(os.path.join(base, 'tools', 'geocode_skip.csv')))}   # looked at by hand: the name match is not where the camp was
by_hand = {r['id']: r for r in csv.DictReader(open(os.path.join(base, 'tools', 'geocode_by_hand.csv')))}   # the passage settles which named place it is, but its spelling or a missing county hides it
todo = [r for r in rows if r['id'] not in done and r['id'] not in skip]
keep = [r for r in keep if r['id'] not in {t['id'] for t in todo}]
out = []; c = collections.Counter()
for r in todo:
    p = None; h = by_hand.get(r['id'])
    if h:
        f = sorted((f for f in idx[(h['state'], norm(h['feature']))] if f[1] == norm(h['county'])), key=lambda f: RANK.get(f[0], 7))
        if not f: sys.exit(f"{r['id']}: no {h['feature']} in {h['county']} County, {h['state']}")
        p = f[0][2], f[0][3], 'place', f"{f[0][4]} ({f[0][0].lower()}, {h['county'][:1].upper() + h['county'][1:]}{'' if h['county'].endswith(' city') else ' County'})", h['why']
    elif '/' in r['county']:
        # the source leaves it between two or more counties: look for the named place in each, else the first county's middle
        parts = [x.strip() for x in r['county'].split('/') if x.strip()]
        for i, cty in enumerate(parts):
            p = place(dict(r, county=cty), county_middle=False)
            if p: break
        if not p and parts:
            p = place(dict(r, county=parts[0]))
            if p: p = p[:4] + ('the source names ' + ' or '.join(parts) + ' County',)
    else:
        p = place(r)
    if p: out.append({'id': r['id'], 'lat': round(p[0], 5), 'lon': round(p[1], 5), 'how': p[2], 'matched': p[3], 'note': p[4]}); c[p[2]] += 1
    else: c['none'] += 1
os.makedirs(os.path.dirname(gp), exist_ok=True)
with open(gp, 'w', newline='') as fh:
    w = csv.DictWriter(fh, fieldnames=['id', 'lat', 'lon', 'how', 'matched', 'note']); w.writeheader(); w.writerows(keep + out)
print(len(todo), 'leads placed this run (of', len(rows), 'in all)', dict(c))
