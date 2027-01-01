# crop_payload.py in.json out.json x y radius: the town within `radius` metres of a spot, all else left out (the land stays whole)
import json, sys, math
src, out, cx, cy, R = sys.argv[1], sys.argv[2], *map(float, sys.argv[3:6])
p = json.load(open(src))
def near(x, y, pad=0.0): return math.hypot(x - cx, y - cy) <= R + pad
def ring_mid(r):
    if r and isinstance(r[0], (int, float)): xs, ys = r[0::2], r[1::2]
    else: xs, ys = [q[0] for q in r], [q[1] for q in r]
    return sum(xs) / len(xs), sum(ys) / len(ys)
keep = set()
q = []
for a in p['parcels']:
    if near(*ring_mid(a['ring'])): keep.add(a['bbl']); q.append(a)
p['parcels'] = q
p['buildings'] = [b for b in p['buildings'] if near(*ring_mid(b['ring']))]
WHOLE = {'shallows', 'land', 'esplanade', 'paveland'}
for k, v in p['ground'].items():
    if k in WHOLE or not isinstance(v, list): continue
    p['ground'][k] = [g for g in v if near(*ring_mid(g['r'][0]), 60)]
lw = p.get('linew', {})
for k, v in p['lines'].items():
    idx = [i for i, l in enumerate(v) if near(*ring_mid(l), 60) or k in ('quay',)]
    p['lines'][k] = [v[i] for i in idx]
    if k in lw: lw[k] = [lw[k][i] for i in idx]
for k, v in p['points'].items():
    if k == 'station': continue
    p['points'][k] = [t for t in v if near(t[0], t[1], 40)]
p['faces'] = [f for f in p['faces'] if near(*ring_mid(f['p']), 60)]
p['source']['extent'] = [cx - R - 70, cy - R - 70, cx + R + 70, cy + R + 70]
json.dump(p, open(out, 'w'))
print(len(p['parcels']), 'lots', len(p['buildings']), 'volumes', {k: len(v) for k, v in p['ground'].items() if isinstance(v, list)})
