# Nearest street address (OpenStreetMap Nominatim reverse lookup) for narrowed field/area spots.
# Free service: one request per second, cached in fieldfit/addresses.csv. Address only, no names of people.
import csv, glob, json, os, time, urllib.request, math
base = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
cache_p = os.path.join(base, 'fieldfit', 'addresses.csv')
cache = {r['id']: r for r in csv.DictReader(open(cache_p))} if os.path.exists(cache_p) else {}
rows = []
for fn in sorted(glob.glob(os.path.join(base, 'fieldfit', 'out_*.csv'))): rows += list(csv.DictReader(open(fn)))
def dist(a, b, c, d):
    p = math.pi / 180; x = math.sin((c - a) * p / 2) ** 2 + math.cos(a * p) * math.cos(c * p) * math.sin((d - b) * p / 2) ** 2
    return 2 * 6371000 * math.asin(math.sqrt(x))
for r in rows:
    if r['precision'] not in ('field', 'area') or r['id'] in cache: continue
    lat, lon = float(r['best_lat']), float(r['best_lon'])
    url = f'https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat={lat}&lon={lon}&zoom=18&addressdetails=1'
    req = urllib.request.Request(url, headers={'User-Agent': 'DigMap-family-app/1.0'})
    try: d = json.load(urllib.request.urlopen(req, timeout=30))
    except Exception as e: print('fail', r['id'], e); time.sleep(2); continue
    a = d.get('address', {})
    town = a.get('city') or a.get('town') or a.get('village') or a.get('hamlet') or ''
    street = ' '.join(x for x in [a.get('house_number', ''), a.get('road', '')] if x)
    addr = ', '.join(x for x in [street, town, a.get('county', ''), 'TN' if a.get('state') == 'Tennessee' else a.get('state', ''), a.get('postcode', '')] if x)
    try: m = round(dist(lat, lon, float(d['lat']), float(d['lon'])))
    except Exception: m = ''
    if m != '' and m > 1200: addr = ''  # too far to help: a blank row keeps it off the map card
    cache[r['id']] = {'id': r['id'], 'address': addr, 'has_number': 'yes' if a.get('house_number') else 'no', 'meters_from_spot': m}
    print(r['id'], addr, m)
    time.sleep(1.2)
with open(cache_p, 'w', newline='') as f:
    w = csv.DictWriter(f, fieldnames=['id', 'address', 'has_number', 'meters_from_spot']); w.writeheader(); w.writerows(cache.values())
print(len(cache), 'addresses')
