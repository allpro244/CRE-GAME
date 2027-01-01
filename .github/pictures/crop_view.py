# crop_view.py in.json out.json "x,y,dist,yaw,tilt[,hour,month,weather,lens]" [pad m] [aspect]: the town as far as one camera of
# tools/city-views.gd sees it (and `pad` metres round that, for what throws its shadow in), all else left out. The land stays whole.
import json, sys, math
src, out, view = sys.argv[1:4]; pad = float(sys.argv[4]) if len(sys.argv) > 4 else 90.0; aspect = float(sys.argv[5]) if len(sys.argv) > 5 else 16/9
n = view.split(","); x, y, dist, yaw, tilt = map(float, n[:5]); lens = float(n[8]) if len(n) > 8 else 72.0
def ss(a, b, v): t = min(max((v-a)/(b-a), 0), 1); return t*t*(3-2*t)
p = json.load(open(src))
s = ss(math.log(4), math.log(700), math.log(dist)); a = math.radians(yaw)
pitch = min(max(math.radians(6)*(1-s) + math.radians(62)*s + tilt, math.radians(2)), math.radians(88))
cx, cy, h = x + math.sin(a)*math.cos(pitch)*dist, y - math.cos(a)*math.cos(pitch)*dist, math.sin(pitch)*dist
half = math.radians(lens)/2; up = math.atan(math.tan(half)/aspect)
fx, fy = -math.sin(a), math.cos(a)                      # the way it looks, on the map
def depth(down): return h/math.tan(down) if down > 0.02 else 9e9
near, far = depth(min(pitch + up, math.radians(89.9))) , min(depth(pitch - up), 6000.0)
if pitch + up > math.radians(89): near = -h*math.tan(pitch + up - math.pi/2)
TALL = 260.0                                            # a tower nearer than the picture's lower edge still stands into it
near = min(near, near*max(0.0, 1 - TALL/max(h, 1.0))) if near > 0 else near
def seen(px, py, more=0.0):
    dx, dy = px - cx, py - cy; ahead = dx*fx + dy*fy; side = abs(dx*fy - dy*fx)
    if ahead < near - pad - more or ahead > far + pad + more: return False
    # the picture's width on the ground: what stands high is seen wider than its foot
    slant = math.hypot(max(ahead, 0.0), h)
    return side <= math.tan(half)*slant + pad + more
def mid(r):
    if r and isinstance(r[0], (int, float)): xs, ys = r[0::2], r[1::2]
    else: xs, ys = [q[0] for q in r], [q[1] for q in r]
    return sum(xs)/len(xs), sum(ys)/len(ys)
p['parcels'] = [q for q in p['parcels'] if seen(*mid(q['ring']))]
p['buildings'] = [b for b in p['buildings'] if seen(*mid(b['ring']))]
WHOLE = {'shallows', 'land', 'esplanade', 'paveland'}
for k, v in p['ground'].items():
    if k in WHOLE or not isinstance(v, list): continue
    p['ground'][k] = [g for g in v if seen(*mid(g['r'][0]), 60)]
lw = p.get('linew', {})
for k, v in p['lines'].items():
    idx = [i for i, l in enumerate(v) if seen(*mid(l), 60) or k in ('quay',)]
    p['lines'][k] = [v[i] for i in idx]
    if k in lw: lw[k] = [lw[k][i] for i in idx]
for k, v in p['points'].items():
    if k != 'station': p['points'][k] = [t for t in v if seen(t[0], t[1], 40)]
p['faces'] = [f for f in p['faces'] if seen(*mid(f['p']), 60)]
xs = [q for a_ in p['parcels'] for q in (a_['ring'][0::2] if isinstance(a_['ring'][0], (int, float)) else [t[0] for t in a_['ring']])]
ys = [q for a_ in p['parcels'] for q in (a_['ring'][1::2] if isinstance(a_['ring'][0], (int, float)) else [t[1] for t in a_['ring']])]
if xs: p['source']['extent'] = [min(xs) - 70, min(ys) - 70, max(xs) + 70, max(ys) + 70]
json.dump(p, open(out, 'w'))
print("eye (%.0f, %.0f) %.0f m up, %.1f deg down, %.1f x %.1f deg; ground from %.0f to %.0f m; %d lots, %d volumes" % (cx, cy, h, math.degrees(pitch), lens, math.degrees(2*up), near, far, len(p['parcels']), len(p['buildings'])))
