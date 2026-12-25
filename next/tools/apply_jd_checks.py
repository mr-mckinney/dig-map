# Apply the re-reading pass on the JD- leads (Dec 22, 2026) to data/camp_mentions.csv.
#
# data/jd_checked.csv holds one row for each JD- lead whose source was read again. A blank cell means the
# lead's own value stands; "(blank)" clears it, because the source doesn't give it. Columns after the
# lead's own: note (goes to the front of notes, where the app shows it), drop (old notes text that the
# source doesn't bear out), set_stars (a rating set by hand; blank leaves it to tools/merge.py) and checked.
# Each lead then gets "checked: <agent> <date>" in notes, which lifts the 3-star hold in tools/merge.py.
# Running it twice changes nothing. Run it before tools/merge.py, which does the stars.
#
# Usage: python3 tools/apply_jd_checks.py
import csv, os
base = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
data_p = os.path.join(base, 'data', 'camp_mentions.csv')
META = ('id', 'note', 'drop', 'set_stars', 'checked')
chk = {r['id']: r for r in csv.DictReader(open(os.path.join(base, 'data', 'jd_checked.csv'), newline=''))}
with open(data_p, newline='') as fh:
    rd = csv.DictReader(fh); hdr = list(rd.fieldnames); rows = list(rd)
changed = 0
for r in rows:
    c = chk.get(r['id'])
    if not c: continue
    was = dict(r)
    for k, v in c.items():
        if k in META or not v: continue
        r[k] = '' if v == '(blank)' else v
    n = r['notes']
    if c['drop'] and c['drop'] in n: n = n.replace(c['drop'], '').replace('  ', ' ').replace(' ; ', '; ').strip(' ;')
    if c['note'] and c['note'] not in n: n = (c['note'] + ' ' + n).strip()
    marks = [f"checked: {c['checked']}"] + ([f"spot-check stars: {c['set_stars']}"] if c['set_stars'] else [])
    for m in marks:
        if m in n: continue
        # keep "| also <id>: ..." (a second source folded in by merge.py) at the end
        head, bar, tail = n.partition(' | also ')
        n = (head.rstrip(' ;') + '; ' if head else '') + m + bar + tail
    r['notes'] = n
    changed += r != was
with open(data_p, 'w', newline='') as fh:
    w = csv.DictWriter(fh, fieldnames=hdr); w.writeheader(); w.writerows(rows)
missing = set(chk) - {r['id'] for r in rows}
print(f'{len(chk)} checked JD- leads, {changed} rows changed' + (f'; not in the data: {sorted(missing)}' if missing else ''))
