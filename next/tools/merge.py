# Merge new lead CSVs into data/camp_mentions.csv.
#
# Reads data/camp_mentions.csv (the leads already merged), then every CSV dropped in leads_incoming/
# (top level only; leads_incoming/merged/ holds files that were already merged) and, for older
# layouts, regions/*.csv. Existing rows stay as they are; new rows are added after them.
# A new row is a duplicate when it has the same state, county, first four words of the place and month
# as a row already kept; it is folded into that row as "| also <id>: <source> <url>" in notes, which
# gives the kept row +1 star. A row whose id is already in the data, or already folded in as "also <id>",
# is skipped, so merging the same file twice changes nothing.
#
# Usage: python3 tools/merge.py            merge and report
#        python3 tools/merge.py --dry-run  report only, write nothing
#        python3 tools/merge.py --archive  merge, add each file's <PREFIX>_sources_<date>.md to data/sources_covered.md,
#                                          then move the merged files to leads_incoming/merged/
import csv, glob, os, re, shutil, sys
base = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
data_p = os.path.join(base, 'data', 'camp_mentions.csv')
dry, archive = '--dry-run' in sys.argv, '--archive' in sys.argv

with open(data_p, newline='') as fh:
    rd = csv.DictReader(fh)
    hdr = list(rd.fieldnames)
    existing = [dict(r) for r in rd]
cols = [h for h in hdr if h != 'stars']   # the columns an incoming file must have

def key(r):
    p = re.sub(r'[^a-z0-9 ]', '', r['place_clue'].lower())
    return (r['state'].lower(), r['county'].lower(), ' '.join(p.split()[:4]), r['date_start'][:7])
# "Spring Hill" and "Spring Place" are towns, not springs.
SPECIFIC = re.compile(r"(?:'s|’s)\s+(?:farm|house|mill|mills|place|plantation|ford|ferry|spring|springs|cross|tavern|church|store|bridge|landing|shop|gap)|\b(?:Mr|Mrs|Dr|Widow|Squire)\.?\s+[A-Z]|\b(?:farm|mill|mills|ford|ferry|spring(?! Hill\b| Place\b)|springs|church|cross[- ]?roads|crossroads|tavern|plantation|landing|bridge|gap|cave|furnace|blockhouse|depot|station|shoals)\b", re.I)
def is_auto(r): return r['id'].startswith('OR-') or 'auto-extracted' in r['notes'].lower()
def is_checked(r):
    # checked = a Claude agent read the source and tied it to a place. Auto-extracted rows need an explicit 'checked:' note.
    nl = r['notes'].lower()
    if 'checked:' in nl: return True
    return not is_auto(r) and 'snippet only' not in nl
def stars(r):
    sc = {'high': 4, 'medium': 3, 'low': 2}.get(r['confidence'].lower(), 2)
    pc = r['place_clue']; q = r['quote']
    if re.search(r"(?:'s|’s)\s+(?:farm|house|mill|place|plantation|ford|ferry|spring|cross|tavern|church|store|bridge|landing)|\b(?:Mr|Mrs|Dr)\.", pc, re.I): sc += 1
    if re.search(r"\b(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten|half)[- ](?:and a half )?miles?\b", pc + ' ' + q, re.I): sc += 0.5
    if r['source_type'] in ('marker', 'county_history', 'modern_article', 'other'): sc -= 0.5
    if 'snippet only' in r['notes'].lower(): sc -= 1
    if 'auto-extracted' in r['notes'].lower(): sc -= 0.5
    if ' | also ' in r['notes'] or r['notes'].startswith('also '): sc += 1
    n = int(max(1, min(5, int(sc + 0.5))))
    # Quality rule (README): unchecked leads are capped at 2 stars; 4-5 stars needs a specific named place.
    if not is_checked(r): n = min(n, 2)
    # Spot-check (Dec 22): a Claude re-read the source and set stars by hand.
    m = re.search(r'spot-check stars: (\d)', r['notes'])
    if m: n = int(m.group(1))
    # Julie's Duet leads not yet re-read: the 30-lead spot check found half had a date, unit or place more exact
    # than the source, so they stay at 3 stars ("verify this one yourself") until a checking pass reads them.
    elif r['id'].startswith('JD-') and 'checked:' not in r['notes'].lower(): n = min(n, 3)
    if n >= 4 and not SPECIFIC.search(pc): n = 3
    return str(n)

out = existing
before = len(existing)
ids = {r['id'] for r in out}
also = set(re.findall(r'(?:^|\| )also ([A-Za-z]+-[\w-]+):', ' '.join(r['notes'] for r in out)))
seen = {}
for r in out:
    k = key(r)
    if k[2] and k not in seen: seen[k] = r

files = sorted(glob.glob(os.path.join(base, 'leads_incoming', '*.csv'))) + sorted(glob.glob(os.path.join(base, 'regions', '*.csv')))
merged_files = []
tot = {'read': 0, 'added': 0, 'folded': 0, 'already': 0}
for f in files:
    with open(f, newline='', encoding='utf-8-sig') as fh:
        rd = csv.DictReader(fh)
        missing = [c for c in cols if c not in (rd.fieldnames or [])]
        if missing:
            print(f'SKIPPED {os.path.relpath(f, base)}: missing columns {missing}'); continue
        n = {'read': 0, 'added': 0, 'folded': 0, 'already': 0}
        for raw in rd:
            r = {k: (raw.get(k) or '').strip() for k in cols}
            if not r['id']: continue
            n['read'] += 1
            if r['id'] in ids or r['id'] in also: n['already'] += 1; continue
            k = key(r)
            if k[2] and k in seen:
                o = seen[k]
                o['notes'] = (o['notes'] + f" | also {r['id']}: {r['source_title']} {r['source_url']}").strip(' |')
                also.add(r['id']); n['folded'] += 1; continue
            if k[2]: seen[k] = r
            ids.add(r['id']); out.append(r); n['added'] += 1
    print(f"{os.path.relpath(f, base)}: {n['read']} rows, {n['added']} new, {n['folded']} duplicates folded in, {n['already']} already merged")
    for x in n: tot[x] += n[x]
    merged_files.append(f)

if 'stars' not in hdr: hdr.insert(hdr.index('confidence') + 1, 'stars')
for r in out: r['stars'] = stars(r)
print(f"{before} rows before, {len(out)} after: {tot['added']} new, {tot['folded']} duplicates folded in, {tot['already']} already merged")
if dry: print('dry run: nothing written'); sys.exit()
with open(data_p, 'w', newline='') as fh:
    w = csv.DictWriter(fh, fieldnames=hdr, extrasaction='ignore'); w.writeheader(); w.writerows(out)
if archive:
    dest = os.path.join(base, 'leads_incoming', 'merged'); os.makedirs(dest, exist_ok=True)
    for f in merged_files:
        if os.path.dirname(f) != os.path.join(base, 'leads_incoming'): continue
        name = os.path.basename(f)[:-4]; stem, date = name.split('_')[0], name.split('_')[-1]
        src = os.path.join(base, 'leads_incoming', f'{stem}_sources_{date}.md')
        if os.path.exists(src):
            with open(os.path.join(base, 'data', 'sources_covered.md'), 'a') as fh:
                fh.write(f'\n\n<!-- merged from leads_incoming/{os.path.basename(src)} -->\n' + open(src).read().strip() + '\n')
        for g in [f, src]:
            if os.path.exists(g): shutil.move(g, os.path.join(dest, os.path.basename(g)))
    print('moved merged files to leads_incoming/merged/ and added their sources lists to data/sources_covered.md')
