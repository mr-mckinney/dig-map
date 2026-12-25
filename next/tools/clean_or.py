# Clean up the auto-extracted Official Records rows (ids starting OR-) in data/camp_mentions.csv.
#
#   python3 tools/clean_or.py                      fix scan errors and dates using the stored passages
#   python3 tools/clean_or.py --text-dir <folder>  also extend quotes to whole sentences and date them from the
#                                                  whole report; <folder> holds the volumes as s1_<vol>.txt (tools/dl_or.sh)
#                                                  Without it, rows cleaned before keep their quote and date.
#   python3 tools/clean_or.py --dry-run            report only
#   python3 tools/clean_or.py --selftest
#
# Then run tools/merge.py and tools/make_leads_json.py. Ids, row order and map spots never change, and a second run
# changes nothing. Rules:
# - Text: only the corrections listed in tools/or_word_fixes.csv (reviewed by hand) and the patterns in repair(). A digit
#   that can't be settled stays as scanned ("0 a. m." may be 6, 8 or 9) and is flagged in notes.
# - Quotes that still start or stop mid-sentence get "…" at that end.
# - date_start is the event's date when the passage gives one. The date the extractor stored was only the nearest dated
#   line above, usually the report's own date. It is kept in notes as "dated line above: <date>" and is used as the date
#   only for dispatches, which are written on the spot. Otherwise date_start is a month (YYYY-MM) or blank.
# - State: the extractor guessed it from nearby text. tools/or_state_fixes.csv lists the rows, reviewed by hand, whose own
#   passage names a place that settles another state (today's lines, so Harper's Ferry is WV). The rest stay a guess.
# - data/or_checked.csv holds rows read on the scanned page. Its non-empty fields win over everything here ("-" blanks a field).
import csv, datetime as dt, os, re, sys
from collections import Counter
base = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA, WORDS, CHECKED, STATES = (os.path.join(base, *p) for p in (('data', 'camp_mentions.csv'), ('tools', 'or_word_fixes.csv'), ('data', 'or_checked.csv'), ('tools', 'or_state_fixes.csv')))
MONTHS = 'January February March April May June July August September October November December'.split()
MON = {m.lower(): i + 1 for i, m in enumerate(MONTHS)}
D = dt.date
# Dates each volume covers, from the "Contents of preceding volumes" list printed in vol. 45 pt. 1. Vols. 45-52 from their own titles.
SPAN = {16: (D(1862,6,10), D(1862,10,31)), 17: (D(1862,6,10), D(1863,1,20)), 19: (D(1862,9,3), D(1862,11,14)), 20: (D(1862,11,1), D(1863,1,20)),
        21: (D(1862,11,15), D(1863,1,25)), 23: (D(1863,1,21), D(1863,8,10)), 25: (D(1863,1,26), D(1863,6,3)), 27: (D(1863,6,3), D(1863,8,3)),
        29: (D(1863,8,4), D(1863,12,31)), 30: (D(1863,8,11), D(1863,10,19)), 31: (D(1863,10,20), D(1863,12,31)), 32: (D(1864,1,1), D(1864,4,30)),
        33: (D(1864,1,1), D(1864,4,30)), 36: (D(1864,5,1), D(1864,6,12)), 37: (D(1864,5,1), D(1864,8,3)), 38: (D(1864,5,1), D(1864,9,8)),
        39: (D(1864,5,1), D(1864,11,13)), 40: (D(1864,6,13), D(1864,7,31)), 42: (D(1864,8,1), D(1864,12,31)), 43: (D(1864,8,4), D(1864,12,31)),
        45: (D(1864,11,14), D(1865,1,23)), 46: (D(1865,1,1), D(1865,6,30)), 49: (D(1865,1,1), D(1865,6,30)),
        51: (D(1861,1,1), D(1865,6,30)), 52: (D(1861,1,1), D(1865,6,30))}
# Parts that are correspondence throughout, and the printed page where correspondence starts in mixed parts.
LETTERS = {'16-2', '17-2', '20-2', '23-2', '25-2', '27-3', '29-2', '30-4', '31-3', '32-2', '32-3', '36-3', '37-2', '38-4', '38-5', '39-2', '39-3',
           '40-3', '42-2', '42-3', '43-2', '45-2', '46-2', '49-2', '51-2', '52-2'}
LETTERS_FROM = {'31-1': (680, 9999), '33-1': (340, 9999), '37-1': (700, 9999), '43-1': (690, 1000), '49-1': (580, 9999), '52-1': (230, 9999), '21-1': (750, 9999)}
TRIG = {'winter quarters': r'winter[- ]quarters|went into quarters|huts for the winter',
        'hasty retreat/rout': r'threw away|in (?:great |the utmost |much )?(?:confusion|disorder|haste)|precipitate|fled|stampede|routed|abandon(?:ed|ing)|left (?:his|their)|burned (?:his|their)|camp equipage',
        'resupply/depot/trading post': r'(?:commissary|quartermaster|ordnance) (?:stores|depot)|depot|drew (?:rations|supplies|forage)|forage',
        'camp': r'(?:en)?camp(?:ed|ing)?\b|bivouack?(?:ed|ing)?', 'march halt/route': r'halted|marched|moved'}

# ---------- text ----------
WORD, SPLIT = {}, {}
for r in csv.DictReader(open(WORDS)): (WORD if r['kind'] == 'word' else SPLIT)[r['scanned']] = r['corrected']
WORD_RE = re.compile(r"(?<![A-Za-z'’])(" + '|'.join(sorted(map(re.escape, WORD), key=len, reverse=True)) + r")(?![A-Za-z]|['’](?!s\b))")
SPLIT_RE = re.compile(r"(?<![A-Za-z'’-])(" + '|'.join(re.escape(k).replace(r'\ ', r'(?:- ?| )') for k in sorted(SPLIT, key=len, reverse=True)) + r")(?![A-Za-z])")
def _split(m): return SPLIT[re.sub(r'- ?| ', ' ', m.group(1), count=1)]
def repair(t):
    a = _repair(t); b = _repair(a)
    return b if b == a else _repair(b)
def _repair(t):
    o = t
    t = re.sub(r'\\v(?=[a-z.,;: ])', 'w', t); t = re.sub(r'(?<=[a-z])\]\)', 'p', t)                                             # cam]) -> camp
    t = re.sub(r"(?<=[\w)!.?]) ([ap])[.,]? ?'?(?:m|in|ni|rn|iu|ui|nl|111)\b\.?(?=[\s,;:.)]|$)", lambda m: f' {m[1]}. m.' if re.search(r"(?:\d|[GSO!)?]|clock|\bone|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|noon)$", m.string[:m.start()].rstrip(' .')) and re.match(r" [ap][.,]", m[0]) else m[0], t)
    t = re.sub(r'\bG(?= [ap]\. m\.| miles\b)', '6', t)                                # the scan reads the printed 6 as G ...
    t = re.sub(r'\b(\d)G(?=th\b|\b)', r'\g<1>6', t)
    t = re.sub(r'\b1?[Il]?Gth\b', lambda m: '6th' if m[0] == 'Gth' else '16th', t)
    t = re.sub(r'(?<![\w!])!\)(?=th\b| [ap]\. m\.)', '9', t)                           # ... and the printed 9 as !)
    t = re.sub(r'(?<!\w)[Il1]!\)th\b', '19th', t)
    t = re.sub(r'(?<=\b[12])!\)', '9', t); t = re.sub(r'\bllth\b', '11th', t); t = re.sub(r'\b1 st\b', '1st', t); t = re.sub(r'\b(next|same|following) clay\b', r'\1 day', t)
    t = re.sub(r'\bIS(?=th\b)', '18', t); t = re.sub(r'\b[Il](?=\dth\b)', '1', t); t = re.sub(r'(?<=\b\d)[oO](?=th\b|\b(?= miles))', '0', t)
    t = SPLIT_RE.sub(_split, t); t = WORD_RE.sub(lambda m: WORD[m.group(1)], t)
    t = re.sub(r"(?<=[a-z] )1(?= (?:have|was|am|then|moved|marched|sent|had|shall|will|ordered|found|did|directed|at once)\b)", 'I', t)
    t = re.sub(r"(?<=\. )1(?= (?:have|was|am|then|moved|marched|sent|had|shall|will|ordered|found|did|directed)\b)", 'I', t)
    t = re.sub(r'\b((?:opened|under|heavy|artillery|enemy.s|to|flank)) (tire|tiring)\b', lambda m: m[1] + (' fire' if m[2] == 'tire' else ' firing'), t)
    t = re.sub(r'\b(?:oil|011)(?= (?:the|a|our|my|his|their|[A-Z][a-z]))', 'on', t); t = re.sub(r'\bbad(?= been\b)', 'had', t); t = re.sub(r'\bl>(?=[a-z])', 'b', t)
    t = re.sub(r'\b([Tt]he),(?= [a-z])', r'\1', t)
    t = re.sub(r'(?<!\S)[\^•|~_]+(?=\s|$)', '', t)                                     # specks standing alone; "May <>" stays, it hides a number
    t = re.sub(r'\s+([,;:])', r'\1', t); t = re.sub(r'\s+\.(?=\s|$)', '.', t); t = re.sub(r'\s+([,;:.])\s*(?=\1)', '', t)
    t = re.sub(r'\b([ap]\. m\.)\.', r'\1', t)
    return ' '.join(t.split()) if t != o else o
def unsettled(t):
    """Places where the scan's digits or letters still can't be trusted."""
    f = []
    if re.search(r'(?<![\d.])0 [ap]\. m\.', t): f.append('hour scanned as 0')
    if re.search(r"(?<!\w)(?:[A-Za-z?!()<>;]*\d*[A-Za-z?!()<>;]+)th(?=[ ,.;]|$)", ' '.join(w for w in t.split() if re.match(r"^[A-Z?!()<>;ilo\d]{1,3}th\W*$", w) and not re.match(r'^\d+th\W*$', w))) or re.search(r'\bKith\b', t): f.append('day number unreadable')
    return f

ABBR = r"(?:\b(?:[ap]|m|Mr|Mrs|Dr|St|Col|Gen|Capt|Lieut|Maj|Brig|Sergt|No|Nos|Va|Tenn|Ga|Ala|Miss|Ky|Md|Pa|N|S|E|W|C|O|U|inst|ult|vol|p|pp|Co|Ohio|Hon|Rev|Ind|Ill|Mo|Ark|La|Fla|Tex|[A-Z])\.)$"
def ends_whole(t):
    t = t.rstrip(' "\'”’)')
    return bool(re.search(r'[.!?]$', t)) and not (re.search(ABBR, t) and not re.search(r'\b[ap]\. m\.$|\b(?:Va|Tenn|Ga|Ala|Miss|Ky|Md|Pa)\.$', t))
def starts_whole(t): return bool(re.match(r'["\'“(]?[A-Z0-9]', t)) and not re.match(r"(?:[A-Z][a-z]*['’]s|[A-Z][a-z]+ville|\d+ ?(?:miles|[ap]\.))", t) and bool(re.match(r'["\'“(]?(?:The|At|On|We|I|In|It|He|They|This|That|After|My|Our|His|During|From|Here|About|As|When|A|An|To|Left|Marched|Moved|Camped|Encamped|Remained|Broke|Crossed|By|Arrived|Reached|Next|Same|Bivouacked|Resumed|Returned|Started|For|General|Colonel|Major|Captain|Lieutenant|Upon|While|Being|Then|There|One|Two|Three|SIR|' + '|'.join(MONTHS) + r'|(?:Mon|Tues|Wednes|Thurs|Fri|Satur|Sun)day|\d+(?:th|st|d)[.,])\b', t))
def mark_cut(t):
    t = re.sub(r'^… ?| ?…$', '', t)
    if not t: return t
    return ('' if starts_whole(t) else '… ') + t + ('' if ends_whole(t) else ' …')

# ---------- dates ----------
MO = '(' + '|'.join(MONTHS) + ')'
TOKEN = re.compile(rf"\b{MO}\s+(\d{{1,2}})(?:th|st|nd|rd|d)?\b(?!\.\d)(?:[,.]?\s+(186[0-5]))?|\b(\d{{1,2}})(?:th|st|nd|rd|d)?\s+(?:day\s+)?(?:of\s+)?{MO}\b|\b(\d{{1,2}})(?:st|d|nd|rd|th)\b(?:\s*\[?(ultimo|ult\.|instant|inst\.))?|\b(next|following|succeeding|ensuing) (day|morning|evening|night)|\bnight following\b")
UNIT = re.compile(r"^\W{0,2}\s*(?:[A-Z][a-z]|U\. S|regiment|corps|division|brigade|army|and \d+\w* [A-Z])")
SKIP = re.compile(r"(?:dispatch|letter|orders?|note|telegram|communication|instructions|report|circular|dated|date|until|till)\s+(?:of |on |to |the |about |last |yesterday,? |evening |dated )*$", re.I)
WD = {d: i for i, d in enumerate('monday tuesday wednesday thursday friday saturday sunday'.split())}
def in_span(d, vol, slack=0): return SPAN[vol][0] - dt.timedelta(slack) <= d <= SPAN[vol][1]
def mk(y, m, d):
    try: return D(y, m, d)
    except ValueError: return None
def parse(s):
    m = re.match(r'(\d{4})-(\d\d)-(\d\d)$', s or ''); return mk(*map(int, m.groups())) if m else None
def place_year(m, d, y, vol, above):
    if y: x = mk(y, m, d); return x if x and in_span(x, vol) else None
    c = [x for x in (mk(yy, m, d) for yy in range(1861, 1866)) if x and in_span(x, vol)]
    if not c: c = [x for x in (mk(yy, m, d) for yy in range(1861, 1866)) if x and in_span(x, vol, 75) and (not above or x <= above)]   # reports often start before the volume does
    if len(c) > 1: c = [x for x in c if above and dt.timedelta(-5) <= above - x <= dt.timedelta(120)]   # vols. 51-52 cover the whole war
    return c[0] if len(c) == 1 else None
def noisy(q, e): return bool(re.match(r"[^\s,.;:\-—)\]]|-\d(?!\d)[.,]", q[e:e + 4]))
def anchor(q, place, lead_type):
    """Where in the passage the camp or halt is: the place name, else the camp or march word."""
    for p in (place, ' '.join(place.split()[-2:])):
        i = q.find(p) if len(p) > 3 else -1
        if i >= 0: return i + len(p)
    m = re.search(TRIG.get(lead_type, 'camp'), q, re.I)
    return m.end() if m else len(q)
def passage_date(q, a, vol, above, month_from=None):
    """(date string, how) for the event at position a of passage q. month_from(day) supplies a month for a bare '17th'."""
    cur, how, why, rough, last, back = None, '', '', None, -1, False
    def take(m):
        nonlocal why
        if m[1]:
            x = place_year(MON[m[1].lower()], int(m[2]), int(m[3] or 0), vol, above)
            if not 1 <= int(m[2]) <= 31:
                x = place_year(MON[m[1].lower()], 15, 0, vol, above) or place_year(MON[m[1].lower()], 28, 0, vol, above)
                return x and ('month', x), 'the day number is unreadable, so only the month is kept'
            return (x, 'the passage gives the date') if not noisy(q, m.end(2)) else (x and ('month', x), 'the day number is unreadable, so only the month is kept')
        if m[4]: x = place_year(MON[m[5].lower()], int(m[4]), 0, vol, above); return x, 'the passage gives the date'
        if m[6]:
            day, rel = int(m[6]), (m[7] or '')[:3]
            if rel and above:
                y, mo = above.year, above.month
                if rel == 'ult': y, mo = (y, mo - 1) if mo > 1 else (y - 1, 12)
                x = mk(y, mo, day)                            # the date above is the report's own only if it can follow the event
                if x and in_span(x, vol) and (x <= above if rel == 'ins' else above.day <= 22): return x, f"day from the passage, month from '{m[7]}' and the date above"
                why = f"the passage says only 'the {m[0].strip()}' and the date above does not settle the month"; return None, ''
            if month_from:
                x, w = month_from(day)
                if x: return x, w
            why = f'the passage says only "the {m[0].strip()}"'
        return None, ''
    toks = [m for m in TOKEN.finditer(q) if not (m[6] and UNIT.match(q[m.end():]))]
    for m in [t for t in toks if t.start() < a]:
        if m[8] or m[0] == 'night following':
            if cur and not re.search(r'\d (?:days|weeks)', q[:m.start()]):
                if m[9] in ('day', 'morning') or cur and m[9] and m[8] != 'following': cur, how = cur + dt.timedelta(1), 'day after a date in the passage'
            continue
        if SKIP.search(q[max(0, m.start() - 40):m.start()]) and not re.search(r'(?:until|till) (?:the )?$', q[:m.start()]): continue
        if (m[1] or m[4]) and cur and re.search(r'\bto (?:the )?$', q[:m.start()]) and re.match(r',?\s*(?:186\d)?,?\s*(?:inclusive|both)', q[m.end():]): continue   # "from the 16th to the 31st of December, inclusive"
        if m[6] and cur:                                      # "May 17, ... On the 18th": keep the month, or roll into the next one
            d = int(m[6]); x = mk(cur.year, cur.month, d)
            if cur.day - d > 14: x = mk(cur.year + (cur.month == 12), cur.month % 12 + 1, d)
            if x and in_span(x, vol) and not (above and in_span(above, vol) and cur <= above < x): back = x < cur; cur, how, last = x, 'the passage gives the date', m.start()
            continue
        x, h = take(m)
        if isinstance(x, tuple): rough, cur = (x[1], h), None; continue
        if x: back = bool(cur and dt.timedelta(0) < cur - x < dt.timedelta(20)); cur, how, rough, last = x, h, None, m.start()
        elif m[1] or m[4]: cur = None; why = 'the date in the passage falls outside the volume'
    m = re.match(r'[^.;]{0,30}\bon the (?:night|evening|morning|afternoon) of (?:the )?(\d{1,2})(?:th|st|nd|rd|d)\b', q[a:])
    if m and cur and cur.day < int(m[1]) <= cur.day + 10 and mk(cur.year, cur.month, int(m[1])): cur = mk(cur.year, cur.month, int(m[1]))   # "March 25 ... on D'Olive's Creek on the evening of the 27th"
    # "May 5, ... May (>. moved to": a later date whose day can't be read governs the place, so keep only the month
    g = [m for m in re.finditer(MO + r"[,.]?\s?(?=[^\w\s,.;:—]|[A-Za-z][.,] |\d[^\w\s,.;:—\-)\]])", q[:a]) if not cur or m.start() > last]
    if g and cur:
        x = place_year(MON[g[-1][1].lower()], 15, 0, vol, above) or place_year(MON[g[-1][1].lower()], 28, 0, vol, above)
        if x: rough, cur = (x, 'the day number is unreadable, so only the month is kept'), None
    if rough: return rough[0].strftime('%Y-%m'), rough[1]
    if cur is None:                                           # no date before it: one later in the same sentence will do
        for m in [t for t in toks if t.start() >= a and not t[8]][:1]:
            gap = q[a:m.start() + 1]
            if re.search(r'[.;:—]\s*$', q[:m.start()]) or re.search(r'(?<!\b[ap])(?<!\bm)[.;] [A-Z]', gap) or SKIP.search(gap) or re.search(r'\b(?:to|till|until|by|and|where|when|arriv\w*|march\w*|mov\w*|left|cross\w*)\b', gap): continue
            x, h = take(m)
            if isinstance(x, tuple): return x[1].strftime('%Y-%m'), h
            if x: cur, how = x, h
    if cur and back: return cur.strftime('%Y-%m'), 'the day is earlier than the one before it in the passage, so it may be misread and only the month is kept'
    if cur:
        w = re.findall(r'\b((?:Mon|Tues|Wednes|Thurs|Fri|Satur|Sun)day),?\s*(?:the\s+)?(?:' + MO + r'\s+)?(\d{1,2})\b', q)
        for wd, _, d in w:
            if int(d) == cur.day and WD[wd.lower()] != cur.weekday(): return cur.strftime('%Y-%m'), f'the passage says {wd} the {d}, which does not match, so only the month is kept'
        return cur.isoformat(), how
    m = re.search(rf"\b{MO}[,.]?\s?['<>!(|\]*-]", q[:a])
    if m:
        x = place_year(MON[m[1].lower()], 15, 0, vol, above) or place_year(MON[m[1].lower()], 28, 0, vol, above)
        if x: return x.strftime('%Y-%m'), 'the day number is unreadable, so only the month is kept'
    m = re.search(rf'\b(?:in|during|of|early in|late in) (?:the month of )?{MO}\b(?! \d)', q)
    if m and vol in SPAN:
        x = place_year(MON[m[1].lower()], 15, 0, vol, above) or place_year(MON[m[1].lower()], 28, 0, vol, above)
        if x: return x.strftime('%Y-%m'), 'the passage gives only the month'
    return '', why

# ---------- the volumes, when they are at hand ----------
_vol = {}
HEAD = re.compile(r'CHAP\.|\bCORRESPONDENCE, ETC|^\s*\d{1,4}\s+[A-Z][A-Z .,&\'-]{8,}|^\s*\d+\s*$|^\s*\*')
def volume(text_dir, vol, part):
    for name in (f'01{vol:02d}{part:02d}', f'01{vol:02d}'):
        p = os.path.join(text_dir, f's1_{name}.txt')
        if p not in _vol: _vol[p] = open(p, errors='replace').read().split('\n') if os.path.exists(p) else None
        if _vol[p]: return _vol[p]
def joined(lines): return re.sub(r'(?<=[a-z])\u00ad? ?-\s+(?=[a-z])', '', ' '.join(' '.join(l.replace('\u00ad', '-') for l in lines if l.strip() and not HEAD.search(l)).split()))
def squash(t): return re.sub(r'[^a-z0-9]', '', t.lower())
def from_volume(lines, i, quote):
    """(whole-sentence quote, text of the report before it) or None if the stored quote isn't at that line."""
    before, after = joined(lines[max(0, i - 40):i - 4]), joined(lines[max(0, i - 4):i + 30])
    text = repair(before + ' ' + after); core = re.sub(r'^… ?| ?…$', '', quote).split()
    def find(ws):
        m = re.search(r'\W+'.join(re.escape(w.strip('.,;:')) for w in ws if w.strip('.,;:')), text); return m
    s, e = find(core[1:6]), find(core[-6:-1])
    if not s or not e or e.end() < s.start(): return None
    cuts = [0] + [m.end() for m in re.finditer(r'[.!?]["\'”’)]* (?=["\'“(]?[A-Z0-9])', text) if ends_whole(text[:m.end()])]
    a = max(c for c in cuts if c <= s.start()); b = min([c for c in cuts if c >= e.end()] or [len(text)])
    if s.start() - a > 400: a = s.start()
    if b - e.end() > 400: b = e.end()
    top = max([j for j in range(max(0, i - 250), i) if re.search(r'\bSIR\s*:|have the honor to|Reports? of ', lines[j])] or [max(0, i - 60)])
    return mark_cut(text[a:b].strip()), repair(joined(lines[top:max(top, i - 40)])) + ' ' + text[:a]

# ---------- main ----------
def line_of(r): m = re.search(r'OCR line (\d+)', r['source_volume_page']); return int(m[1]) if m else 0
def page_of(r): m = re.search(r'p\. (\d+)', r['source_volume_page']); return int(m[1]) if m else 0
STD = re.compile(r"auto-extracted from OCR;.*?verify on page(?:; dated line above: \S*; date: [^|]*?(?= \||$))?")
def main():
    dry, tdir = '--dry-run' in sys.argv, sys.argv[sys.argv.index('--text-dir') + 1] if '--text-dir' in sys.argv else None
    with open(DATA, newline='') as fh: rd = csv.DictReader(fh); hdr = list(rd.fieldnames); rows = list(rd)
    ors = [r for r in rows if r['id'].startswith('OR-')]
    checked = {r['id']: r for r in csv.DictReader(open(CHECKED))} if os.path.exists(CHECKED) else {}
    states = {r['id']: r for r in csv.DictReader(open(STATES))}
    n = Counter(); info = {}
    for r in ors:
        vol, part = map(int, r['id'].split('-')[1:3]); m = re.search(r'dated line above: (\S*?);', r['notes'])
        info[r['id']] = dict(vol=vol, key=f'{vol}-{part}', part=part, line=line_of(r), page=page_of(r), above=m[1] if m else r['date_start'], old=dict(r), left='')
    for r in ors:
        x = info[r['id']]; q = repair(r['quote']); r['place_clue'] = repair(r['place_clue'])
        x['text_fixed'] = re.sub(r'^… | …$', '', q) != re.sub(r'^… | …$', '', r['quote'])
        lines = volume(tdir, x['vol'], x['part']) if tdir else None
        got = from_volume(lines, x['line'] - 1, q) if lines else None
        if tdir and not got: n['not found in the volume text'] += 1
        if got: r['quote'], x['left'] = got; n['quotes extended from the volume'] += r['quote'] != x['old']['quote']
        else: r['quote'] = mark_cut(q)
    # first pass: passages that carry their own month and day; second pass: bare "the 17th", month from the nearest such passages
    def solve(r, month_from=None):
        x = info[r['id']]; q = x['left'] + ' ' + r['quote'] if x['left'] else r['quote']; off = len(q) - len(r['quote'])
        return passage_date(q, off + anchor(r['quote'], r['place_clue'], r['lead_type']), x['vol'], parse(x['above']), month_from)
    solid = {}
    for r in ors:
        s, h = solve(r)
        if len(s) == 10 and h == 'the passage gives the date': solid[r['id']] = parse(s)
    prev = None                                               # "19" often scans as "10" and "29" as "20": distrust a 10, 20 or 30 that runs backward
    for r in ors:
        x = info[r['id']]
        if r['id'] in solid:
            if prev and prev[0] == (x['key'], x['above']) and 0 < x['line'] - prev[1] <= 60 and solid[r['id']].day in (10, 20, 30) and dt.timedelta(0) < prev[2] - solid[r['id']] < dt.timedelta(20): x['backward'] = True; del solid[r['id']]
            else: prev = ((x['key'], x['above']), x['line'], solid[r['id']])
    groups = {}
    for r in ors: groups.setdefault(info[r['id']]['key'], []).append(r)
    def month_fn(r):
        x = info[r['id']]; g = groups[x['key']]; k = g.index(r); above = parse(x['above'])
        def near(rs):
            for o in rs:
                y = info[o['id']]
                if y['above'] != x['above'] or abs(y['line'] - x['line']) > 90: return None
                if o['id'] in solid: return solid[o['id']]
        up, dn = near(reversed(g[:k])), near(g[k + 1:])
        def f(day):
            c = [d for d in (mk(yy, mm, day) for yy in range(1861, 1866) for mm in range(1, 13)) if d and in_span(d, x['vol'])]
            a = [d for d in c if up and dt.timedelta(0) <= d - up <= dt.timedelta(20)]; b = [d for d in c if dn and dt.timedelta(0) <= dn - d <= dt.timedelta(20)]
            pick = set(a) & set(b) if up and dn else set(a or b)
            return (pick.pop(), 'day from the passage, month from a passage close by in the same report') if len(pick) == 1 else (None, '')
        def month():
            lo = max([d for d in (up, SPAN[x['vol']][0]) if d]); hi = min([d for d in (dn, above, SPAN[x['vol']][1]) if d])
            return lo.strftime('%Y-%m') if up and dn and x['vol'] < 51 and lo <= hi and (lo.year, lo.month) == (hi.year, hi.month) else ''
        f.month = month
        return f
    if '--check-months' in sys.argv:                          # how often the month rules agree with passages that print their own month
        res = Counter()
        for r in ors:
            if r['id'] in solid:
                d = solid[r['id']]; got, w = month_fn(r)(d.day)
                if got: res[(w, 'right' if got == d else 'wrong')] += 1
                m = month_fn(r).month()
                if m: res[('month from the passages before and after', 'right' if m == d.strftime('%Y-%m') else 'wrong')] += 1
        for k, v in sorted(res.items()): print(v, *k)
        return rows, info
    def in_order(r):
        """Dispatches are printed in date order, so one far from its neighbours has a misread or borrowed date."""
        g = [o for o in groups[info[r['id']]['key']] if parse(info[o['id']]['above'])]; k = g.index(r)
        d = sorted(parse(info[o['id']]['above']) for o in g[max(0, k - 2):k + 3])
        return len(d) < 3 or abs((d[len(d) // 2] - parse(info[r['id']]['above'])).days) <= 12
    for r in ors:
        x = info[r['id']]; above = parse(x['above']); s, how = solve(r, month_fn(r))
        lo, hi = LETTERS_FROM.get(x['key'], (10 ** 6, 0)); letter = x['key'] in LETTERS or lo <= x['page'] <= hi
        if x.get('backward'): s, how = s[:7], 'the day runs backward from the passage before it, so it may be misread and only the month is kept'
        if not s:
            if letter and above and in_span(above, x['vol']) and in_order(r): s, how = above.isoformat(), 'date of the dispatch, not checked against the event' + (f' ({how})' if how else '')
            else:
                s = month_fn(r).month(); how = how or 'the passage gives no date'
                how += ', month from the passages before and after it in the same report' if s else ', so left blank'
        r['date_start'] = s
        flags = unsettled(r['quote']); fix = states.get(r['id'])
        if fix: r['state'] = fix['state']; n['state set from the place named'] += 1
        st = f"state from the place named ({fix['place']})" if fix else 'state from nearby text'
        std = f"auto-extracted from OCR; {st}; verify on page; dated line above: {x['above'] or 'none'}; date: {how}" + (f"; not settled: {', '.join(flags)}" if flags else '')
        r['notes'] = STD.sub(lambda m: std, r['notes'], count=1) if STD.search(r['notes']) else r['notes']
        if not tdir and 'dated line above:' in x['old']['notes']:   # cleaned before, maybe from the volumes: only the reviewed lists apply
            r['quote'], r['date_start'], how = x['old']['quote'], x['old']['date_start'], 'kept from an earlier run'
            r['notes'] = re.sub(r'state from (?:nearby text|the place named \([^;]*\))(?=;)', lambda m: st, x['old']['notes'], count=1)
        n['date: ' + re.sub(r'"the .*?"', '"the Nth"', re.sub(r"'the .*?'", "'the Nth'", re.sub(r'\(.*?\)', '', re.sub(r'from .(?:ult|inst)\S+', 'from ultimo or instant', re.sub(r'says \w+day the \d+', 'names a weekday', how)))))] += 1; n['flagged'] += bool(flags)
        c = checked.get(r['id'])
        if c:
            for k, v in c.items():
                if k in hdr and k not in ('id', 'notes') and v: r[k] = '' if v == '-' else v
            rest = re.search(r' \| also .*', r['notes'])
            r['notes'] = c['notes'] + f"; dated line above: {x['above'] or 'none'}; date: read on the page" + (rest[0] if rest else ''); n['read on the page'] += 1
    for r in ors:
        x = info[r['id']]; o = x['old']
        n['rows with text fixed'] += x['text_fixed']; n['rows still cut at an end'] += '…' in (r['quote'][:1], r['quote'][-1:])
        n['stored date replaced'] += bool(r['date_start']) and r['date_start'] != x['above']; n['stored date blanked'] += not r['date_start'] and bool(x['above'])
        n['stored date kept'] += r['date_start'] == x['above']; n['rows changed in this run'] += any(r[k] != o[k] for k in hdr)
    print(len(ors), 'OR rows'); [print(f'{v:6d}  {k}') for k, v in sorted(n.items())]
    if not dry:
        with open(DATA, 'w', newline='') as fh: w = csv.DictWriter(fh, fieldnames=hdr); w.writeheader(); w.writerows(rows)
    return rows, info

def selftest():
    t = "At 0 a. in. of the 17th the battery left camp and moved to Harpeth River at Franklin, where, it camped for the night. At 7 a. in. of the 18th the battery left cam]), moved out on the Columbia pike, and camped about four miles south of"
    q = repair(t); assert 'At 0 a. m. of' in q and 'left camp, moved' in q, q
    assert unsettled(q) == ['hour scanned as 0']
    left = 'SIR: I have the honor to submit the following report of the operations of my battery from the 16th day of December, 1864, to the 31st day of December, 1864, inclusive: The battery left its position about 8.30 a. m. of the 16th ultimo. '
    assert passage_date(left + q, len(left) + anchor(q, 'Harpeth River', 'camp'), 45, D(1865, 1, 16))[0] == '1864-12-17'
    f = lambda q, p, v, a, ty='camp': passage_date(q, anchor(q, p, ty), v, a)[0]
    assert f('Moved to Dalton. May 10, marched to Snake Creek Gap and camped. 12th, moved to Resaca.', 'Snake Creek', 38, None) == '1864-05-10'
    assert f('June 28, camped at Frederick. On the 2d marched to Emmitsburg.', 'Emmitsburg', 27, None) == '1863-07-02'
    assert f('Encamped near the Thirteenth and 20th Army Corps at Dallas.', 'Dallas', 38, None) == ''
    assert f('… marched at 4 p. m.; camped near Burnt Hickory at 11 p. m. June 7, marched about twelve miles.', 'Burnt Hickory', 38, None) == ''
    assert f('May 5, bivouacked at midnight. May (>. moved at 5 a. m. and bivouacked near Pea Vine Church. May 7. moved', 'Pea Vine Church', 38, None) == '1864-05'
    assert f('On the 18th of May halted at Adairsville. On the 10th camped at Cassville.', 'Cassville', 38, None) == '1864-05'
    assert mark_cut('moved to Resaca and camped near the').startswith('…')
    # extending from a volume, with the sentence running over a page head
    v = ['']*50 + ['SIR: I have the honor to submit the report of my battery from the 16th of December, 1864.', 'At 9 a. m. of the 17th the battery left camp and moved to Harpeth', 'River at Franklin, where it camped for the night. At 7 a. m. of the', '18th the battery left cam]), moved out on the Columbia pike, and camped', '328 KY., SW. VA., TENN., MISS., ALA., AND N. GA.', 'about four miles south of Spring Hill on the left of the pike. On the 19th', 'it moved to Rutherford\'s Creek.'] + ['']*40
    got = from_volume(v, 53, mark_cut('Harpeth River at Franklin, where it camped for the night. At 7 a. m. of the 18th the battery left camp, moved out on the Columbia pike, and camped about four miles south of'))
    assert got and got[0].startswith('At 9 a. m. of the 17th') and got[0].endswith('left of the pike.'), got
    print('selftest passed')
if __name__ == '__main__': selftest() if '--selftest' in sys.argv else main()
