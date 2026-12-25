# Build leads.json (repo root, read by app.js) from data/camp_mentions.csv.
#
# Map spots come from, in order: lat/lon in the CSV ('checked'), geo/lead_places.csv from geocode.py,
# narrowed spots in fieldfit/out_*.csv, and nearest addresses in fieldfit/addresses.csv.
# geo/ and fieldfit/ are working folders that aren't kept in the repo, so any spot, narrowed fit or
# address that the current leads.json already has is carried forward for that lead id unless a working
# file gives a newer one. That way a rebuild never drops placements made on another computer.
import csv, glob, json, os, re
base = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
out_p = os.path.join(base, 'leads.json')
GEO_KEYS = ('lat', 'lon', 'geo', 'geoAt', 'geoNote')
FIT_KEYS = ('lat', 'lon', 'geo', 'prec', 'radius', 'saidLat', 'saidLon', 'saidDesc', 'fitWhy', 'fitMap', 'fitUrls', 'underwater', 'protected')
ADDR_KEYS = ('addr', 'addrM')
prev = {}
if os.path.exists(out_p):
    try: prev = {o['id']: o for o in json.load(open(out_p))}
    except (ValueError, KeyError): prev = {}
out = []
geo = {}
gp = os.path.join(base, 'geo', 'lead_places.csv')
if os.path.exists(gp):
    geo = {r['id']: r for r in csv.DictReader(open(gp))}
def or_note(n):
    """Official Records rows: a short line for the app on where the date comes from (written by clean_or.py)."""
    m = re.search(r'dated line above: (\S*); date: ([^|;]*)', n)
    if not m: return ''
    if 'read on the page' in m[2]:
        t = n.split('; ', 2)[2].split('; dated line above')[0].rstrip('.')
        return t[:1].upper() + t[1:] + '.'
    if 'left blank' in m[2]: return f'Date unknown: the passage gives no full date. The last date printed above it is {m[1]}, usually when the report was written.'
    if m[2].startswith('date of the dispatch'): return 'The date is when the dispatch was written.'
    if m[2].startswith('the passage gives the date'): return ''
    return 'About the date: ' + m[2].strip() + '.'
for r in csv.DictReader(open(os.path.join(base, 'data', 'camp_mentions.csv'))):
    def f(k): return (r.get(k) or '').strip()
    lat, lon = f('lat'), f('lon')
    out.append({'id': f('id'), 'state': f('state'), 'county': f('county'), 'type': f('lead_type'), 'place': f('place_clue'),
                'date': f('date_start'), 'stars': int(f('stars') or 2), 'hurried': f('hurried_exit'), 'quote': f('quote')[:700],
                'title': f('source_title'), 'page': f('source_volume_page'), 'url': f('source_url'),
                'notes': f('notes')[:300] if f('source_type') != 'official_records' else or_note(f('notes'))[:400],
                'lat': float(lat) if lat else None, 'lon': float(lon) if lon else None,
                'checked': ('checked:' in f('notes').lower()) or (not (f('id').startswith('OR-') or 'auto-extracted' in f('notes').lower()) and 'snippet only' not in f('notes').lower())})
    # who, until when and by which road, for the route guesses (routes.js); left out when blank
    out[-1].update({k: v for k, v in (('unit', f('unit')[:120]), ('end', f('date_end') if f('date_end') != f('date_start') else ''), ('road', f('period_road_or_route')[:120])) if v})
    g = geo.get(f('id')); p = prev.get(f('id'))
    if out[-1]['lat'] is None and g:
        out[-1].update({'lat': float(g['lat']), 'lon': float(g['lon']), 'geo': g['how'], 'geoAt': g['matched'], 'geoNote': g['note']})
    elif out[-1]['lat'] is None and p and p.get('geo') not in (None, 'fit', 'checked') and p.get('lat') is not None:
        out[-1].update({k: p[k] for k in GEO_KEYS if k in p})
    elif out[-1]['lat'] is not None:
        out[-1]['geo'] = 'checked'
fits = {}
for fn in sorted(glob.glob(os.path.join(base, 'fieldfit', 'out_*.csv'))):
    for r in csv.DictReader(open(fn)):
        fits[r['id']] = r
for o in out:
    r = fits.get(o['id'])
    if not r:
        p = prev.get(o['id'])
        if p and p.get('geo') == 'fit':
            # keep the spot the old geocode gave (geoAt etc.) and the narrowed fit on top of it
            o.update({k: p[k] for k in GEO_KEYS + FIT_KEYS if k in p})
        continue
    try: bl, bo = float(r['best_lat']), float(r['best_lon'])
    except ValueError: continue
    try: sl, so = float(r['said_lat']), float(r['said_lon'])
    except ValueError: sl, so = bl, bo
    o.update({'lat': bl, 'lon': bo, 'geo': 'fit', 'prec': r['precision'], 'radius': int(float(r['radius_m'] or 0) or 0),
              'saidLat': sl, 'saidLon': so, 'saidDesc': r['said_desc'][:160], 'fitWhy': r['reasoning'][:900],
              'fitMap': r['map_source'][:200], 'fitUrls': [u for u in r['evidence_urls'].split() if u.startswith('https://')][:6],
              'underwater': r['underwater'][:200], 'protected': r['protected'][:200]})
ap = os.path.join(base, 'fieldfit', 'addresses.csv')
addrs = {r['id']: r for r in csv.DictReader(open(ap))} if os.path.exists(ap) else {}
for o in out:
    a = addrs.get(o['id'])
    if a and o.get('geo') == 'fit' and a['address']:
        o['addr'] = a['address'][:160]
        try: o['addrM'] = int(a['meters_from_spot'])
        except ValueError: pass
    elif not a and o.get('geo') == 'fit' and o['id'] in prev:
        o.update({k: prev[o['id']][k] for k in ADDR_KEYS if k in prev[o['id']]})
json.dump(out, open(out_p, 'w'), separators=(',', ':'))
print(len(out), 'leads,', sum(1 for o in out if o['lat'] is not None), 'with a map spot')
