import csv, glob, os, re, sys
base = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
hdr = [h for h in open(os.path.join(base,'camp_mentions.csv')).readline().strip().split(',') if h != 'stars']
rows = []
for f in sorted(glob.glob(os.path.join(base,'regions','*.csv'))):
    with open(f, newline='') as fh:
        for r in csv.DictReader(fh):
            rows.append({k:(r.get(k) or '').strip() for k in hdr})
def key(r):
    p = re.sub(r'[^a-z0-9 ]','',r['place_clue'].lower())
    return (r['state'].lower(), r['county'].lower(), ' '.join(p.split()[:4]), r['date_start'][:7])
seen = {}
out = []
for r in rows:
    k = key(r)
    if k in seen and k[2]:
        o = seen[k]
        o['notes'] = (o['notes'] + f" | also {r['id']}: {r['source_title']} {r['source_url']}").strip(' |')
        continue
    seen[k] = r; out.append(r)
def stars(r):
    sc = {'high':4,'medium':3,'low':2}.get(r['confidence'].lower(),2)
    pc = r['place_clue']; q = r['quote']
    if re.search(r"(?:'s|’s)\s+(?:farm|house|mill|place|plantation|ford|ferry|spring|cross|tavern|church|store|bridge|landing)|\b(?:Mr|Mrs|Dr)\.", pc, re.I): sc += 1
    if re.search(r"\b(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten|half)[- ](?:and a half )?miles?\b", pc + ' ' + q, re.I): sc += 0.5
    if r['source_type'] in ('marker','county_history','modern_article','other'): sc -= 0.5
    if 'snippet only' in r['notes'].lower(): sc -= 1
    if 'auto-extracted' in r['notes'].lower(): sc -= 0.5
    if ' | also ' in r['notes'] or r['notes'].startswith('also '): sc += 1
    return str(max(1, min(5, int(sc + 0.5))))
if 'stars' not in hdr: hdr.insert(hdr.index('confidence')+1, 'stars')
for r in out: r['stars'] = stars(r)
with open(os.path.join(base,'camp_mentions.csv'),'w',newline='') as fh:
    w = csv.DictWriter(fh, fieldnames=hdr); w.writeheader(); w.writerows(out)
print(len(rows), 'rows in,', len(out), 'after dedupe')
