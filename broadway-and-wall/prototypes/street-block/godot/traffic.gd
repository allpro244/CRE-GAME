# Traffic: the town's own street network as the cars use it (the payload's centre lines): joined
# into a graph at their shared ends, with each street's lanes, kerbs, parked rows, one-ways and
# stop lines. loops.gd lays every car's way round the town over it and flow.gd draws them;
# transit.gd runs its lines along it. Built once with the town: nothing here runs in a frame.
#
# Frame: payload metres (x east, y north); Godot (x, up, -y).
extends Node3D

const CELL := 100.0
const SNAP := 1.0
const STOP_BACK := 5.5          # the stop line, metres back from the junction's centre
const WELD := 26.0              # metres: a street that stops this short of the junction ahead of it runs on to it

const ONE := 16.0               # metres: two junctions nearer than this are one

# the fleet's colours as they are on the road (paint makers' global popularity surveys,
# e.g. Axalta 2023: white ~25%, black ~22%, grey ~19%, silver ~8%, blue ~9%, red ~8%,
# beige/brown ~4%, green ~2%, others ~3%) -- [colour, share]
const FLEET := [[Color(0.9, 0.9, 0.88), 0.25], [Color(0.035, 0.035, 0.04), 0.22], [Color(0.32, 0.33, 0.35), 0.13], [Color(0.16, 0.165, 0.17), 0.06],
	[Color(0.62, 0.63, 0.65), 0.08], [Color(0.08, 0.13, 0.3), 0.06], [Color(0.25, 0.38, 0.6), 0.03], [Color(0.45, 0.05, 0.04), 0.06],
	[Color(0.62, 0.1, 0.06), 0.02], [Color(0.45, 0.38, 0.28), 0.04], [Color(0.1, 0.22, 0.14), 0.02], [Color(0.55, 0.42, 0.1), 0.03]]

# the graph
var node_pos := PackedVector2Array()
var node_edges: Array = []          # node -> [edge ids]
var e_a := PackedInt32Array()
var e_b := PackedInt32Array()
var e_len := PackedFloat32Array()
var e_lanes := PackedInt32Array()   # lanes each way: 1 or 2
var e_v := PackedFloat32Array()     # speed limit, m/s
var cells: Dictionary = {}          # Vector2i -> [edge ids]
var e_road := PackedFloat32Array()  # per edge and direction (2e + fwd): centre line to the kerb on its right, or -1
var stops := {}                     # per edge and direction (2e + fwd) with room for a bus stop at its kerb: [metres along, its middle, the way to the kerb, "shelter" or "busstop"]
var e_med := PackedFloat32Array()    # per edge and direction: metres from the centre line to the near side of the median drawn down it, -INF for none
var e_kind: Array = []              # per edge and direction: "bus", "bike" or "" (streets.gd _lane_kind)


# e: a..nd (t metres of it), and a new edge nd..b
func _split_edge(e: int, t: float, nd: int) -> void:
	var ib := e_b[e]
	var e2 := e_a.size()
	e_a.append(nd); e_b.append(ib); e_len.append(node_pos[nd].distance_to(node_pos[ib]))
	e_lanes.append(e_lanes[e]); e_v.append(e_v[e])
	e_b[e] = nd
	e_len[e] = node_pos[e_a[e]].distance_to(node_pos[nd])
	node_edges[ib].erase(e)
	node_edges[ib].append(e2)
	node_edges[nd].append(e)
	node_edges[nd].append(e2)
	_file(e2)


# file the edge in every cell it crosses (sampled every half cell)
func _file(e: int) -> void:
	var a := node_pos[e_a[e]]; var b := node_pos[e_b[e]]
	var steps := int(ceil(a.distance_to(b) / (CELL * 0.5))) + 1
	for s in steps + 1:
		var q := a.lerp(b, float(s) / steps)
		var k := Vector2i(floori(q.x / CELL), floori(q.y / CELL))
		if not cells.has(k):
			cells[k] = []
		if not cells[k].has(e):
			cells[k].append(e)


# The payload's centre lines often stop a few metres short of the junction they lead to (430 ends in
# the Great City), so a car had nowhere to go there but off the street in plain view. An end with
# a junction, another end or the side of a street straight ahead of it within WELD runs on to it.
func _weld_ends() -> void:
	var welds := 0
	for nd in node_pos.size():
		if node_edges[nd].size() != 1:
			continue
		var e: int = node_edges[nd][0]
		var far := e_b[e] if e_a[e] == nd else e_a[e]
		var p := node_pos[nd]
		var h := (p - node_pos[far]).normalized()
		var best := INF; var bn := -1; var be := -1; var bt := 0.0
		var key := Vector2i(floori(p.x / CELL), floori(p.y / CELL))
		var seen := {}
		for dx in [-1, 0, 1]:
			for dy in [-1, 0, 1]:
				for o in cells.get(key + Vector2i(dx, dy), []):
					if o == e or seen.has(o):
						continue
					seen[o] = true
					for m in [e_a[o], e_b[o]]:
						var v := node_pos[m] - p
						var d := v.length()
						# (straight ahead, or so near that it is the same corner)
						if m != far and d < WELD and (d < 3.0 or v.dot(h) > d * 0.85) and d < best:
							best = d; bn = m; be = -1
					var a := node_pos[e_a[o]]; var u := node_pos[e_b[o]] - a
					var den := h.cross(u)
					if absf(den) < 0.3 * u.length():
						continue
					var t := (a - p).cross(h) / den      # along o, 0..1
					var d2 := (a - p).cross(u) / den        # ahead of p
					if d2 > -2.5 and d2 < WELD and t * u.length() > 8.0 and (1.0 - t) * u.length() > 8.0 and d2 < best - 4.0:
						best = maxf(d2, 0.0); bn = -1; be = o; bt = t
		if bn < 0 and be < 0:
			continue
		if be >= 0:
			bn = node_pos.size()
			node_pos.append(node_pos[e_a[be]].lerp(node_pos[e_b[be]], bt))
			node_edges.append([])
			_split_edge(be, 0.0, bn)
		var twin := false
		for o in node_edges[bn]:
			twin = twin or e_a[o] == far or e_b[o] == far
		if twin:
			continue
		if e_a[e] == nd: e_a[e] = bn
		else: e_b[e] = bn
		node_edges[nd] = []
		node_edges[bn].append(e)
		e_len[e] = node_pos[e_a[e]].distance_to(node_pos[e_b[e]])
		_file(e)
		welds += 1
	print("TRAFFIC %d street ends run on to the junction ahead" % welds)


# where a street ends on the side of another that runs on past it (a T the payload left as one
# long segment), split the through street there: a junction, with its box and its light, not
# a side street whose cars come out on top of the through traffic
func _split_tees() -> void:
	var splits := 0
	for nd in node_pos.size():
		var p := node_pos[nd]
		var key := Vector2i(floori(p.x / CELL), floori(p.y / CELL))
		var done := false
		for dx in [-1, 0, 1]:
			if done:
				break
			for dy in [-1, 0, 1]:
				if done:
					break
				for e in cells.get(key + Vector2i(dx, dy), []).duplicate():
					if e_a[e] == nd or e_b[e] == nd:
						continue
					var a := node_pos[e_a[e]]; var b := node_pos[e_b[e]]
					var L := e_len[e]
					var t := (p - a).dot((b - a) / L)
					if t < 3.0 or t > L - 3.0 or _seg_dist(p, a, b) > 2.5:
						continue
					_split_edge(e, t, nd)
					splits += 1
					done = true             # (one per node a pass: its edges just changed)
					break
	print("TRAFFIC %d streets split where a side street meets them" % splits)


# two streets that cross each other with no junction in the payload get one
func _split_crossings() -> void:
	var made := 0
	var e := 0
	while e < e_a.size():                 # (the pieces cut off join the end of the list, and are looked at too)
		var found := true
		while found:
			found = false
			var a := node_pos[e_a[e]]; var b := node_pos[e_b[e]]
			var seen := {}
			var steps := int(ceil(e_len[e] / (CELL * 0.5))) + 1
			for s in steps + 1:
				var q := a.lerp(b, float(s) / steps)
				var key := Vector2i(floori(q.x / CELL), floori(q.y / CELL))
				if seen.has(key):
					continue
				seen[key] = true
				for o in cells.get(key, []):
					if o == e or e_a[o] == e_a[e] or e_a[o] == e_b[e] or e_b[o] == e_a[e] or e_b[o] == e_b[e]:
						continue
					var x = Geometry2D.segment_intersects_segment(a, b, node_pos[e_a[o]], node_pos[e_b[o]])
					if x == null or minf(minf(x.distance_to(a), x.distance_to(b)), minf(x.distance_to(node_pos[e_a[o]]), x.distance_to(node_pos[e_b[o]]))) < 1.5:
						continue
					var nd := node_pos.size()
					node_pos.append(x)
					node_edges.append([])
					_split_edge(o, 0.0, nd)
					_split_edge(e, 0.0, nd)
					made += 1
					found = true
					break
				if found:
					break
		e += 1
	print("TRAFFIC %d crossings the plan had no junction for" % made)


# Two junctions so near that no car could stand between them (a street that comes in a few metres along
# from the one across) are one junction to a driver, with one light: the short piece between them goes.
func _one_junction() -> void:
	var gone := {}
	for e in e_a.size():
		var a := e_a[e]; var b := e_b[e]
		if a == b or e_len[e] >= ONE or node_edges[a].size() < 2 or node_edges[b].size() < 2 or node_edges[a].size() + node_edges[b].size() < 5:
			continue
		# the one with more streets stays where it is
		if node_edges[b].size() > node_edges[a].size():
			var x := a; a = b; b = x
		var ok := true
		for o in node_edges[b]:
			var far := e_b[o] if e_a[o] == b else e_a[o]
			if o != e and (far == a or node_pos[far].distance_to(node_pos[a]) < 4.0):
				ok = false               # (it would fold a street onto itself)
		if not ok:
			continue
		gone[e] = true
		node_edges[a].erase(e)
		for o in node_edges[b]:
			if o == e:
				continue
			if e_a[o] == b: e_a[o] = a
			else: e_b[o] = a
			node_edges[a].append(o)
			e_len[o] = node_pos[e_a[o]].distance_to(node_pos[e_b[o]])
		node_edges[b] = []
	# and one street between any two of them (an end run on to its junction may double one already there)
	var pair := {}
	for e in e_a.size():
		if gone.has(e):
			continue
		var key := Vector2i(mini(e_a[e], e_b[e]), maxi(e_a[e], e_b[e]))
		if pair.has(key) or key.x == key.y:
			gone[e] = true
			node_edges[e_a[e]].erase(e)
			node_edges[e_b[e]].erase(e)
		pair[key] = true
	# the edges that went are taken out of the lists, the rest numbered anew
	var to := {}
	var k := 0
	for e in e_a.size():
		if gone.has(e):
			continue
		to[e] = k
		e_a[k] = e_a[e]; e_b[k] = e_b[e]; e_len[k] = e_len[e]; e_lanes[k] = e_lanes[e]; e_v[k] = e_v[e]
		k += 1
	for arr in [e_a, e_b, e_len, e_lanes, e_v]:
		arr.resize(k)
	for nd in node_edges.size():
		node_edges[nd] = node_edges[nd].map(func(o): return to[o])
	cells = {}
	for e in k:
		_file(e)
	print("TRAFFIC %d pairs of junctions a few metres apart made one" % gone.size())


var networked := false

func build(P: Dictionary) -> void:
	network(P)
	_kerbs(P)
	_read_parked()


# The streets and junctions alone, from the centre lines. streets.gd asks for them first, while it lays the ground: nothing
# is built in the way of what will drive (street_plan.gd). Done once.
func network(P: Dictionary) -> void:
	if networked:
		return
	networked = true
	var idx := {}
	var lines: Array = []
	for k in ["centerline0", "centerline1", "centerline2"]:
		for l in P["lines"].get(k, []):
			lines.append([l, k])
	# the payload lists some streets twice (the same segment in both directions, or a major
	# street over the minor segments it runs along): one edge per stretch of street, or two
	# cars drive in one place. The short (minor) segments first; a wide one lying along them
	# makes them wide instead of adding itself.
	lines.sort_custom(func(x, y): return (0 if x[1] == "centerline0" else 1) < (0 if y[1] == "centerline0" else 1))
	var seg_cells := {}
	for item in lines:
		var l: Array = item[0]
		var a := Vector2(l[0][0], l[0][1])
		var b := Vector2(l[l.size() - 1][0], l[l.size() - 1][1])
		var L := a.distance_to(b)
		if L < 4.0:
			continue
		var wide: bool = item[1] != "centerline0"
		var dup := _along(seg_cells, a, b)
		if not dup.is_empty():
			if wide:
				for e2 in dup:
					e_lanes[e2] = 2
					e_v[e2] = 12.5
			continue
		var ia := _node(idx, a)
		var ib := _node(idx, b)
		if ia == ib:
			continue
		var e := e_a.size()
		e_a.append(ia); e_b.append(ib); e_len.append(L)
		e_lanes.append(2 if wide else 1)
		e_v.append(12.5 if wide else 9.5)
		var nsm := int(ceil(L / 10.0)) + 1
		for k2 in nsm + 1:
			var q := a.lerp(b, float(k2) / nsm)
			var kk := Vector2i(floori(q.x / 20.0), floori(q.y / 20.0))
			if not seg_cells.has(kk):
				seg_cells[kk] = []
			if not seg_cells[kk].has(e):
				seg_cells[kk].append(e)
		node_edges[ia].append(e)
		node_edges[ib].append(e)
		_file(e)
	_weld_ends()
	_split_tees()
	_split_crossings()
	_one_junction()


# Where a bus could stop: just past a junction, clear of the queue at the next light, where a gap in the parked cars lets
# people through to it. A shelter where the footway has the room, clear of doors; a pole with a sign where it has not.
# On the thread that lays out the cars, who are the first to ask (flow.gd): `st`, the streets, which only read here once
# what they work out when first asked is there (`bus_places_soon`).
func bus_places_soon(st) -> bool:
	if st == null or not st.has_method("footway_obstacles"): return false
	st.footway_obstacles()
	st.near_door(Vector2.ZERO)
	st.in_shed(Vector2.ZERO)
	return true


func bus_places(st) -> void:
	var t0 := Time.get_ticks_msec()
	var things := {}                     # 8 m cell -> [[middle, radius]]
	for o in st.footway_obstacles():
		_by_cell(things, o[0], [o[0], o[1]])
	for q in _parked:
		_by_cell(things, q[0], [q[0], -1.0])
	for e in e_a.size():
		if e_len[e] < 55.0:
			continue
		for f in 2:
			var k := e * 2 + f
			if e_road[k] <= 0.0:
				continue
			var from := _sb(e, f == 0) + 9.0
			var to := minf(e_len[e] - _sb(e, f == 1) - 16.0, from + 80.0)
			var p: Array = _lane_pt(e, f, 0, 0.0, 0.0)
			var d: Vector2 = p[1]
			var out := Vector2(d.y, -d.x)
			var kerb: Vector2 = (node_pos[e_a[e]] if f == 1 else node_pos[e_b[e]]) + out * e_road[k]
			for kind in ["shelter", "busstop"]:
				var half := Vector2(2.2, 0.9) if kind == "shelter" else Vector2(0.5, 0.3)      # along the kerb, and across
				var deep := 1.6 if kind == "shelter" else 0.7
				var s := from
				while s < to and not stops.has(k):
					var at := kerb + d * s + out * deep
					s += 2.0
					if _taken(things, at, d, out, half):
						continue
					if st.on_footway(kerb + d * s - out * 1.0) or not st.on_footway(at + d * half.x + out * 0.8) or not st.on_footway(at - d * half.x + out * 0.8):
						continue
					if kind == "shelter" and (not st.on_footway(at + out * 1.6) or st.near_door(at, 3.0) or st.in_shed(at, 2.5)):
						continue
					stops[k] = [s + 0.5, at, -out, kind]      # (the bus's middle two metres on: its door is by the stop)
	print("TRAFFIC %d kerbs with room for a bus stop, found in %d ms" % [stops.size(), Time.get_ticks_msec() - t0])


# is something in the way of a stop at `at`? (things: [middle, radius], a car parked at the kerb: radius -1)
static func _taken(things: Dictionary, at: Vector2, d: Vector2, out: Vector2, half: Vector2) -> bool:
	var c := Vector2i(floori(at.x / 8.0), floori(at.y / 8.0))
	for dx in [-1, 0, 1]:
		for dy in [-1, 0, 1]:
			for o: Array in things.get(c + Vector2i(dx, dy), []):
				var v: Vector2 = o[0] - at
				if o[1] < 0.0:
					if absf(v.dot(d)) < 2.9 and absf(v.dot(out)) < 5.0:
						return true              # (its two metres and a half, and a step to get by)
				elif absf(v.dot(d)) < half.x + o[1] and absf(v.dot(out)) < half.y + o[1]:
					return true
	return false


static func _by_cell(cells_of: Dictionary, p: Vector2, it) -> void:
	var c := Vector2i(floori(p.x / 8.0), floori(p.y / 8.0))
	if not cells_of.has(c):
		cells_of[c] = []
	cells_of[c].append(it)


func _node(idx: Dictionary, p: Vector2) -> int:
	var k := Vector2i(roundi(p.x / SNAP), roundi(p.y / SNAP))
	for dx in [-1, 0, 1]:
		for dy in [-1, 0, 1]:
			var kk := k + Vector2i(dx, dy)
			if idx.has(kk):
				return idx[kk]
	idx[k] = node_pos.size()
	node_pos.append(p)
	node_edges.append([])
	return node_pos.size() - 1


# the edges a segment a-b would lie along (parallel, and a middle on the other within 4 m: two
# real streets side by side are a block apart): the duplicate it would be
func _along(seg_cells: Dictionary, a: Vector2, b: Vector2) -> Array:
	var out := []
	var d := (b - a).normalized()
	var m := (a + b) * 0.5
	var seen := {}
	for q in [a, m, b]:
		var kk := Vector2i(floori(q.x / 20.0), floori(q.y / 20.0))
		for dx in [-1, 0, 1]:
			for dy in [-1, 0, 1]:
				for e in seg_cells.get(kk + Vector2i(dx, dy), []):
					if seen.has(e):
						continue
					seen[e] = true
					var pa := node_pos[e_a[e]]; var pb := node_pos[e_b[e]]
					var de := (pb - pa).normalized()
					if absf(d.cross(de)) > 0.12:
						continue
					# either one's middle on the other's line, within both's spans
					var me := (pa + pb) * 0.5
					if _seg_dist(m, pa, pb) < 4.0 or _seg_dist(me, a, b) < 4.0:
						out.append(e)
	return out


static func _seg_dist(p: Vector2, a: Vector2, b: Vector2) -> float:
	var ab := b - a
	var t := clampf((p - a).dot(ab) / maxf(1e-9, ab.length_squared()), 0.0, 1.0)
	return p.distance_to(a + ab * t)


# heading (radians, payload frame) of the edge leaving node i
func _heading_out(i: int, e: int) -> float:
	var o: int = e_b[e] if e_a[e] == i else e_a[e]
	var d := node_pos[o] - node_pos[i]
	return atan2(d.y, d.x)


# a point on a lane, and the way the lane runs there
func _lane_pt(e: int, fwd: int, lane: int, s: float, extra: float) -> Array:
	var a := node_pos[e_a[e]]
	var b := node_pos[e_b[e]]
	if fwd == 0:
		var t := a; a = b; b = t
	var d := (b - a) / e_len[e]
	var right := Vector2(d.y, -d.x)
	return [a + d * s + right * _lane_off(e, fwd, lane, extra), d]


var wide_hw := 0.95                  # the half width of the vehicle the lanes are laid for
func _lane_off(e: int, fwd: int, lane: int, extra: float) -> float:
	var k := e * 2 + fwd
	var ko := e * 2 + 1 - fwd
	if k >= e_road.size() or e_road[k] <= 0.0:
		if k < e_clear.size() and e_clear[k] > 0.0 and e_clear[ko] > 0.0 and e_one[e] >= 0:
			return (e_clear[k] - e_clear[ko]) * 0.5
		return 1.75 + 3.1 * lane + maxf(extra, 0.0)
	var road := e_road[k]
	var kind: String = e_kind[k]
	if extra > 0.0 and kind == "bike":
		return road - 1.15
	if extra < 0.0 and kind == "bus":
		return road - 1.95
	if k < e_clear.size() and e_clear[k] > 0.0 and e_clear[ko] > 0.0:
		# the clear road between the two kerbs' parked rows (or bus and bike lanes) is shared out:
		# two-way, each way gets its half; one-way, the lane runs down the middle of it
		var r := e_clear[k]; var ro := e_clear[ko]
		var mid := (r - ro) * 0.5
		var med: float = e_med[k] if k < e_med.size() else -INF
		if med > -INF:
			mid = med       # (each way has its own side of the median)
			if e_one[e] >= 0:
				return (r + mid) * 0.5
		if e_one[e] >= 0:
			return mid
		var nl0 := e_lanes[e]
		var lw0 := (r - mid) / nl0
		var off0 := r - (nl0 - mini(lane, nl0 - 1) - 0.5) * lw0
		if r - mid < 2.0 * wide_hw + 0.2:
			# too narrow a half for this one (a truck on a side street): it keeps off the parked
			# row and straddles the line, as they do
			return minf((r + mid) * 0.5, r - wide_hw - 0.15)
		return clampf(off0, mid + wide_hw + 0.05, r - wide_hw - 0.15)
	var reserved := 3.75 if kind == "bus" else (2.12 if kind == "bike" else (2.45 if road >= 4.2 else 0.3))
	# the traffic lanes fill from that edge in towards the centre line; on a street too narrow
	# for a full lane each way the cars keep just right of the line (two pass with ~0.3 m spare)
	var inner := road - reserved
	var nl := e_lanes[e]
	var lw := clampf(inner / nl, 2.2, 3.3)
	var off := inner - (nl - mini(lane, nl - 1) - 0.5) * lw
	# a wide vehicle (a truck, a bus out of a bus lane) keeps its whole body off the kerb side
	off = maxf(1.08, minf(off, inner - wide_hw - 0.2))
	if k < e_park.size() and e_park[k] < INF:
		off = minf(off, e_park[k] - wide_hw - 0.2)    # and off the parked row streets.gd laid
	return off


# the kerbs: for every edge and direction, the distance from the centre line to the kerb on the
# right and what runs along it there (streets.gd's block faces: half-street, footway, _lane_kind)
# (a boulevard's is 10 m off. Farther is the far side of a square: cars kept 17 m off their street there, where the plazas are now)
const KERB_M := 11.5
func _kerbs(P: Dictionary) -> void:
	e_road.resize(e_a.size() * 2)
	e_road.fill(-1.0)
	e_kind.resize(e_a.size() * 2)
	e_kind.fill("")
	e_med.resize(e_a.size() * 2)
	e_med.fill(-INF)
	var w = get_parent().get_parent() if get_parent() else null
	var st = w.streets if w != null and "streets" in w else null
	if st == null or not st.has_method("_lane_kind"):
		print("TRAFFIC kerbs: no streets node (lanes from the centre line)")
		return
	var segs := {}
	for f in P.get("faces", []):
		var pts: Array = f["p"]
		var hw: Array = f["hw"]; var sw: Array = f["sw"]
		for i in pts.size() - 1:
			var a := Vector2(pts[i][0], pts[i][1]); var b := Vector2(pts[i + 1][0], pts[i + 1][1])
			var L := a.distance_to(b)
			if L < 3.0:
				continue
			var swi := float(sw[i]) if i < sw.size() else 0.0
			var hwi := float(hw[i]) if i < hw.size() else 0.0
			var t := (b - a) / L
			var nrm := Vector2(-t.y, t.x)
			var mid := (a + b) * 0.5
			if not st.on_footway(mid + nrm * swi * 0.5):
				nrm = -nrm
			var road := hwi - swi
			var kind: String = st._lane_kind(a, road) if road > 0.0 else ""
			var ka := a + nrm * swi; var kb := b + nrm * swi
			var item := [ka, kb, nrm, kind]
			var n2 := int(ceil(L / 20.0)) + 1
			for u in n2 + 1:
				var q := ka.lerp(kb, float(u) / n2)
				var key := Vector2i(floori(q.x / 30.0), floori(q.y / 30.0))
				if not segs.has(key):
					segs[key] = []
				segs[key].append(item)
	for it in st.more_kerbs():
		var n2 := int(ceil(it[0].distance_to(it[1]) / 20.0)) + 1
		for u in n2 + 1:
			var q: Vector2 = it[0].lerp(it[1], float(u) / n2)
			segs.get_or_add(Vector2i(floori(q.x / 30.0), floori(q.y / 30.0)), []).append(it)
	for e in e_a.size():
		var pa := node_pos[e_a[e]]; var pb := node_pos[e_b[e]]
		var m := (pa + pb) * 0.5
		var nl := 2
		for fwd in 2:
			var d := (pb - pa).normalized() if fwd == 1 else (pa - pb).normalized()
			var right := Vector2(d.y, -d.x)
			var best := INF; var bk := ""
			var key := Vector2i(floori(m.x / 30.0), floori(m.y / 30.0))
			for dx in [-1, 0, 1]:
				for dy in [-1, 0, 1]:
					for it in segs.get(key + Vector2i(dx, dy), []):
						var kn: Vector2 = it[2]
						if kn.dot(right) > -0.7:
							continue               # a kerb facing the other way (the far side)
						var dd := _seg_dist(m, it[0], it[1])
						var side: float = (it[0] - m).dot(right)
						if side > 0.5 and dd < best and dd < KERB_M:
							best = dd; bk = it[3]
			# (a plaza between here and the kerb: the road ends where it begins)
			# (looked at all along it: one can reach in at an end only, and cars drove over its corner there. It is the road's edge
			# where no kerb was found, too)
			for u: float in [0.1, 0.3, 0.5, 0.7, 0.9]:
				var gap := 3.0
				while gap < (best if best < INF else 8.0):
					if st.plan.in_plaza(pa.lerp(pb, u) + right * gap):
						best = gap
						bk = ""
					gap += 0.5
			if best < INF:
				e_road[e * 2 + fwd] = best
				e_med[e * 2 + fwd] = st.median_side(pa, pb, right)
				e_kind[e * 2 + fwd] = bk
				var reserved := 3.75 if bk == "bus" else (2.12 if bk == "bike" else (2.45 if best >= 4.2 else 0.3))
				nl = mini(nl, clampi(int(floor((best - reserved - maxf(0.0, e_med[e * 2 + fwd])) / 2.8)), 1, 2))
		e_lanes[e] = mini(e_lanes[e], nl)
	var found := 0
	for v in e_road:
		if v > 0.0: found += 1
	print("TRAFFIC kerbs found for %d of %d lane sides" % [found, e_road.size()])


# the curve through a junction from p (a point and its way) to q, at u (0..1): its point, heading
static func _arc(p: Array, q: Array, u: float) -> Array:
	u = clampf(u, 0.0, 1.0)
	# (it leaves the turn already lined up with its new lane: the far end's handle is the longer)
	var k: float = p[0].distance_to(q[0])
	var p0: Vector2 = p[0]; var p1: Vector2 = p[0] + p[1] * k * 0.35
	var p2: Vector2 = q[0] - q[1] * k * 0.75; var p3: Vector2 = q[0]
	var w := 1.0 - u
	var pt := p0 * w * w * w + p1 * 3.0 * w * w * u + p2 * 3.0 * w * u * u + p3 * u * u * u
	var dv := (p1 - p0) * 3.0 * w * w + (p2 - p1) * 6.0 * w * u + (p3 - p2) * 3.0 * u * u
	if dv.length_squared() < 1e-8:
		dv = q[1]
	return [pt, atan2(dv.y, dv.x)]


func _group(node: int, e: int) -> int:
	var h := _heading_out(node, e)
	return 1 if fposmod(h + PI * 0.25, PI) >= PI * 0.5 else 0


static func fleet_paint(r: RandomNumberGenerator) -> Color:
	var x := r.randf()
	for f in FLEET:
		x -= float(f[1])
		if x <= 0.0:
			return f[0]
	return FLEET[0][0]


var _parked: Array = []             # [centre, unit heading, half length, half width, ...]
var _parked_read := false
var e_park := PackedFloat32Array()  # per edge and side: how far out the parked row's inner flank runs, or INF


func _read_parked() -> void:
	if _parked_read:
		return
	_parked_read = true
	var t0 := Time.get_ticks_msec()
	var w = get_parent().get_parent() if get_parent() else null
	if w != null and "streets" in w and w.streets != null and "xf" in w.streets:
		# (from streets.gd's own list of what it put where: the drawn batches share meshes and materials)
		for kind in w.streets.LIFE_CARS:
			var mesh: Mesh = preload("res://life_meshes.gd").mesh(kind)
			var bb := mesh.get_aabb() if mesh != null else AABB(Vector3(-1, 0, -2.4), Vector3(2, 1.5, 4.8))
			var by_cell: Dictionary = w.streets.xf.get(kind, {})
			for cell in by_cell:
				for it in by_cell[cell]:
					var x: Transform3D = it[0]
					var fwd := x.basis * Vector3(0, 0, -1)
					_parked.append([Vector2(x.origin.x, -x.origin.z), Vector2(fwd.x, -fwd.z).normalized(), bb.size.z * 0.5, bb.size.x * 0.5 - 0.1, "parked", null, 0, false])
			# (and those that park here once the town gets this far: edge_roads.gd)
			for it in w.streets.edge.cars() + w.streets.more_cars():
				if it[0] == kind:
					var fwd: Vector3 = it[1].basis * Vector3(0, 0, -1)
					_parked.append([Vector2(it[1].origin.x, -it[1].origin.z), Vector2(fwd.x, -fwd.z).normalized(), bb.size.z * 0.5, bb.size.x * 0.5 - 0.1, "parked", null, 0, false])


	e_park.resize(e_a.size() * 2)
	e_park.fill(INF)
	var eg := {}
	for e in e_a.size():
		var pa := node_pos[e_a[e]]; var pb := node_pos[e_b[e]]
		var nn := int(ceil(e_len[e] / 20.0)) + 1
		for u in nn + 1:
			var q := pa.lerp(pb, float(u) / nn)
			var key := Vector2i(floori(q.x / 30.0), floori(q.y / 30.0))
			if not eg.has(key):
				eg[key] = []
			if not eg[key].has(e):
				eg[key].append(e)
	for q in _parked:
		var p: Vector2 = q[0]
		var key := Vector2i(floori(p.x / 30.0), floori(p.y / 30.0))
		var best := INF; var be := -1
		for dx in [-1, 0, 1]:
			for dy in [-1, 0, 1]:
				for e in eg.get(key + Vector2i(dx, dy), []):
					var pa := node_pos[e_a[e]]; var pb := node_pos[e_b[e]]
					var d := (pb - pa) / e_len[e]
					if absf(d.dot(q[1])) < 0.9:
						continue               # parked across this street, not along it
					var dd := _seg_dist(p, pa, pb)
					if dd < best:
						best = dd; be = e
		if be < 0 or best > 14.0:
			continue
		var pa := node_pos[e_a[be]]; var pb := node_pos[e_b[be]]
		var d := (pb - pa) / e_len[be]
		var right := Vector2(d.y, -d.x)
		var side := (p - pa).dot(right)
		var k := be * 2 + (1 if side > 0.0 else 0)
		if absf(side) - float(q[3]) - 0.1 < 1.3:
			q[7] = true                # out in the carriageway, where nothing could pass it
			continue
		e_park[k] = minf(e_park[k], absf(side) - float(q[3]) - 0.1)
	_settle_ways()
	print("TRAFFIC %d parked cars" % _parked.size())
	print("TRAFFIC parked rows, ways and stop lines settled in %d ms" % (Time.get_ticks_msec() - t0))


# each street's clear road (kerb to kerb, less its parked rows, bus and bike lanes) decides its
# lanes: room for two cars side by side (~5 m) and it runs both ways, split down the middle;
# less, and it is one-way, as a city's narrow side streets are, alternating street by street
# (like Manhattan's: neighbouring parallel streets run opposite ways)
var e_clear := PackedFloat32Array()
# the stop line at each end of each street (e*2: at e_a, e*2+1: at e_b), metres back from the
# junction's centre: where streets.gd painted it, 3.7 m behind its zebra; else just past the
# crossing street's kerb
var e_sb := PackedFloat32Array()
func _sb(e: int, at_b: bool) -> float:
	var k := e * 2 + (1 if at_b else 0)
	return e_sb[k] if k < e_sb.size() else STOP_BACK
var e_one := PackedInt32Array()

func _stop_lines() -> void:
	e_sb.resize(e_a.size() * 2)
	e_sb.fill(STOP_BACK)
	var w = get_parent().get_parent() if get_parent() else null
	var cr: Array = w.streets.stop_walks() if w != null and "streets" in w and w.streets != null and w.streets.has_method("stop_walks") else []
	# Both plans paint a stop bar 3.7 m back from each complete
	# crossing. Raw grid lines are half crossings and may be rejected.
	var cg := {}
	for c in cr:
		var key := Vector2i(floori(c[0].x / 30.0), floori(c[0].y / 30.0))
		if not cg.has(key):
			cg[key] = []
		cg[key].append(c)
	var painted := 0
	for e in e_a.size():
		for at_b in [false, true]:
			var nd: int = e_b[e] if at_b else e_a[e]
			if node_edges[nd].size() < 3:
				continue                   # a bend, not a junction
			var np := node_pos[nd]
			var other := node_pos[e_a[e]] if at_b else node_pos[e_b[e]]
			var d := (other - np) / e_len[e]
			var best := INF
			var key := Vector2i(floori(np.x / 30.0), floori(np.y / 30.0))
			for dx in [-1, 0, 1]:
				for dy in [-1, 0, 1]:
					for c in cg.get(key + Vector2i(dx, dy), []):
						var v: Vector2 = c[0] - np
						var along := v.dot(d)
						if absf(Vector2(d.y, -d.x).dot(v)) < 6.0 and along > 2.0 and along < 25.0 and absf(d.dot(c[1])) < 0.5:
							best = minf(best, along + 3.7)
			var sb := best
			if best == INF:
				# no zebra: just past the widest crossing street's kerb
				sb = STOP_BACK
				for o in node_edges[nd]:
					if o != e and o * 2 + 1 < e_road.size():
						sb = maxf(sb, maxf(e_road[o * 2], e_road[o * 2 + 1]) + 1.5)
			else:
				painted += 1
			# where two streets part at a narrow angle, back to where there is room for both side by side
			for o in node_edges[nd]:
				var turn := absf(wrapf(_heading_out(nd, o) - d.angle(), -PI, PI))
				if o != e and turn < 1.0:
					sb = maxf(sb, minf(6.0 / (2.0 * sin(maxf(turn, 0.1) * 0.5)), 22.0))
			e_sb[e * 2 + (1 if at_b else 0)] = minf(sb, e_len[e] * 0.4)
	print("TRAFFIC stop lines: %d at painted lines, the rest past the kerb" % painted)
	_clear_corners()


# no parking in a junction or ahead of its stop line (as the law has it: clear of crosswalks and
# intersections): a car streets.gd parked there is taken away (hidden, and out of the check)
func _clear_corners() -> void:
	var w = get_parent().get_parent() if get_parent() else null
	if w == null or not "streets" in w or w.streets == null:
		return
	var ng := {}
	for nd in node_pos.size():
		if node_edges[nd].size() < 2:
			continue
		if node_edges[nd].size() == 2:
			# a bend (the lanes swing across it): a corner too, unless the street runs straight on
			var e0: int = node_edges[nd][0]; var e1: int = node_edges[nd][1]
			if cos(_heading_out(nd, e0) - _heading_out(nd, e1)) < -0.996:
				continue
		var r := 6.0 if node_edges[nd].size() == 2 else 0.0
		for e in node_edges[nd]:
			r = maxf(r, _sb(e, e_b[e] == nd))
		var key := Vector2i(floori(node_pos[nd].x / 30.0), floori(node_pos[nd].y / 30.0))
		if not ng.has(key):
			ng[key] = []
		ng[key].append([node_pos[nd], r, nd])
	# (and any left standing out in the carriageway, where no car could get by)
	var gone := 0
	var keep := []
	for q in _parked:
		if q[7] or _in_mouth(ng, q[0], float(q[2])):
			# (streets lays none there now: counted as a warning only; kept, drawn and checked)
			gone += 1
			keep.append(q)
		else:
			keep.append(q)
	_parked = keep
	print("TRAFFIC WARNING %d parked cars in junction mouths or the carriageway (streets should lay none there)" % gone)


# is a car of half length hl at p inside a junction's stop-line ring and on one of its streets
# (not over on the footway side of a wide junction)?
func _in_mouth(ng: Dictionary, p: Vector2, hl: float) -> bool:
	var key := Vector2i(floori(p.x / 30.0), floori(p.y / 30.0))
	for dx in [-1, 0, 1]:
		for dy in [-1, 0, 1]:
			for it in ng.get(key + Vector2i(dx, dy), []):
				var np: Vector2 = it[0]
				if p.distance_to(np) >= it[1] + hl:
					continue
				for e in node_edges[it[2]]:
					var o := node_pos[e_a[e]] if e_b[e] == it[2] else node_pos[e_b[e]]
					var d := (o - np).normalized()
					var v := p - np
					if v.dot(d) > 0.0 and v.dot(d) < _sb(e, e_b[e] == it[2]) + hl and absf(Vector2(d.y, -d.x).dot(v)) < 9.0:
						return true
	return false


# can a car arrive at this junction by some street and find no other to leave by?
func _trapped(nd: int) -> bool:
	if node_edges[nd].size() < 2:
		return false
	var ins := 0; var outs := 0; var both := 0
	for o in node_edges[nd]:
		var out_ok := e_one[o] < 0 or e_one[o] == (1 if e_a[o] == nd else 0)
		var in_ok := e_one[o] < 0 or not out_ok
		if out_ok and in_ok:
			both += 1
		elif out_ok:
			outs += 1
		else:
			ins += 1
	return (ins + both > 0) and (outs + both == 0 or (outs == 0 and both == 1))


static func _root(uf: PackedInt32Array, e: int) -> int:
	while uf[e] != e:
		uf[e] = uf[uf[e]]
		e = uf[e]
	return e


func _settle_ways() -> void:
	e_clear.resize(e_a.size() * 2)
	e_clear.fill(-1.0)
	e_one.resize(e_a.size())
	e_one.fill(-1)
	var ones := 0
	for e in e_a.size():
		for f in 2:
			var k := e * 2 + f
			if k >= e_road.size() or e_road[k] <= 0.0:
				if k < e_park.size() and e_park[k] < INF:
					e_clear[k] = maxf(e_park[k], 0.01)   # no kerb read, but a parked row there
				continue
			var kind: String = e_kind[k]
			var r := e_road[k] - (3.75 if kind == "bus" else (2.12 if kind == "bike" else 0.3))
			if e_park[k] < INF:
				r = minf(r, e_park[k])
			e_clear[k] = maxf(r, 0.01)
	# a street runs on through its straight joints as one: its lanes keep the narrowest clear road
	# along it, and it is one-way or two-way the whole length
	var uf := PackedInt32Array()
	uf.resize(e_a.size())
	for e in e_a.size():
		uf[e] = e
	for nd in node_pos.size():
		if node_edges[nd].size() == 2:
			var e0: int = node_edges[nd][0]; var e1: int = node_edges[nd][1]
			if cos(_heading_out(nd, e0) - _heading_out(nd, e1)) < -0.996:
				var r0 := _root(uf, e0); var r1 := _root(uf, e1)
				if r0 != r1:
					uf[r1] = r0
	var cr := {}; var cl := {}
	var rk := PackedInt32Array(); rk.resize(e_a.size() * 2)   # per edge: its right, its left side
	for e in e_a.size():
		var d := (node_pos[e_b[e]] - node_pos[e_a[e]]).normalized()
		var cd := d if (d.y > 0.0 or (d.y == 0.0 and d.x > 0.0)) else -d
		var kr := e * 2 + (1 if d.dot(cd) > 0.0 else 0)
		var kl := e * 2 + 1 - (kr - e * 2)
		rk[e * 2] = kr; rk[e * 2 + 1] = kl
		var r := _root(uf, e)
		if e_clear[kr] > 0.0:
			cr[r] = minf(cr.get(r, INF), e_clear[kr])
		if e_clear[kl] > 0.0:
			cl[r] = minf(cl.get(r, INF), e_clear[kl])
	# a street that ends in a dead end runs both ways (what comes in has to come out)
	var dead := {}
	for e in e_a.size():
		if node_edges[e_a[e]].size() == 1 or node_edges[e_b[e]].size() == 1:
			dead[_root(uf, e)] = true
	var way_of := {}
	for e in e_a.size():
		var r := _root(uf, e)
		if not cr.has(r) or not cl.has(r):
			continue
		if e_med[e * 2] > -INF and e_med[e * 2 + 1] > -INF:
			# (beside a median a lane has the room there is there: it cannot give way to the other side)
			e_lanes[e] = mini(e_lanes[e], clampi(int(floor(minf(e_clear[e * 2] - e_med[e * 2], e_clear[e * 2 + 1] - e_med[e * 2 + 1]) / 2.4)), 1, 2))
			continue
		e_clear[rk[e * 2]] = cr[r]
		e_clear[rk[e * 2 + 1]] = cl[r]
		var wd: float = cr[r] + cl[r]
		if wd >= 5.0 or dead.has(r):
			e_lanes[e] = mini(e_lanes[e], clampi(int(floor(wd * 0.5 / 2.7)), 1, 2))
			continue
		e_lanes[e] = 1
		var pa := node_pos[e_a[e]]; var pb := node_pos[e_b[e]]
		var d := (pb - pa).normalized()
		if not way_of.has(r):
			# alternating street by street, as neighbouring parallel streets run opposite ways
			var cd := d if (d.y > 0.0 or (d.y == 0.0 and d.x > 0.0)) else -d
			var nrm := Vector2(-cd.y, cd.x)
			var band := int(floor(((pa + pb) * 0.5).dot(nrm) / 90.0))
			way_of[r] = cd if band % 2 == 0 else -cd
		e_one[e] = 1 if d.dot(way_of[r]) > 0.0 else 0
		ones += 1
	# no junction a car can drive into and not out of: where every street at a junction is a
	# one-way coming in, the one that turns least from the others runs out instead
	var flips := 0
	var opened := 0
	for it in 80:
		var changed := false
		for nd in node_pos.size():
			if not _trapped(nd):
				continue
			# turn an incoming one-way round; past a few rounds (they can chase each other round
			# a block), open it both ways instead, which always settles
			for k in node_edges[nd].size():
				var o: int = node_edges[nd][(k + nd + it) % node_edges[nd].size()]
				if e_one[o] >= 0 and e_one[o] != (1 if e_a[o] == nd else 0):
					if it < 8:
						e_one[o] = 1 if e_a[o] == nd else 0
						flips += 1
					else:
						e_one[o] = -1
						e_lanes[o] = 1
						opened += 1
						ones -= 1
					changed = true
					break
		if not changed:
			break
	_stop_lines()
	print("TRAFFIC %d one-way streets turned round, %d opened both ways, so no junction is a trap" % [flips, opened])
	print("TRAFFIC %d of %d streets one-way (too narrow between their parked rows for two)" % [ones, e_a.size()])


static func _sat(a: Array, b: Array) -> bool:
	# two oriented rectangles [centre, unit dir, half length, half width]: separated on an axis?
	var axes := [a[1], Vector2(-a[1].y, a[1].x), b[1], Vector2(-b[1].y, b[1].x)]
	var d: Vector2 = b[0] - a[0]
	for ax: Vector2 in axes:
		var ra: float = a[2] * absf(ax.dot(a[1])) + a[3] * absf(ax.dot(Vector2(-a[1].y, a[1].x)))
		var rb: float = b[2] * absf(ax.dot(b[1])) + b[3] * absf(ax.dot(Vector2(-b[1].y, b[1].x)))
		if absf(d.dot(ax)) > ra + rb:
			return false
	return true

