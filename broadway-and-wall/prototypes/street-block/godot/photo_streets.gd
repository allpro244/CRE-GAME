# THE CARRIAGEWAYS OF THE PHOTOGRAPHIC LOOK (photo_look.gd). The plain look paints its streets as geometry over one even asphalt:
# bands, dashes, zebra bars and wheel tracks, some 40 quads a block. Here a stretch of street from one junction to the next is a
# single flat sheet, a junction another, and street.gdshader draws all that lies and is painted on it from the numbers in its
# corners: when it was paved, where its kerbs, lanes, crosswalks and stop lines are.
#
# Drawing only, laid over the plain streets (streets.gd hides those of its paints that this replaces while the look is on).
# The cars, signals and people go by streets.gd's own plan; where that has a crosswalk, it is drawn here in the same place.
extends RefCounted

const MEET := 7.5            # metres: centre lines that end this near each other meet at one junction
const NARROW := 2.2          # half a carriageway: on less there is nothing to paint
const UNDER := 0.6           # how far a sheet reaches under the footways (they stand 0.15 m higher and cut it off)
const HEIGHT := 0.0463       # over the plain asphalt (0.04) and its gutters (0.045), under everything that lies on a road

var S                        # streets.gd
var nodes: Array = []        # {at, legs}: a leg is {st, end, from, out, left, right, cut}
var stretches: Array = []    # {p, a, t, len, n, right, left, cuts, walks, seed, tone, ...}
var _cells := {}             # MEET cell -> nodes
var _crossed := {}           # 16 m cell -> the crossings streets.gd knows
var _drawn := {}             # those of them that lie on a stretch here


func _init(streets) -> void:
	S = streets


static func _left(d: Vector2) -> Vector2: return Vector2(-d.y, d.x)


func _node(at: Vector2) -> int:
	var c := Vector2i((at / MEET).floor())
	var best := -1
	var bd := MEET
	for x in range(c.x - 1, c.x + 2):
		for y in range(c.y - 1, c.y + 2):
			for i: int in _cells.get(Vector2i(x, y), []):
				var d: float = nodes[i].at.distance_to(at)
				if d < bd:
					bd = d; best = i
	if best < 0:
		best = nodes.size()
		nodes.append({"at": at, "legs": []})
		if not _cells.has(c): _cells[c] = []
		_cells[c].append(best)
	return best


# the streets cut at every junction, also where another only runs into their side
func plan() -> void:
	var at_ := {}             # piece -> [[metres along it, node]]
	var roads: Array = S.plan.pieces.filter(func(p): return p.half >= NARROW and p.a.distance_to(p.b) > 5.0)
	for p in roads:
		at_[p.id] = [[0.0, _node(p.a)], [p.a.distance_to(p.b), _node(p.b)]]
	for p in roads:
		for e in 2:
			var q: Vector2 = p.a if e == 0 else p.b
			var c := Vector2i((q / S.plan.CELL).floor())
			for o in S.plan._at.get(c, []):
				if o.id == p.id or o.half < NARROW or not at_.has(o.id): continue
				var L: float = o.a.distance_to(o.b)
				var t: Vector2 = (o.b - o.a) / L
				var s: float = (q - o.a).dot(t)
				if s < 9.0 or s > L - 9.0 or absf((q - o.a).cross(t)) > o.half + 2.0: continue
				if absf(t.dot((p.b - p.a).normalized())) > 0.94: continue
				at_[o.id].append([s, at_[p.id][e][1]])
	for cr in S.crossings:
		var c := Vector2i((cr[0] / 16.0).floor())
		if not _crossed.has(c): _crossed[c] = []
		_crossed[c].append(cr)
	for p in roads:
		var cuts: Array = at_[p.id]
		cuts.sort_custom(func(x, y): return x[0] < y[0])
		var t: Vector2 = (p.b - p.a).normalized()
		var from: Array = cuts[0]
		for i in range(1, cuts.size()):
			if cuts[i][1] == from[1] or cuts[i][0] - from[0] < 6.0: continue
			_stretch(p, t, from, cuts[i])
			from = cuts[i]
	for n in nodes: _junction(n)
	for st in stretches: _walks(st)


func _stretch(p: Dictionary, t: Vector2, from: Array, to: Array) -> void:
	var a: Vector2 = p.a + t * from[0]
	var st := {"p": p, "a": a, "t": t, "len": to[0] - from[0], "right": p.half, "left": p.half, "cuts": [0.0, 0.0], "walks": [-1.0, -1.0], "nodes": [from[1], to[1]], "turn": [null, null]}
	var mid: Vector2 = a + t * st.len * 0.5
	st.left = _kerb(mid, _left(t), p.half)
	st.right = _kerb(mid, -_left(t), p.half)
	st.seed = S.hsh(mid.x, mid.y, 401)
	# An avenue is paved a mile at a time, a side street by the block.
	var whole: Dictionary = S.plan.streets[p.street]
	var run: bool = p.mk > 0 and S.hsh(mid.x, mid.y, 402) < 0.62
	st.tone = _tone(S.hsh(p.street * 3.7, whole.len * 0.01, 403), S.hsh(p.street * 1.3, whole.len * 0.01, 404)) if run else _tone(S.hsh(mid.x, mid.y, 405), S.hsh(mid.x, mid.y, 406))
	stretches.append(st)
	nodes[from[1]].legs.append({"st": st, "end": 0, "from": a, "out": t, "left": st.left, "right": st.right, "cut": 0.0})
	nodes[to[1]].legs.append({"st": st, "end": 1, "from": a + t * st.len, "out": -t, "left": st.right, "right": st.left, "cut": 0.0})


# How much of the light a road gives back. One in ten was paved this year; the most are ten to twenty years old.
static func _tone(h: float, k: float) -> float:
	if h < 0.10: return 0.043 + 0.012 * k
	if h < 0.27: return 0.066 + 0.02 * k
	if h < 0.72: return 0.095 + 0.03 * k
	if h < 0.93: return 0.125 + 0.025 * k
	return 0.16 + 0.04 * k


# the kerb on this side, looked for round where the plan says it is
func _kerb(q: Vector2, n: Vector2, half: float) -> float:
	var lo := maxf(1.0, half - 1.2)
	if S.on_footway(q + n * lo): return half
	var hi := lo
	while hi < half + 2.0:
		hi += 0.5
		if S.on_footway(q + n * hi): break
		lo = hi
	if hi >= half + 2.0: return half
	for k in 3:
		var m := (lo + hi) * 0.5
		if S.on_footway(q + n * m): hi = m
		else: lo = m
	return (lo + hi) * 0.5


# Where a junction begins on each street that meets there: where the kerb lines of neighbours cross.
func _junction(n: Dictionary) -> void:
	var legs: Array = n.legs
	if legs.size() == 2 and legs[0].out.dot(legs[1].out) < -0.8:
		# (one street that bends: the two sheets meet along the line half way between them)
		n.bend = true
		var m: Vector2 = (legs[0].out - legs[1].out).normalized()
		var at: Vector2 = (legs[0].from + legs[1].from) * 0.5
		for l in legs: l.st.turn[l.end] = [at, _left(m)]
		return
	if legs.size() < 2: return
	legs.sort_custom(func(x, y): return x.out.angle() < y.out.angle())
	for i in legs.size():
		var l: Dictionary = legs[i]; var o: Dictionary = legs[(i + 1) % legs.size()]
		var turn := fposmod(o.out.angle() - l.out.angle(), TAU)
		if turn > 2.9 or turn < 0.12: continue
		var p: Vector2 = l.from + _left(l.out) * l.left; var q: Vector2 = o.from - _left(o.out) * o.right
		var k: float = l.out.cross(o.out)
		var x: float = (q - p).cross(o.out) / k; var y: float = (q - p).cross(l.out) / k
		if x > -6.0 and x < 26.0: l.cut = maxf(l.cut, x)
		if y > -6.0 and y < 26.0: o.cut = maxf(o.cut, y)
	for l in legs:
		l.cut = minf(l.cut, l.st.len * 0.42)
		l.st.cuts[l.end] = l.cut


# A crosswalk over each street at each junction, in line with the footway it carries on: where streets.gd has one, there; else
# where both kerbs can take it.
func _walks(st: Dictionary) -> void:
	var p: Dictionary = st.p
	if S.edge != null and S.edge.wild.has(p.id): return
	for e in 2:
		var node: Dictionary = nodes[st.nodes[e]]
		if node.has("bend") or node.legs.size() < 3 or S.plan.in_plaza(node.at): continue
		if S.edge != null and S.edge.lonely(node.at): continue
		var o: Vector2 = st.a if e == 0 else st.a + st.t * st.len
		var d: Vector2 = st.t if e == 0 else -st.t
		var nl := _left(st.t)
		var x := INF
		var c := Vector2i(((o + d * (st.cuts[e] + 2.0)) / 16.0).floor())
		for cx in range(c.x - 1, c.x + 2):
			for cy in range(c.y - 1, c.y + 2):
				for cr in _crossed.get(Vector2i(cx, cy), []):
					var to: Vector2 = cr[0] - o
					if absf(to.cross(d)) < 3.5 and absf(cr[1].dot(d)) < 0.35 and to.dot(d) > -2.0 and to.dot(d) < st.cuts[e] + 10.0:
						x = minf(x, to.dot(d))
						_drawn[cr] = true
		if x == INF and st.len - st.cuts[0] - st.cuts[1] > 16.0:
			for back: float in [1.7, 3.3, 4.9]:
				var q: Vector2 = o + d * (st.cuts[e] + back)
				if S.on_footway(q + nl * (st.left + 0.7)) and S.on_footway(q - nl * (st.right + 0.7)) and not S.on_footway(q) and not S.plan.in_plaza(q):
					x = st.cuts[e] + back
					break
		if x < INF: st.walks[e] = x if e == 0 else st.len - x


# ------------------------------------------------------------------ the sheets

func lay(mb, M: Dictionary) -> void:
	var mat: Material = M["street"]
	for st in stretches:
		var lo: float = st.cuts[0]; var hi: float = st.len - st.cuts[1]
		if hi - lo < 1.0: continue
		var right: float = -st.right - UNDER; var left: float = st.left + UNDER
		_sheet(mb, mat, st, [_end(st, 0, lo, right), _end(st, 1, hi, right), _end(st, 1, hi, left), _end(st, 0, lo, left)], lo, hi, false)
	for n in nodes:
		if n.has("bend") or n.legs.size() < 2: continue
		# the junction belongs to the biggest street that runs through it
		var of: Dictionary = n.legs[0]
		var ring := PackedVector2Array()
		for l in n.legs:
			if l.st.p.half + l.st.p.mk * 3.0 > of.st.p.half + of.st.p.mk * 3.0: of = l
			var o: Vector2 = l.from + l.out * l.cut
			ring.append(o + _left(l.out) * (l.left + UNDER)); ring.append(o - _left(l.out) * (l.right + UNDER))
		var hull := Geometry2D.convex_hull(ring)
		if hull.size() < 4: continue
		hull.resize(hull.size() - 1)
		var st: Dictionary = of.st
		var pts := []
		for q: Vector2 in hull: pts.append(Vector2((q - st.a).dot(st.t), (q - st.a).dot(_left(st.t))))
		_sheet(mb, mat, st, pts, st.cuts[0], st.len - st.cuts[1], true)
	# (a crossing that lies on no stretch keeps plain bars)
	for cr in S.crossings:
		if _drawn.has(cr) or (S.edge != null and S.edge.lonely(cr[0])): continue
		var n := int(cr[2] * 2.0 / 0.93)
		for i in n:
			var q: Vector2 = cr[0] + cr[1] * (i - 0.5 * (n - 1)) * 0.93
			S._band(mb, M["white"], q - _left(cr[1]) * 1.55, q + _left(cr[1]) * 1.55, 0.33, 0.066, 0.3)


# a corner of a stretch: square to it, or where it bends along the line it shares with the next
func _end(st: Dictionary, e: int, s: float, off: float) -> Vector2:
	if st.turn[e] == null: return Vector2(s, off)
	var q: Vector2 = st.a + _left(st.t) * off
	var line: Array = st.turn[e]
	var k: float = st.t.cross(line[1])
	return Vector2(clampf((line[0] - q).cross(line[1]) / k, s - 8.0, s + 8.0), off)


func _sheet(mb, mat: Material, st: Dictionary, pts: Array, lo: float, hi: float, junction: bool) -> void:
	var p: Dictionary = st.p
	var wild: bool = S.edge != null and S.edge.wild.has(p.id)
	var z: float = HEIGHT if junction else HEIGHT + 0.0008 + 0.0008 * (p.street % 3)
	var first: int = 0 if p.sgn > 0.0 else 1      # (the plan's sides are the street's, which may run the other way)
	var right := _side(p, first, st.right, wild); var left := _side(p, 1 - first, st.left, wild)
	var line := 0
	if not wild:
		if p.med > 0.0: line = 2
		elif p.mk > 0: line = 1
		elif st.len > 45.0 and st.left + st.right > 7.0 and st.seed < 0.4: line = 3
	var walks := 0 if fposmod(st.seed * 17.0, 1.0) < 0.66 else (1 if fposmod(st.seed * 17.0, 1.0) < 0.86 else 2)
	var what := Vector2(line + right * 4 + left * 32 + walks * 256 + (1024 if junction else 0), S.plan.shift(p))
	var c0 := Color(lo, hi, st.right, st.left)
	var c1 := Color(st.walks[0], st.walks[1], st.seed, st.tone)
	var col := Color(p.med / 4.0, fposmod(st.seed * 41.0, 1.0), 0.0, 1.0)
	var at := func(q: Vector2) -> Vector3:
		var w: Vector2 = st.a + st.t * q.x + _left(st.t) * q.y
		return S.g3(w.x, w.y, z)
	for i in range(1, pts.size() - 1, 2):
		var d: Vector2 = pts[mini(i + 2, pts.size() - 1)]
		mb.wquad(mat, at.call(pts[0]), at.call(pts[i]), at.call(pts[i + 1]), at.call(d), Vector3.UP, [pts[0], pts[i], pts[i + 1], d], what, col, c0, c1)


# what runs along this kerb: 0 nothing, 1 a parked row with its line, 2 a bus lane, 3 a bike lane, 4 a parked row without one
func _side(p: Dictionary, s: int, road: float, wild: bool) -> int:
	if wild: return 0
	if p.lanes[s] == "bus": return 2
	if p.lanes[s] == "bike": return 3
	if road >= 5.25: return 1
	return 4 if road >= 4.2 else 0


func summary() -> String:
	var walks := 0
	for st in stretches: walks += int(st.walks[0] >= 0.0) + int(st.walks[1] >= 0.0)
	return "%d stretches, %d junctions, %d crosswalks, %d of streets' own %d missed" % [stretches.size(), nodes.filter(func(n): return not n.has("bend") and n.legs.size() > 1).size(), walks, S.crossings.size() - _drawn.size(), S.crossings.size()]
