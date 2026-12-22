import csv, json, os, sys
base = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
out = []
geo = {}
gp = os.path.join(base, 'geo', 'lead_places.csv')
if os.path.exists(gp):
    geo = {r['id']: r for r in csv.DictReader(open(gp))}
for r in csv.DictReader(open(os.path.join(base, 'camp_mentions.csv'))):
    def f(k): return (r.get(k) or '').strip()
    lat, lon = f('lat'), f('lon')
    out.append({'id': f('id'), 'state': f('state'), 'county': f('county'), 'type': f('lead_type'), 'place': f('place_clue'),
                'date': f('date_start'), 'stars': int(f('stars') or 2), 'hurried': f('hurried_exit'), 'quote': f('quote')[:400],
                'title': f('source_title'), 'page': f('source_volume_page'), 'url': f('source_url'),
                'notes': f('notes')[:300] if f('source_type') != 'official_records' else '',
                'lat': float(lat) if lat else None, 'lon': float(lon) if lon else None})
    g = geo.get(f('id'))
    if out[-1]['lat'] is None and g:
        out[-1].update({'lat': float(g['lat']), 'lon': float(g['lon']), 'geo': g['how'], 'geoAt': g['matched'], 'geoNote': g['note']})
    elif out[-1]['lat'] is not None:
        out[-1]['geo'] = 'checked'
import glob
fits = {}
for fn in sorted(glob.glob(os.path.join(base, 'fieldfit', 'out_*.csv'))):
    for r in csv.DictReader(open(fn)):
        fits[r['id']] = r
for o in out:
    r = fits.get(o['id'])
    if not r: continue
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
json.dump(out, open(os.path.join(base, 'app', 'site', 'leads.json'), 'w'), separators=(',', ':'))
print(len(out), 'leads')
