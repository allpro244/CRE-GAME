# THE CARRIAGEWAYS OF THE PHOTOGRAPHIC LOOK (photo_look.gd). The plain look paints its streets as geometry over one even asphalt:
# bands, dashes, zebra bars and wheel tracks, some 40 quads a block. Here a stretch of street from one junction to the next is a
# single flat sheet, a junction another, and street.gdshader draws all that lies and is painted on it from the numbers in its
# corners: when it was paved, where its kerbs, lanes, crosswalks and stop lines are.
#
# Drawing only, laid over the plain streets (streets.gd hides those of its paints that this replaces while the look is on).
# The cars, signals and people go by streets.gd's own plan; where that has a crosswalk, it is drawn here in the same place.
extends RefCounted

const PhotoLook := preload("res://photo_look.gd")
const MEET := 7.5            # metres: centre lines that end this near each other meet at one junction
const NARROW := 2.2          # half a carriageway: on less there is nothing to paint
const UNDER := 0.6           # how far a sheet reaches under the footways (they stand 0.15 m higher and cut it off)
const HEIGHT := 0.0463       # over the plain asphalt (0.04) and its gutters (0.045), under everything that lies on a road (0.058)
const STEP := 0.0025         # and from one sheet to the next that lies over it: with less the card mixes the two up from a few hundred metres

var S                        # streets.gd
var nodes: Array = []        # {at, legs}: a leg is {st, end, from, out, left, right, cut}
var stretches: Array = []    # {p, a, t, len, n, right, left, cuts, walks, seed, tone, ...}
var _cells := {}             # MEET cell -> nodes
var _crossed := {}           # 16 m cell -> the crossings streets.gd knows
var _drawn := {}             # those of them that lie on a stretch here
var added: Array = []        # the crosswalks drawn here that it does not know, as its own are kept: [middle, across the street, half]
const WALK_CELL := 20.0
var _walk_cells := {}        # cell -> the crosswalks drawn here (see on_walk)
var full := false            # cars at both kerbs of the narrow streets (see _sides)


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
	for p in roads: at_[p.id] = []
	for p in roads:
		var long: float = p.a.distance_to(p.b)
		for e in 2:
			var q: Vector2 = p.a if e == 0 else p.b
			var way: Vector2 = (q - (p.b if e == 0 else p.a)) / long
			var on = _runs_into(p, q, way, at_)
			# (a street that stops short of the one it runs into is led on to its middle)
			if on == null: at_[p.id].append([0.0 if e == 0 else long, _node(q)])
			else:
				var n := _node(on[1])
				at_[p.id].append([-on[0] if e == 0 else long + on[0], n])
				at_[on[2].id].append([on[3], n])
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
	_even_out()
	for n in nodes: _junction(n)
	# (a few metres between two junctions were paved with them, not as a block of their own)
	for st in stretches:
		if st.len - st.cuts[0] - st.cuts[1] > 20.0: continue
		for i: int in st.nodes:
			if nodes[i].legs.size() > 2 and _main(nodes[i]).st != st: st.tone = _main(nodes[i]).st.tone
	# (and where a street just stops, its asphalt is that of the open ground it runs out on)
	for n in nodes:
		if n.legs.size() == 1: n.legs[0].st.tone = PhotoLook.GROUND.asphalt.x
	for st in stretches: _walks(st)


# the biggest street at a junction: its asphalt runs through
func _main(n: Dictionary) -> Dictionary:
	var of: Dictionary = n.legs[0]
	for l in n.legs:
		if l.st.p.half + l.st.p.mk * 3.0 > of.st.p.half + of.st.p.mk * 3.0: of = l
	return of


# The street whose side this end meets, or comes near with nothing but road between: [how far on its middle is, where, the
# street, metres along that]; null where it ends at other streets' ends, or nowhere.
func _runs_into(p: Dictionary, q: Vector2, way: Vector2, roads: Dictionary):
	var best = null
	for back: float in [0.0, 12.0]:
		for o in S.plan._at.get(Vector2i(((q + way * back) / S.plan.CELL).floor()), []):
			if o.id == p.id or not roads.has(o.id): continue
			var L: float = o.a.distance_to(o.b)
			var t: Vector2 = (o.b - o.a) / L
			var k := way.cross(t)
			if absf(k) < 0.34: continue
			var on: float = (o.a - q).cross(t) / k
			var s: float = (q + way * on - o.a).dot(t)
			if on < -o.half - 2.0 or on > 16.0 or s < 9.0 or s > L - 9.0 or (best != null and absf(best[0]) <= absf(on)): continue
			var clear := true
			for i in range(1, 6): clear = clear and not S.on_footway(q + way * on * i / 6.0)
			if clear: best = [on, q + way * on, o, s]
	return best


func _stretch(p: Dictionary, t: Vector2, from: Array, to: Array) -> void:
	var a: Vector2 = p.a + t * from[0]
	# (a short piece at the shore takes the promenade for its own: no street that is no avenue has more than 7 m a side)
	var half: float = p.half if S.plan.avenue(p) else minf(p.half, 7.0)
	var st := {"p": p, "a": a, "t": t, "len": to[0] - from[0], "right": half, "left": half, "cuts": [0.0, 0.0], "walks": [-1.0, -1.0], "tan": 0, "nodes": [from[1], to[1]], "turn": [null, null]}
	var mid: Vector2 = a + t * st.len * 0.5
	st.left = _kerb(a, t, st.len, _left(t), half)
	st.right = _kerb(a, t, st.len, -_left(t), half)
	st.med = _green(st)
	st.seed = S.hsh(mid.x, mid.y, 401)
	# An avenue is paved a mile at a time, a side street by the block.
	var whole: Dictionary = S.plan.streets[p.street]
	var run: bool = p.mk > 0 and S.hsh(mid.x, mid.y, 402) < 0.62
	st.tone = _tone(S.hsh(p.street * 3.7, whole.len * 0.01, 403), S.hsh(p.street * 1.3, whole.len * 0.01, 404)) if run else _tone(S.hsh(mid.x, mid.y, 405), S.hsh(mid.x, mid.y, 406))
	stretches.append(st)
	nodes[from[1]].legs.append({"st": st, "end": 0, "from": a, "out": t, "cut": 0.0})
	nodes[to[1]].legs.append({"st": st, "end": 1, "from": a + t * st.len, "out": -t, "cut": 0.0})


# Half the width of the planted middle it has: the plan asks for one, streets.gd _median builds it where it finds the room.
func _green(st: Dictionary) -> float:
	if st.p.med <= 0.0: return 0.0
	for m in S.medians:
		var a: float = (m[0] - st.a).dot(st.t); var b: float = (m[1] - st.a).dot(st.t)
		if absf((m[0] - st.a).cross(st.t)) < 4.0 and absf((m[1] - st.a).cross(st.t)) < 4.0 and minf(maxf(a, b), st.len) - maxf(minf(a, b), 0.0) > 5.0: return st.p.med
	return 0.0


# How much of the light a road gives back. One in ten was paved this year; the most are ten to twenty years old.
static func _tone(h: float, k: float) -> float:
	if h < 0.10: return 0.050 + 0.010 * k
	if h < 0.28: return 0.062 + 0.015 * k
	if h < 0.74: return 0.078 + 0.024 * k
	if h < 0.94: return 0.102 + 0.022 * k
	return 0.128 + 0.026 * k


# The kerb on this side of a stretch: where the plan says it is, or (the widest roads lie off their middle, or are wider than the
# plan has them) where the footway starts at most of five places along it.
func _kerb(a: Vector2, t: Vector2, long: float, n: Vector2, half: float) -> float:
	var mid := a + t * long * 0.5
	if S.on_footway(mid + n * (half + 0.35)) and not S.on_footway(mid + n * (half - 0.35)): return half
	var found := []
	for f: float in [0.2, 0.35, 0.5, 0.65, 0.8]:
		var q := a + t * long * f
		var far := maxf(1.5, half * 0.55)
		if S.on_footway(q + n * far): continue
		while far < half + 7.0 and not S.on_footway(q + n * (far + 0.5)): far += 0.5
		if far < half + 7.0: found.append(far + 0.25)
	if found.size() < 3: return half
	found.sort()
	var m: float = found[found.size() / 2]
	return m if found.filter(func(x): return absf(x - m) < 0.8).size() >= 3 else half


# A wide road is as wide by the block whose kerb was not found (a mouth of another street in the way) as by its others.
func _even_out() -> void:
	var wide := {}
	for st in stretches:
		for side: String in ["left", "right"]:
			if st[side] > st.p.half + 0.9: wide.get_or_add([st.p.id, side], []).append(st[side])
	for st in stretches:
		for side: String in ["left", "right"]:
			var others: Array = wide.get([st.p.id, side], [])
			if others.is_empty() or st[side] != st.p.half: continue
			others.sort()
			var far: float = others[others.size() / 2]
			var n := _left(st.t) if side == "left" else -_left(st.t)
			var free := true
			for f: float in [0.3, 0.5, 0.7]: free = free and not S.on_footway(st.a + st.t * st.len * f + n * (far - 0.4))
			if free: st[side] = far


# Where a junction begins on each street that meets there: where the kerb lines of neighbours cross.
func _junction(n: Dictionary) -> void:
	var legs: Array = n.legs
	for l in legs:
		l.left = l.st.left if l.end == 0 else l.st.right
		l.right = l.st.right if l.end == 0 else l.st.left
	if legs.size() == 2 and legs[0].out.dot(legs[1].out) < -0.8:
		# (one street that bends: the two sheets meet along the line half way between them)
		n.bend = true
		var m: Vector2 = (legs[0].out - legs[1].out).normalized()
		var at: Vector2 = (legs[0].from + legs[1].from) * 0.5
		for l in legs:
			l.st.turn[l.end] = [at, _left(m)]
			l.st.walks[l.end] = -2.0
		return
	if legs.size() < 2: return
	legs.sort_custom(func(x, y): return x.out.angle() < y.out.angle())
	for i in legs.size():
		var l: Dictionary = legs[i]; var o: Dictionary = legs[(i + 1) % legs.size()]
		var turn := fposmod(o.out.angle() - l.out.angle(), TAU)
		var outside: bool = legs.size() == 2 and turn > PI + 0.17      # (two streets that end in each other: round the corner's far side)
		if (turn > 2.9 and not outside) or turn < 0.12: continue
		var p: Vector2 = l.from + _left(l.out) * l.left; var q: Vector2 = o.from - _left(o.out) * o.right
		var k: float = l.out.cross(o.out)
		var x: float = (q - p).cross(o.out) / k; var y: float = (q - p).cross(l.out) / k
		if outside:
			if x > -26.0 and x < 0.0 and y > -26.0 and y < 0.0: n.get_or_add("corners", []).append(p + l.out * x)
			continue
		if x > -6.0 and x < 26.0: l.cut = maxf(l.cut, x)
		if y > -6.0 and y < 26.0: o.cut = maxf(o.cut, y)
		# (the corner between them is round, or cut off: the junction's sheet goes on to where the footways start)
		var c: Vector2 = p + l.out * x
		for w: Array in [[c, (l.out + o.out).normalized(), 9], [c + _left(l.out) * 0.9, l.out, 16], [c - _left(o.out) * 0.9, o.out, 16]]:
			for m: int in w[2]:
				if not S.on_footway(w[0] + w[1] * (m + 0.5)): continue
				n.get_or_add("corners", []).append(w[0] + w[1] * (m + 1.5))
				break
	for l in legs:
		l.cut = minf(l.cut, l.st.len * 0.42)
		l.st.cuts[l.end] = l.cut


# How many ways cars go on from here: a street may run out on a wide place where no other ends, only their lines cross.
func _ways(at: Vector2) -> int:
	var out := 0
	var c := Vector2i((at / 20.0).floor())
	for i in 9:
		for j: Vector2 in S.plan._junctions.get(c + Vector2i(i % 3 - 1, i / 3 - 1), []):
			if j.distance_to(at) < 9.0: out += S.plan.ways_from[j]
	return out


# A crosswalk over each street at each junction, in line with the footway it carries on: where streets.gd has one, there; else
# where both kerbs can take it.
func _walks(st: Dictionary) -> void:
	var p: Dictionary = st.p
	if S.edge != null and S.edge.country.has(p.id): return
	for e in 2:
		var node: Dictionary = nodes[st.nodes[e]]
		if S.plan.in_plaza(node.at): continue
		# (two streets that end in each other at a corner have them too; round a mere bend only the crossings the town has)
		var meets: bool = node.legs.size() > 2 or (node.legs.size() == 2 and not node.has("bend")) or (node.legs.size() == 1 and _ways(node.at) > 2)
		if S.edge != null and S.edge.lonely(node.at, S.edge.country): continue
		var o: Vector2 = st.a if e == 0 else st.a + st.t * st.len
		var d: Vector2 = st.t if e == 0 else -st.t
		var nl := _left(st.t)
		var x := INF
		var slant := false
		var c := Vector2i(((o + d * (st.cuts[e] + 2.0)) / 16.0).floor())
		for cx in range(c.x - 1, c.x + 2):
			for cy in range(c.y - 1, c.y + 2):
				for cr in _crossed.get(Vector2i(cx, cy), []):
					var to: Vector2 = cr[0] - o
					if absf(to.cross(d)) < maxf(3.5, p.half * 0.6) and to.dot(d) > (-2.0 if meets else 2.0) and to.dot(d) < st.cuts[e] + 10.0:
						# (one too far off square keeps its plain bars, and is the only one there)
						if absf(cr[1].dot(d)) >= 0.35: slant = true; continue
						x = minf(x, to.dot(d))
						_drawn[cr] = true
		if x == INF and meets and not slant and st.len - st.cuts[0] - st.cuts[1] > 16.0:
			for back: float in [1.9, 3.3, 4.9, 6.5, 8.1, 11.0, 14.0, 17.0, 20.0, 23.0, 26.0]:
				# (a wide road's corners are rounder, or cut off by a slip road; a wide place begins where the houses end)
				if back > 5.0 and ((p.half < 5.0 and node.legs.size() > 1) or st.len - st.cuts[0] - st.cuts[1] < 16.0 + 2.0 * back): break
				var q: Vector2 = o + d * (st.cuts[e] + back)
				if S.on_footway(q + nl * (st.left + 0.7)) and S.on_footway(q - nl * (st.right + 0.7)) and not S.on_footway(q) and not S.plan.in_plaza(q):
					x = st.cuts[e] + back
					added.append([o + d * x, nl, 0.5 * (st.left + st.right)])
					break
		if x < INF:
			st.walks[e] = x if e == 0 else st.len - x
			st.cuts[e] = minf(st.cuts[e], x - 1.9)      # (one of streets.gd's may lie nearer to the junction than that begins)
			var at := o + d * x
			# (on a wide road a third of the corners are given back to people: painted tan as far as the parked row begins)
			var tan := 0
			for k in 2:
				if st.len > 45.0 and _sides(st)[1 - k] == 1 and fposmod(st.seed * (59.0 + 12.0 * e + 24.0 * k), 1.0) < 0.35: tan += 1 + k
			st.tan += tan * (1 if e == 0 else 4)
			_walk_cells.get_or_add(Vector2i((at / WALK_CELL).floor()), []).append([at, d, st.right if e == 0 else st.left, st.left if e == 0 else st.right, tan if e == 0 or tan % 3 == 0 else 3 - tan])


# does a car of this length, at the kerb round q, stand on a crosswalk, before its stop line or on a painted corner?
func on_walk(q: Vector2, long: float) -> bool:
	var c := Vector2i((q / WALK_CELL).floor())
	for x in range(c.x - 1, c.x + 2):
		for y in range(c.y - 1, c.y + 2):
			for w in _walk_cells.get(Vector2i(x, y), []):
				# (w: its middle, the way off the junction, the kerbs right and left of that way, which of their corners are painted)
				var to: Vector2 = q - w[0]
				var off: float = w[1].cross(to)
				if off < -w[2] - 1.0 or off > w[3] + 1.0: continue
				var back: float = to.dot(w[1])
				if absf(back) < long * 0.5 + 2.1 or (w[4] & (1 if off < 0.0 else 2) and back > 0.0 and back < long * 0.5 + 8.5): return true
	return false


# THE KERBS THE PLAIN LOOK KNOWS NO ROW FOR. Where a block has no footway on record (the avenue beside a park; 1 in 30 of the Great
# City's), it parks no cars, and the moving ones take the line of the houses for the kerb. The sheets know where the kerb
# is: cars stand along it as everywhere, and the moving ones are told of both (traffic.gd), which is why only a town loaded
# with the look on has them.
var kerbs: Array = []        # [one end, the other, the way to the road, "bus", "bike" or ""]

func _near(cells: Dictionary, q: Vector2, big := 3.0) -> bool: return cells.has(Vector2i((q / big).floor()))

func _mark(cells: Dictionary, q: Vector2, big := 3.0) -> void:
	var c := Vector2i((q / big).floor())
	for i in 9: cells[c + Vector2i(i % 3 - 1, i / 3 - 1)] = true


func off_record(known: Array) -> void:
	var on_record := {}      # 3 m cells with a kerb on record in them or beside them
	for k in known:          # (each: one end, the way along, how long)
		for i in int(k[2] / 3.0) + 1: _mark(on_record, k[0] + k[1] * (i * 3.0))
	var parked := {}         # and 2 m cells with a parked car (3 m ones reach the row across a street of 7.8 m, and left this side empty)
	for kind: String in S.LIFE_CARS:
		for lot: Dictionary in [S.xf.get(kind, {}), S._spare.get(kind, {})]:
			for cell in lot:
				for it in lot[cell]: _mark(parked, Vector2(it[0].origin.x, -it[0].origin.z), 2.0)
	var hydrants := {}       # 6 m cell -> the hydrants in it and beside it
	for kind: String in ["hydrant", "hydrant_aged"]:
		for list: Array in S.xf.get(kind, {}).values():
			for it: Array in list:
				var at := Vector2(it[0].origin.x, -it[0].origin.z)
				var c := Vector2i((at / 6.0).floor())
				for i in 9: hydrants.get_or_add(c + Vector2i(i % 3 - 1, i / 3 - 1), []).append(at)
	for st in stretches:
		var p: Dictionary = st.p
		if S.edge != null and S.edge.country.has(p.id): continue
		for side in 2:
			var n := -_left(st.t) if side == 0 else _left(st.t)
			var road: float = st.right if side == 0 else st.left
			var line: Vector2 = st.a + n * road
			var what: int = _sides(st)[1 - side]
			var bare := [0.3, 0.5, 0.7].filter(func(f): return not _near(on_record, line + st.t * st.len * f)).size()
			if bare > 1: kerbs.append([line + st.t * st.cuts[0], line + st.t * (st.len - st.cuts[1]), -n, "bus" if what == 2 else ("bike" if what == 3 else "")])
			if what != 1 and what != 4: continue
			var empty := true
			for i in int((st.len - st.cuts[0] - st.cuts[1]) / 3.0): empty = empty and not _near(parked, line + st.t * (st.cuts[0] + i * 3.0) - n * 1.15, 2.0)
			if not empty: continue
			var taken: float = 0.14 if S.plan.thin_at(line + st.t * st.len * 0.5 + n * 8.0) else S.FULL
			var more: bool = st.more[1 - side]
			var rows: Dictionary = S._more_rows if more else S._spare
			var at: float = st.cuts[0] + (7.0 if more else 8.5)
			while true:
				var h := fposmod(st.seed * 97.0 + at * 0.618, 1.0)
				if more: h = S.hsh(line.x + at, line.y - at, 16)
				var kind: String = S.CARS[int(h * S.CARS.size())] if h > 0.05 else "car_taxi"
				var long: float = S._car_len(kind)
				if at + long > st.len - st.cuts[1] - (6.5 if more else 8.0): break
				var q: Vector2 = line + st.t * (at + long * 0.5) - n * 1.15
				var hyd := false         # (5 m along the kerb stay free, as in streets.gd _faces)
				for h_at: Vector2 in hydrants.get(Vector2i((q / 6.0).floor()), []):
					hyd = hyd or (absf((h_at - q).dot(st.t)) < 5.0 and absf((h_at - q).dot(n)) < 4.0)
				if not hyd and S.hsh(q.x, q.y, 17) < taken and S._may_park(q, st.t, -n, long) and not on_walk(q, long):
					q += n * (S.hsh(q.y, q.x, 21) - 0.5) * 0.12
					# (right-hand traffic: the kerb is on a car's right)
					var x := Transform3D(Basis(Vector3.UP, S._yaw_of(_left(n)) - PI * 0.5 + (S.hsh(q.x, q.y, 22) - 0.5) * 0.04), S.g3(q.x, q.y, 0.04))
					rows.get_or_add(kind, {}).get_or_add(Vector2i(floori(x.origin.x / S.CELL), floori(x.origin.z / S.CELL)), []).append([x, Color.WHITE])
				at += long + (0.6 if more else 1.0) + 0.6 * fposmod(h * 31.0, 1.0)


# ------------------------------------------------------------------ the sheets

func lay(mb, M: Dictionary) -> void:
	var mat: Material = M["street"]
	var junctions := []; var streets := []
	for st in stretches:
		var lo: float = st.cuts[0]; var hi: float = st.len - st.cuts[1]
		if hi - lo < 1.0: continue
		var right: float = -st.right - UNDER; var left: float = st.left + UNDER
		streets.append([st, [_end(st, 0, lo, right), _end(st, 1, hi, right), _end(st, 1, hi, left), _end(st, 0, lo, left)], lo, hi, false])
	for n in nodes:
		if n.has("bend") or n.legs.size() < 2: continue
		var of := _main(n)
		var ring := PackedVector2Array(n.get("corners", []))
		for l in n.legs:
			var o: Vector2 = l.from + l.out * l.cut
			ring.append(o + _left(l.out) * (l.left + UNDER)); ring.append(o - _left(l.out) * (l.right + UNDER))
		var hull := Geometry2D.convex_hull(ring)
		if hull.size() < 4: continue
		hull.resize(hull.size() - 1)
		var st: Dictionary = of.st
		var pts := []
		for q: Vector2 in hull: pts.append(Vector2((q - st.a).dot(st.t), (q - st.a).dot(_left(st.t))))
		junctions.append([st, pts, st.cuts[0], st.len - st.cuts[1], true, _box(n, of)])
	var sheets := junctions + streets + (_painted_off() if S._opens() else [])
	var at := _heights(sheets)
	for i in at.size():
		var of: Array = sheets[i]
		_sheet(mb, mat, of[0], of[1], of[2], of[3], of[4], HEIGHT + STEP * at[i], of[5] if of.size() > 5 else Vector2(-1.0, -1.0))
	for st in stretches: _signs(mb, M, st)
	# (a crossing that lies on no stretch keeps plain bars, unless there are some beside it)
	for cr in S.crossings:
		if _drawn.has(cr) or on_walk(cr[0], 6.0) or (S.edge != null and S.edge.lonely(cr[0], S.edge.country)): continue
		var n := int(cr[2] * 2.0 / 0.93)
		for i in n:
			var q: Vector2 = cr[0] + cr[1] * (i - 0.5 * (n - 1)) * 0.93
			S._band(mb, M["white"], q - _left(cr[1]) * 1.55, q + _left(cr[1]) * 1.55, 0.33, 0.066, 0.3)


# Which step each sheet lies on: the lowest that none it overlaps has, a street over the junctions it runs into.
const STEPS := 5
func _heights(sheets: Array) -> PackedInt32Array:
	var out := PackedInt32Array()
	var laid := {}           # 16 m cell -> the sheets there so far
	var rings := []
	var boxes: Array[Rect2] = []
	for i in sheets.size():
		var st: Dictionary = sheets[i][0]
		var ring := PackedVector2Array()
		for q: Vector2 in sheets[i][1]: ring.append(st.a + st.t * q.x + _left(st.t) * q.y)
		var box := Rect2(ring[0], Vector2.ZERO)
		for q in ring: box = box.expand(q)
		var seen := {}
		var used := 0
		var lowest := 0
		# (a long street by the cells along it, not by all those of its box)
		for c: Vector2i in _cells_of(ring, box):
			for k: int in laid.get(c, []):
				if seen.has(k): continue
				seen[k] = true
				if not boxes[k].intersects(box): continue
				var shared := 0.0
				for piece in Geometry2D.intersect_polygons(ring, rings[k]): shared += absf(_area(piece))
				if shared < 0.05: continue
				used |= 1 << out[k]
				if sheets[k][4] and not sheets[i][4]: lowest = maxi(lowest, out[k] + 1)
			laid.get_or_add(c, []).append(i)
		var step := lowest
		while step < STEPS - 1 and used & (1 << step): step += 1
		out.append(mini(step, STEPS - 1))
		rings.append(ring); boxes.append(box)
	return out


static func _area(ring: PackedVector2Array) -> float:
	var sum := 0.0
	for i in ring.size(): sum += ring[i].cross(ring[(i + 1) % ring.size()])
	return 0.5 * sum


# the 16 m cells a sheet may touch
static func _cells_of(ring: PackedVector2Array, box: Rect2) -> Array:
	var out := []
	var lo := Vector2i((box.position / 16.0).floor()); var hi := Vector2i((box.end / 16.0).floor())
	for x in range(lo.x, hi.x + 1):
		for y in range(lo.y, hi.y + 1):
			if (hi.x - lo.x) * (hi.y - lo.y) > 4:
				var mid := Vector2(x + 0.5, y + 0.5) * 16.0
				var near := Geometry2D.is_point_in_polygon(mid, ring)
				for i in ring.size():
					near = near or mid.distance_to(Geometry2D.get_closest_point_to_segment(mid, ring[i], ring[(i + 1) % ring.size()])) < 11.4
				if not near: continue
			out.append(Vector2i(x, y))
	return out


# The box nobody may stop in, painted on a few of the crossings of two wide streets that are square: from where to where along the
# bigger street `of`, or -1, -1.
func _box(n: Dictionary, of: Dictionary) -> Vector2:
	var none := Vector2(-1.0, -1.0)
	if n.legs.size() < 4 or of.st.left + of.st.right < 11.0: return none
	# (and only in one of the 25 parts of every square of 600 m: picked one by one, two stood in a row down an avenue, and one in nine
	# parts of 330 m was still a net on every avenue seen from the air)
	if floorf(fposmod(n.at.x, 600.0) / 120.0) != 2.0 or floorf(fposmod(n.at.y, 600.0) / 120.0) != 2.0: return none
	if S.edge != null and S.edge.country.has(of.st.p.id): return none
	var wide := 0.0
	for l in n.legs:
		var along := absf(l.out.dot(of.out))
		if along > 0.97: continue
		if along > 0.2: return none
		wide = maxf(wide, minf(l.left, l.right))
	if wide < 4.5: return none
	var x: float = 0.0 if of.end == 0 else of.st.len
	return Vector2(x - wide + 0.3, x + wide - 0.3)


# The ground nothing drives over that is too small for a square of its own (street_plan.gd find_plazas): the city paints it off,
# white bars aslant in a line. As sheets: [.., the way across its bars, -2].
func _painted_off() -> Array:
	var out := []
	for ring: PackedVector2Array in S.plan.spare:
		var mid: Vector2 = S.W._centroid(ring)
		var c := Vector2i((mid / MEET).floor())
		var st := {}
		var near := INF
		for x in range(c.x - 4, c.x + 5):
			for y in range(c.y - 4, c.y + 5):
				for i: int in _cells.get(Vector2i(x, y), []):
					if nodes[i].legs.is_empty() or nodes[i].at.distance_to(mid) > near: continue
					near = nodes[i].at.distance_to(mid)
					st = _main(nodes[i]).st
		if st.is_empty() or (S.edge != null and S.edge.lonely(mid, S.edge.country)): continue
		var pts := []
		var long := 0.0; var way := 0.0
		for i in ring.size():
			var q: Vector2 = ring[i] - st.a; var e := ring[(i + 1) % ring.size()] - ring[i]
			pts.append(Vector2(q.dot(st.t), q.dot(_left(st.t))))
			if e.length() < long: continue
			long = e.length(); way = e.angle() - st.t.angle()
		out.append([st, pts, st.cuts[0], st.len - st.cuts[1], false, Vector2(way + PI * 0.25, -2.0)])
	return out


# a corner of a stretch: square to it, or where it bends along the line it shares with the next
func _end(st: Dictionary, e: int, s: float, off: float) -> Vector2:
	if st.turn[e] == null: return Vector2(s, off)
	var q: Vector2 = st.a + _left(st.t) * off
	var line: Array = st.turn[e]
	var k: float = st.t.cross(line[1])
	return Vector2(clampf((line[0] - q).cross(line[1]) / k, s - 8.0, s + 8.0), off)


func _sheet(mb, mat: Material, st: Dictionary, pts: Array, lo: float, hi: float, junction: bool, z: float, box: Vector2) -> void:
	var p: Dictionary = st.p
	var barred := box.y < -1.5
	junction = junction or barred
	var wild: bool = S.edge != null and S.edge.country.has(p.id)
	var sides := _sides(st)
	var line := 0
	if not wild:
		if st.med > 0.0: line = 2
		elif _one_way(st): line = 0
		elif p.mk > 0: line = 1
		elif st.len > 45.0 and st.left + st.right > 7.0 and st.seed < 0.4: line = 3
	var walks := 0 if fposmod(st.seed * 17.0, 1.0) < 0.66 else (1 if fposmod(st.seed * 17.0, 1.0) < 0.86 else 2)
	# (at a corner of two streets the crosswalks have no line to stop at: nothing crosses there, and no car stops)
	var quiet := 0
	for e in 2: quiet += (1 + e) if nodes[st.nodes[e]].legs.size() == 2 else 0
	var what := Vector2(line + sides[1] * 4 + sides[0] * 32 + walks * 256 + (1024 if junction else 0) + quiet * 2048, _middle(st))
	var c0 := Color(lo, hi, st.right, st.left)
	var c1 := Color(box.x if junction else st.walks[0], box.y if junction else st.walks[1], st.seed, st.tone)
	var col := Color(st.med / 4.0, fposmod(st.seed * 41.0, 1.0), st.tan / 255.0, 1.0)
	var at := func(q: Vector2) -> Vector3:
		var w: Vector2 = st.a + st.t * q.x + _left(st.t) * q.y
		return S.g3(w.x, w.y, z)
	if barred:
		# (round its middle, which tells the shader how far from the edge it is)
		var mid := Vector2.ZERO
		for q: Vector2 in pts: mid += q / pts.size()
		for i in pts.size():
			var a: Vector2 = pts[i]; var b: Vector2 = pts[(i + 1) % pts.size()]; var half := (a + b) * 0.5
			mb.wquad(mat, at.call(mid), at.call(a), at.call(half), at.call(b), Vector3.UP, [mid, a, half, b], what, col, c0, c1)
			var cols: PackedColorArray = mb._cur["c"]
			cols[cols.size() - 4] = Color(col.r, col.g, col.b, 1.0 - absf((mid - a).cross((b - a).normalized())) / 20.0)
		return
	for i in range(1, pts.size() - 1, 2):
		var d: Vector2 = pts[mini(i + 2, pts.size() - 1)]
		mb.wquad(mat, at.call(pts[0]), at.call(pts[i]), at.call(pts[i + 1]), at.call(d), Vector3.UP, [pts[0], pts[i], pts[i + 1], d], what, col, c0, c1)


# With less than 5 m between the parked rows a street runs one way (traffic.gd _settle_ways) and has no line to part two.
func _one_way(st: Dictionary) -> bool:
	var sides := _sides(st)
	return st.med <= 0.0 and st.left + st.right - TAKEN[sides[0]] - TAKEN[sides[1]] < 5.15


# How far to the left the line between the two ways lies: where the plan has it, moved over where the road lies off its middle or
# has one parked row.
func _middle(st: Dictionary) -> float:
	var at: float = S.plan.shift(st.p)
	if st.med > 0.0: return at
	var sides := _sides(st)
	return at + 0.5 * (st.left - st.right) + (0.5 * (TAKEN[sides[1]] - TAKEN[sides[0]]) if (sides[0] == 0) != (sides[1] == 0) else 0.0)


# The words in the bus lanes, a bicycle every 25 m of a bike lane, on the wider streets an arrow in each lane behind the stop lines
# painted here, and a hump half way along some side streets (streets.gd _lanes lays the plain look's by the crossings that one has).
func _signs(mb, M: Dictionary, st: Dictionary) -> void:
	if S.edge != null and S.edge.country.has(st.p.id): return
	var mat: Material = M["white"]
	if st.p.mk == 0 and st.p.w < 14.0 and st.len > 60.0 and fposmod(st.seed * 29.0, 1.0) < 0.08: S._hump(mb, M, st.p, st.a + st.t * st.len * 0.5)
	var mid := _middle(st)
	for k in 2:
		# the left and the right half: the way in from its kerb, the way it drives (its kerb on the right), the end it drives to
		var n := -_left(st.t) if k == 0 else _left(st.t)
		var fwd := Vector2(n.y, -n.x)
		var e := k
		var side: int = _sides(st)[k]
		var line: Vector2 = (st.a + st.t * (st.len * e)) - n * (st.left if k == 0 else st.right)
		var held := [0.0, 0.0]      # metres from either end where its stop line, or the junction, is behind it
		for i in 2: held[i] = (st.walks[i] if i == 0 else st.len - st.walks[i]) + 3.95 if st.walks[i] >= 0.0 else st.cuts[i] + 3.0
		var till: float = st.len - held[1 - e] - 2.0
		var at := func(back: float, in_: float) -> Vector2: return line - fwd * back + n * in_
		if side == 2:
			var d: float = held[e] + 9.0
			while d < till:
				S._letters(mb, mat, at.call(d, 1.95), fwd, "BUS", true)
				S._letters(mb, mat, at.call(d - 3.6, 1.95), fwd, "ONLY", true)
				d += 52.0
		elif side == 3:
			var d: float = held[e] + 6.0
			while d < till:
				S._bike_glyph(mb, mat, at.call(d, 1.16), fwd)
				d += 25.0
		var half: float = st.left - mid if k == 0 else st.right + mid
		if st.walks[e] < 0.0 or half < 5.0 or st.len < 40.0 or _one_way(st): continue
		# (the lanes as street.gdshader parts them; each goes on or turns left where there is a street to go to)
		var room: float = half - TAKEN[side] - st.med
		var legs: Array = nodes[st.nodes[e]].legs
		var on: bool = legs.any(func(l): return l.out.dot(fwd) > 0.7)
		var turns: bool = legs.any(func(l): return l.out.dot(_left(fwd)) > 0.6)
		for w in ([[0.25, 1], [0.75, 2]] if room >= 5.6 else ([[0.5, 1]] if room >= 2.4 else [])):
			var way: int = w[1]
			if way == 2 and not turns: way = 1
			if way == 1 and not on: continue
			S._arrow(mb, mat, at.call(held[e] + 7.0, TAKEN[side] + room * w[0]), fwd, way)


# does this street, followed round its bends, end in a dead end?
func _blind(st: Dictionary) -> bool:
	for e in 2:
		var on := st
		var end := e
		for i in 20:
			var n: Dictionary = nodes[on.nodes[end]]
			if n.legs.size() < 2: return true
			if not n.has("bend"): break
			var l: Dictionary = n.legs[1 if is_same(n.legs[0].st, on) else 0]
			on = l.st
			end = 1 - l.end
	return false


# What runs along its left and its right kerb (_side). A street of 3.9 to 4.2 m a side has room for one row, which stands on the
# same side of every street that runs this way, before houses only (streets.gd _faces). Nothing stands where the town ends.
func _sides(st: Dictionary) -> Array:
	if st.has("sides"): return st.sides
	var p: Dictionary = st.p
	var wild: bool = S.edge != null and S.edge.country.has(p.id)
	var first: int = 0 if p.sgn > 0.0 else 1      # (the plan's sides are the street's, which may run the other way)
	var out := [_side(p, 1 - first, st.left, wild), _side(p, first, st.right, wild)]
	var n := _left(st.t)
	var ends: Array = [st.a + n * st.left, st.a - n * st.right]
	for i in 2:
		if (out[i] == 1 or out[i] == 4) and p.road[1 - first if i == 0 else first] == INF:
			var beyond := n * (1.5 - 3.0 * i)
			if not [0.3, 0.5, 0.7].any(func(f): return S.on_footway(ends[i] + st.t * st.len * f + beyond)): out[i] = 0
	var row := 1 if n.x + n.y * 0.13 >= 0.0 else 0
	if not wild and st.med <= 0.0 and maxf(st.left, st.right) < 4.19 and minf(st.left, st.right) >= S.ONE_ROW - 0.01 and p.road[first if row == 1 else 1 - first] < INF:
		if S.plan.room_beside(ends[row] + st.t * st.cuts[0], ends[row] + st.t * (st.len - st.cuts[1]), n if row == 1 else -n): out[row] = 4
	# The plan parks no car on a street of 6.8 to 7.2 m and a single row on one of 7.8, so that two can pass: 40 of 100 m of kerb in the
	# small town and half of the big ones' stood empty. In New York such a street runs one way, past one row or between two. (traffic.gd
	# lets it run one way by itself where less than 5 m is clear; a dead end has to let them out again and keeps one row.)
	st["more"] = [false, false]
	if full and not wild and st.med <= 0.0 and maxf(st.left, st.right) < 4.19 and minf(st.left, st.right) > 3.1:
		var both: bool = st.left + st.right > 7.7 and not _blind(st)
		# (one row: on the side where more of the road lies, or nothing gets by)
		var one := row if absf(st.left - st.right) < 0.2 else int(st.right > st.left)
		for i in 2:
			if out[i] != 0 or p.road[1 - first if i == 0 else first] == INF or not (both or (i == one and out[1 - i] == 0)): continue
			if not _lane_clear(ends[i] + st.t * st.cuts[0], ends[i] + st.t * (st.len - st.cuts[1]), n * (2.0 * i - 1.0)): continue
			out[i] = 4
			st.more[i] = true
	st["sides"] = out
	return out


# Does the line the moving cars follow keep 3.5 m from this kerb (n: from it to the road), at five points along it? It lies where
# the plan has it, not always in the middle of the asphalt, and a row of parked cars nearer than that shut the lane.
func _lane_clear(a: Vector2, b: Vector2, n: Vector2) -> bool:
	for u: float in [0.1, 0.3, 0.5, 0.7, 0.9]:
		var at := a.lerp(b, u)
		for l: Array in S.plan._lines_at(at):
			if absf((l[1] - l[0]).normalized().dot(n)) > 0.2: continue
			var off: Vector2 = Geometry2D.get_closest_point_to_segment(at, l[0], l[1]) - at
			if off.dot(n) > -1.0 and off.dot(n) < 3.5 and absf(off.cross(n)) < 1.0: return false
	return true


# what runs along this kerb: 0 nothing, 1 a parked row with its line, 2 a bus lane, 3 a bike lane, 4 a parked row without one,
# and the metres each of them takes (as street.gdshader has it)
const TAKEN := [0.3, 2.45, 3.75, 2.12, 2.3]
func _side(p: Dictionary, s: int, road: float, wild: bool) -> int:
	if wild: return 0
	if p.lanes[s] == "bus": return 2
	if p.lanes[s] == "bike": return 3
	if road >= 5.25: return 1
	return 4 if road >= 4.19 else 0


func summary() -> String:
	var walks := 0
	for st in stretches: walks += int(st.walks[0] >= 0.0) + int(st.walks[1] >= 0.0)
	return "%d stretches, %d junctions, %d crosswalks, %d of streets' own %d missed" % [stretches.size(), nodes.filter(func(n): return not n.has("bend") and n.legs.size() > 1).size(), walks, S.crossings.size() - _drawn.size(), S.crossings.size()]
