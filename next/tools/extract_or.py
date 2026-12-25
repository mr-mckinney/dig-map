import re, sys, csv, os, glob, urllib.parse
src_dir, out_csv = sys.argv[1], sys.argv[2]
HDR = "id,state,county,lead_type,place_clue,period_road_or_route,unit,side,date_start,date_end,duration_days,troop_size,hurried_exit,quote,source_title,source_type,source_volume_page,source_url,run,map_source,lat,lon,confidence,notes".split(',')
TRIG = [
 ('winter quarters', r'winter[- ]quarters|went into quarters|huts for the winter'),
 ('hasty retreat/rout', r'threw away (?:their|his)? ?(?:arms|guns|knapsacks|blankets)|in (?:great |the utmost |much )?(?:confusion|disorder|haste)|precipitate(?:ly)? (?:retreat|flight)|fled (?:in|across|through|toward|to)|stampeded?|routed|abandon(?:ed|ing) (?:his|their|the) (?:camp|wagons|train|baggage|stores|guns|artillery)|left (?:his|their) (?:camp|baggage|wagons|dead)|burned (?:his|their) (?:camp|wagons|stores|train)|camp equipage'),
 ('resupply/depot/trading post', r'(?:commissary|quartermaster|ordnance) (?:stores|depot)|depot of supplies|supply depot|drew (?:rations|supplies|forage)|forage(?:d)? (?:at|from|near)'),
 ('camp', r'\b(?:en)?camped\b|went into camp|bivouack?(?:ed|ing)?|camp(?:ing)? (?:at|near|on)|lay in camp|remained in camp|established (?:a |my |our )?camp'),
 ('march halt/route', r'halted for the night|halted at|marched (?:to|via|by way of)|moved (?:to|via)'),
]
TRIG_RE = [(t, re.compile(p, re.I)) for t,p in TRIG]
STATE = [('WV', r'W\.\s?Va\b|West Virginia'), ('TN', r'Tenn\b|Tennessee'), ('KY', r'\bKy\b|Kentucky'),
         ('VA', r'\bVa\b|Virginia'), ('NC', r'N\.\s?C\b|North Carolina'), ('GA', r'\bGa\b|Georgia'),
         ('AL', r'\bAla\b|Alabama'), ('MS', r'\bMiss\b|Mississippi'), ('AR', r'\bArk\b|Arkansas'), ('MO', r'\bMo\b\.|Missouri')]
STATE_RE = [(s, re.compile(p)) for s,p in STATE]
CAP = r"(?:[A-Z][a-z'’]+\.?(?:\s+(?:[A-Z][a-z'’]+|de|of|the)\.?){0,3})"
PLACE_PATS = [
 re.compile(r"\b(?:Mr\.|Mrs\.|Dr\.|Colonel|Squire|Widow|Captain|Judge|Major)\s+[A-Z][a-z]+(?:'s|’s)?(?:\s+(?:farm|house|mill|place|plantation|residence|store|ford|ferry|spring|tan-?yard))?"),
 re.compile(r"\b" + CAP + r"(?:'s|’s)\s+(?:farm|house|mill|mills|place|plantation|residence|store|ford|ferry|spring|springs|cross[- ]roads|crossroads|tavern|church|bridge|shop|gap|tan-?yard|landing)\b", re.I),
 re.compile(r"\b" + CAP + r"\s+(?:Creek|River|Run|Fork|Branch|Gap|Station|Springs?|Ford|Ferry|Mills?|Church|Cross[- ]?Roads|Crossroads|Bridge|Landing|Hill|Mountain|Knob|Pike|Turnpike|Road|Valley|Cove|Depot|Furnace|Tavern|Pond|Hollow)\b"),
 re.compile(r"\b(?:at|near|to|from|of|in|toward|towards|beyond)\s+(" + CAP + r")(?=[,.;:]?\s)"),
]
STOP = set("The I We It He They This That On In At Near General Colonel Captain Major Lieutenant Sir Your My Our His Their Division Brigade Regiment Corps Army Headquarters March April May June July August September October November December January February Monday Tuesday Wednesday Thursday Friday Saturday Sunday Union Confederate Federal Federals Rebels Rebel Enemy United States".split())
DATE_RE = re.compile(r"(January|February|March|April|May|June|July|August|September|October|November|December)\s+(\d{1,2}),?\s+(18[6][0-5])")
MON = {m:i+1 for i,m in enumerate("January February March April May June July August September October November December".split())}
RPT_RE = re.compile(r"(?:No\.\s*\d+\.?\s*)?Reports?\s+of\s+([^.\n]{5,120})", re.I)
PAGE_RE = re.compile(r"^\s*(\d{1,4})\s+[A-Z][A-Z .,&'-]{8,}\s*(?:\[|$)|(?:\]|CHAP\.[^\n]{0,80}?)\s+(\d{1,4})\s*$")
def norm(t):
    t = t.replace('\u00ad','')
    t = re.sub(r'-\s*\n\s*', '', t)
    return t
def phrase_around(win, pos):
    left = re.sub(r'[^A-Za-z ]',' ',win[:pos]).split()[-2:]
    right = re.sub(r'[^A-Za-z ]',' ',win[pos:]).split()[:3]
    return ' '.join(left+right)
def first_place(win):
    for p in PLACE_PATS:
        for m in p.finditer(win):
            s = (m.group(1) if m.groups() else m.group(0)).strip(' ,.;')
            s = re.split(r'(?<!Mr)(?<!Mrs)(?<!Dr)(?<!St)\.\s', s)[0].strip(' ,.;')
            w = s.split()
            if not w or w[0] in STOP or len(s) < 4: continue
            return s
    return ''
rows = []; n = 0
for f in sorted(glob.glob(os.path.join(src_dir, 's1_*.txt'))):
    vol = os.path.basename(f)[3:-4]
    vnum, part = int(vol[2:4]), (int(vol[4:6]) if len(vol) > 4 else 1)
    ident = f"warofrebellion{vol}rootrich"
    raw = open(f, errors='replace').read()
    lines = raw.split('\n')
    page = None; rpt = ''; last_date = ''; last_state = ''
    buf = []  # (lineno, text, page, rpt, date, state)
    for i, ln in enumerate(lines):
        pm = PAGE_RE.search(ln)
        if pm: page = pm.group(1) or pm.group(2)
        rm = RPT_RE.search(ln)
        if rm: rpt = ' '.join(rm.group(1).split())[:120]
        dm = DATE_RE.search(ln)
        if dm: last_date = f"{dm.group(3)}-{MON[dm.group(1)]:02d}-{int(dm.group(2)):02d}"
        for s, sr in STATE_RE:
            if sr.search(ln): last_state = s; break
        buf.append((ln, page, rpt, last_date, last_state))
    text_lines = [b[0] for b in buf]
    for i, (ln, page, rpt, d, st) in enumerate(buf):
        for t, tr in TRIG_RE:
            m = tr.search(ln)
            if not m: continue
            win = ' '.join(' '.join(text_lines[max(0,i-1):i+3]).split())
            win = norm(win)
            pos = win.lower().find(m.group(0).lower()[:8])
            start = max(0, pos-140); q = win[start:start+300]
            q = re.sub(r'^\S*\s', '', q) if start else q
            words = q.split(); q = ' '.join(words[:48])
            place = first_place(win[max(0,pos-40):pos+220])
            if not place: break
            local_state = ''
            near = win[max(0,pos-60):pos+200]
            best = None
            for s, sr in STATE_RE:
                mm = sr.search(near)
                if mm and (best is None or mm.start() < best[1]): best = (s, mm.start())
            if best: local_state = best[0]
            state = local_state or st
            hi = bool(re.search(r"(?:'s|’s)\s+(?:farm|house|mill|place|plantation|ford|ferry|spring|cross|tavern|church|store)|Mr\.|Mrs\.|Dr\.", place, re.I))
            conf = 'high' if hi and d else ('medium' if (state and d) else 'low')
            hurried = 'yes' if t == 'hasty retreat/rout' else ''
            n += 1
            rows.append({'id': f"OR-{vnum:02d}-{part}-{n:05d}", 'state': state, 'county': '', 'lead_type': t,
              'place_clue': place, 'unit': '', 'side': '', 'date_start': d, 'hurried_exit': hurried,
              'quote': q, 'source_title': f"Official Records, Series I, Vol. {vnum}, Part {part}" + (f"; report of {rpt}" if rpt else ''),
              'source_type': 'official_records', 'source_volume_page': f"Ser. I vol. {vnum} pt. {part}, p. {page or '?'} (OCR line {i+1})",
              'source_url': f"https://archive.org/details/{ident}/mode/2up?q=" + urllib.parse.quote('"' + phrase_around(win, pos) + '"'), 'run': 'run2-or-bulk-2026-12-21', 'confidence': conf,
              'notes': 'auto-extracted from OCR; date is nearest dated line above, state from nearby text; verify on page'})
            break
with open(out_csv, 'w', newline='') as fh:
    w = csv.DictWriter(fh, fieldnames=HDR); w.writeheader()
    for r in rows: w.writerow({k: r.get(k, '') for k in HDR})
print(len(rows), 'rows')
