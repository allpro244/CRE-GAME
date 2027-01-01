# WHAT KIND OF STREET EACH STREET IS, and the ground no street uses. Drawing only: read from the payload, nothing goes back.
#
# The generator hands over a centre line a block, often once from each side, and a face a block. Here the lines that run on
# into each other become one street, and the whole street gets one character: a planted median, a bus lane or a bike lane
# down one side, or two parked rows. (It was drawn by lot for every block face, so a red lane came and went by the block.)
# streets.gd paints it, traffic.gd keeps its cars off the median and the lanes (face(): both read the same answer).
#
# What asphalt is left over, off every carriageway (round a square, where two grids meet), is a pedestrian plaza.
extends RefCounted

const CELL := 24.0
const AVENUE := 17.0             # metres of right of way from which a street is an avenue (6 lots in 10 front a 12 to 15 m street)
const WIDE_AVENUE := 19.5        # from here a 12 m carriageway: a narrow median or a bus lane fits beside the parked rows
const BOULEVARD := 26.0
const MEDIAN := 0.6              # half a narrow median's width, and half a boulevard's
const BOULEVARD_MEDIAN := 1.25
const ROUND_PARK := 30.0         # metres round a park in which the ground is looked at whole
const PLAZA_M2 := 60.0           # leftover ground smaller than this stays asphalt

var S                            # streets.gd
var pieces: Array = []           # {a, b, w, mk, half, street, sgn, med, road, lanes}: each stretch of street once
var streets: Array = []          # {w, len, kind, side}: a whole street
var plazas: Array = []           # {ring, area, centre}
var spare: Array = []            # and ground like it that is too small for one, as rings (photo_streets.gd paints it off)
var ways_from := {}              # junction -> how many ways cars go on from it (photo_streets.gd)
var _at := {}                    # cell -> pieces near it
var _faces := {}                 # a face segment's start -> {kind, med, piece, side}
var _plaza_at := {}
var net                          # traffic.gd: the streets as the cars will know them, joined at their junctions
var _junctions := {}


func _init(streets_node) -> void:
	S = streets_node


func plan() -> void:
	_thin_out()
	_pieces()
	_centre()
	_chain()
	_characters()
	_file_faces()
	net = load("res://traffic.gd").new()
	net.network(S.P)
	for i in net.node_pos.size():
		var es: Array = net.node_edges[i]
		if es.is_empty() or es.size() == 2 and cos(net._heading_out(i, es[0]) - net._heading_out(i, es[1])) < -0.97: continue
		var c := Vector2i((net.node_pos[i] / 20.0).floor())
		if not _junctions.has(c): _junctions[c] = []
		_junctions[c].append(net.node_pos[i])
		ways_from[net.node_pos[i]] = es.size()


# life.gd builds the traffic on it
func take_network():
	var n = net
	net = null
	return n


# do the cars' own lines run down the middle of a-b? (where they lie askew to it a median would stand in a lane)
func lies_true(a: Vector2, b: Vector2) -> bool:
	var t := (b - a).normalized()
	var L := a.distance_to(b)
	var found := false
	for e in net.e_a.size():
		var pa: Vector2 = net.node_pos[net.e_a[e]] - a; var pb: Vector2 = net.node_pos[net.e_b[e]] - a
		var s0 := pa.dot(t); var s1 := pb.dot(t)
		if maxf(s0, s1) < 1.0 or minf(s0, s1) > L - 1.0 or absf(s1 - s0) < 3.0: continue
		var y0 := pa.cross(t); var y1 := pb.cross(t)
		if minf(absf(y0), absf(y1)) > 5.0 or absf(y1 - y0) > absf(s1 - s0) * 0.3: continue
		found = true
		for s in [clampf(s0, 0.0, L), clampf(s1, 0.0, L)]:
			if absf(lerpf(y0, y1, (s - s0) / (s1 - s0))) > 0.5: return false
	return found


# Do the cars keep far enough off this kerb (a to b, n the way out over the road) for a row to park at it and two ways to pass still?
# The line between the two ways is not always the middle of the asphalt.
const ROW_TO_LINE := 3.7         # metres: 2.2 of a parked row, 1.5 to the line
const WAYS := 7.6                # and to the far kerb: the row, 5 m for two ways, 0.4 of gutter
func room_beside(a: Vector2, b: Vector2, n: Vector2) -> bool:
	var found := 0
	for u: float in [0.2, 0.5, 0.8]:
		var at := a.lerp(b, u)
		for d: float in [WAYS - 0.6, WAYS - 0.1]:
			if S.on_footway(at + n * d): return false
		for l in _lines_at(at):
			if absf((l[1] - l[0]).normalized().dot(n)) > 0.2: continue
			var hit := Geometry2D.get_closest_point_to_segment(at, l[0], l[1])
			var off := (hit - at).dot(n)
			if off < -1.0 or off > 9.0 or absf((hit - at).cross(n)) > 1.0: continue
			if off < ROW_TO_LINE: return false
			found += 1
	return found > 0


# the lines the cars follow within 30 m of q and a little more
var _lines := {}                 # 30 m cell -> [[a, b]]
func _lines_at(q: Vector2) -> Array:
	if _lines.is_empty():
		_lines[Vector2i(1 << 20, 0)] = []
		for e in net.e_a.size():
			var a: Vector2 = net.node_pos[net.e_a[e]]; var b: Vector2 = net.node_pos[net.e_b[e]]
			var cells := {}
			var k := ceili(a.distance_to(b) / 15.0) + 1
			for i in k + 1: cells[Vector2i((a.lerp(b, float(i) / k) / 30.0).floor())] = true
			for c in cells:
				if not _lines.has(c): _lines[c] = []
				_lines[c].append([a, b])
	var out := []
	var c := Vector2i((q / 30.0).floor())
	for x in range(c.x - 1, c.x + 2):
		for y in range(c.y - 1, c.y + 2): out.append_array(_lines.get(Vector2i(x, y), []))
	return out


# is q on a link of a few metres between two streets? The lanes shift over along it, and no median may stand there.
func on_link(q: Vector2) -> bool:
	for l in _lines_at(q):
		if l[0].distance_to(l[1]) < 20.0 and q.distance_to(Geometry2D.get_closest_point_to_segment(q, l[0], l[1])) < 2.0: return true
	return false


func near_junction(q: Vector2, r: float) -> bool:
	var c := Vector2i((q / 20.0).floor())
	for x in range(c.x - 1, c.x + 2):
		for y in range(c.y - 1, c.y + 2):
			for j: Vector2 in _junctions.get(Vector2i(x, y), []):
				if j.distance_to(q) < r: return true
	return false


func summary() -> String:
	var km := {}
	var green := 0.0
	for p in pieces:
		var k: String = streets[p.street].kind
		km[k] = km.get(k, 0.0) + p.a.distance_to(p.b) / 1000.0
	for m in S.medians: green += m[0].distance_to(m[1])
	var m2 := 0.0
	for pl in plazas: m2 += pl.area
	return "%d streets, km by kind %s; medians %d (%.0f m); plazas %d (%.0f m2)" % [streets.size(), JSON.stringify(km), S.medians.size(), green, plazas.size(), m2]


# ------------------------------------------------------------------ where the town thins out

const THIN_OWN := 0.6            # a block is open land where this much of its lots stands empty
const THIN_ROUND := 0.45         # and this much of all lots within THIN_M (an empty block downtown is a building site)
const THIN_M := 170.0
var thin := {}                   # block -> true: open land, as the town was when it opened
var _lots := {}                  # 60 m cell -> [[middle, block]]
var _open := {}                  # 170 m cell -> [[middle, m2, empty m2]] a block

func _thin_out() -> void:
	var all := {}
	for q in S.P.get("parcels", []):
		var r: PackedVector2Array = S.W._ring2(q["ring"])
		if r.size() < 3: continue
		var c: Vector2 = S.W._centroid(r)
		var m2: float = S.W._area(r)
		var b := str(q["block"])
		if not all.has(b): all[b] = [Vector2.ZERO, 0.0, 0.0]
		all[b][0] += c * m2
		all[b][1] += m2
		if str(q["cls"]) == "land": all[b][2] += m2
		var k := Vector2i((c / 60.0).floor())
		if not _lots.has(k): _lots[k] = []
		_lots[k].append([c, b])
	for b in all:
		all[b][0] /= maxf(1.0, all[b][1])
		var k := Vector2i((all[b][0] / THIN_M).floor())
		if not _open.has(k): _open[k] = []
		_open[k].append(all[b])
	for b in all:
		if all[b][2] >= all[b][1] * THIN_OWN and openness(all[b][0]) >= THIN_ROUND: thin[b] = true


# how much of the lots round here stands empty, 0 to 1
func openness(q: Vector2) -> float:
	var c := Vector2i((q / THIN_M).floor())
	var m2 := 0.0; var bare := 0.0
	for x in range(c.x - 1, c.x + 2):
		for y in range(c.y - 1, c.y + 2):
			for b in _open.get(Vector2i(x, y), []):
				if b[0].distance_to(q) < THIN_M:
					m2 += b[1]; bare += b[2]
	return bare / m2 if m2 > 0.0 else 0.0


# is the block this stands on open land?
func thin_at(q: Vector2) -> bool:
	if thin.is_empty(): return false
	var c := Vector2i((q / 60.0).floor())
	var bd := 90.0; var b := ""
	for x in range(c.x - 1, c.x + 2):
		for y in range(c.y - 1, c.y + 2):
			for l in _lots.get(Vector2i(x, y), []):
				var d: float = l[0].distance_to(q)
				if d < bd:
					bd = d; b = l[1]
	return thin.has(b)


# ------------------------------------------------------------------ one street out of its blocks' lines

func _pieces() -> void:
	var lines := []
	for mk in 3:
		var key := "centerline%d" % mk
		var ls: Array = S.P["lines"].get(key, [])
		var ws: Array = S.P.get("linew", {}).get(key, [])
		for i in ls.size():
			var w: float = float(ws[i]) if i < ws.size() else 8.0 + 6.0 * mk
			var l: PackedVector2Array = S._line(ls[i])
			for j in l.size() - 1:
				lines.append([l[j], l[j + 1], w, mk])
	# the wide and the long ones first; of any later one only what is not covered yet
	lines.sort_custom(func(x, y): return x[3] > y[3] if x[3] != y[3] else x[0].distance_squared_to(x[1]) > y[0].distance_squared_to(y[1]))
	for l in lines:
		var a: Vector2 = l[0]; var b: Vector2 = l[1]
		var L := a.distance_to(b)
		if L < 4.0:
			continue
		var t := (b - a) / L
		var n := maxi(1, ceili(L / 3.0))
		var from := -1
		for k in n + 1:
			var covered := k == n or near(a + t * L * (k + 0.5) / n, t, 3.0) != null
			if not covered and from < 0:
				from = k
			elif covered and from >= 0:
				if (k - from) * L / n >= 6.0:
					_add(a + t * L * from / n, a + t * L * k / n, l[2], l[3])
				from = -1


func _add(a: Vector2, b: Vector2, w: float, mk: int) -> void:
	var p := {"a": a, "b": b, "w": w, "mk": mk, "half": S._paved_half(w), "street": -1, "sgn": 1.0, "med": 0.0, "road": [INF, INF], "open": INF, "thin": false, "lanes": ["", ""], "id": pieces.size()}
	pieces.append(p)
	var n := ceili(a.distance_to(b) / (CELL * 0.5))
	for k in n + 1:
		var c := Vector2i((a.lerp(b, float(k) / n) / CELL).floor())
		if not _at.has(c): _at[c] = []
		if not _at[c].has(p): _at[c].append(p)


# the stretch of street whose middle runs within r of q, along t (INF, INF: either way it lies)
func near(q: Vector2, t: Vector2, r: float):
	var best = null
	var bd := r
	var c := Vector2i((q / CELL).floor())
	for x in range(c.x - 1, c.x + 2):
		for y in range(c.y - 1, c.y + 2):
			for p in _at.get(Vector2i(x, y), []):
				if t != Vector2.INF and absf((p.b - p.a).normalized().dot(t)) < 0.94:
					continue
				var d := q.distance_to(Geometry2D.get_closest_point_to_segment(q, p.a, p.b))
				if d < bd:
					bd = d; best = p
	return best


# The two blocks of a street can disagree by a metre or two about where its middle is. A marked street's is where the kerbs say.
func _centre() -> void:
	for p in pieces:
		if p.w < 14.0: continue
		var t: Vector2 = (p.b - p.a).normalized()
		var n := t.orthogonal()
		var room := [INF, INF]
		for f: float in [0.3, 0.5, 0.7]:
			var q: Vector2 = p.a.lerp(p.b, f)
			for s in 2:
				var d: float = maxf(1.0, p.half - 2.5)
				while d < p.half + 3.5:
					if S.on_footway(q + n * d * (1.0 if s == 0 else -1.0)):
						room[s] = minf(room[s], d)
						break
					d += 0.4
		if room[0] == INF or room[1] == INF: continue
		var off: Vector2 = n * (room[0] - room[1]) * 0.5
		p.a += off; p.b += off
		p.open = (room[0] + room[1]) * 0.5


func _chain() -> void:
	var ends := {}                 # 12 m cell -> [[piece, 0 at a or 1 at b]]
	for p in pieces:
		for e in 2:
			var c := Vector2i(((p.a if e == 0 else p.b) / 12.0).floor())
			if not ends.has(c): ends[c] = []
			ends[c].append([p, e])
	var next := {}                 # id * 2 + end -> [the piece that runs on from there, its end]
	var out := func(p, e: int) -> Vector2: return ((p.a - p.b) if e == 0 else (p.b - p.a)).normalized()
	for p in pieces:
		for e in 2:
			var at: Vector2 = p.a if e == 0 else p.b
			var d: Vector2 = out.call(p, e)
			var best = null
			var bs := 0.94
			var c := Vector2i((at / 12.0).floor())
			for x in range(c.x - 1, c.x + 2):
				for y in range(c.y - 1, c.y + 2):
					for o in ends.get(Vector2i(x, y), []):
						if o[0].id == p.id or absf(o[0].w - p.w) > 4.0:
							continue
						var to: Vector2 = (o[0].a if o[1] == 0 else o[0].b) - at
						if to.length() > 12.0 or absf(to.cross(d)) > 4.0:
							continue
						var s: float = d.dot(-out.call(o[0], o[1])) - to.length() * 0.002
						if s > bs:
							bs = s; best = o
			if best != null:
				next[p.id * 2 + e] = best
	for p in pieces:
		if p.street >= 0:
			continue
		var st := {"w": p.w, "len": 0.0, "kind": "", "side": 1.0}      # (side: along which kerb its bus or bike lane runs; one for all, the cars find more ways round so)
		var todo := [[p, 1.0]]
		p.street = streets.size()
		while not todo.is_empty():
			var it: Array = todo.pop_back()
			var q = it[0]
			q.sgn = it[1]
			st.len += q.a.distance_to(q.b)
			st.w = maxf(st.w, q.w)
			for e in 2:
				var o = next.get(q.id * 2 + e)
				# (both ends must pick each other, or a fork would join two streets)
				if o == null or o[0].street >= 0:
					continue
				var back = next.get(o[0].id * 2 + o[1])
				if back == null or back[0].id != q.id:
					continue
				o[0].street = p.street
				todo.append([o[0], it[1] * (1.0 if e != o[1] else -1.0)])
		streets.append(st)


# Long streets first, so the characters are spread over the town and its longest avenue is always a green one.
func _characters() -> void:
	var by := range(streets.size())
	by.sort_custom(func(x, y): return streets[x].len > streets[y].len if streets[x].len != streets[y].len else x < y)
	var wide := 0
	var mid := 0
	for i in by:
		var s = streets[i]
		if s.w >= BOULEVARD:
			s.kind = "median"
		elif s.w >= WIDE_AVENUE:
			s.kind = ["median", "bus", "park", "bike", "bus"][wide % 5] if s.len >= 90.0 else "park"
			wide += 1
		elif s.w >= 14.0:
			s.kind = ["bike", "park", "park"][mid % 3] if s.len >= 90.0 else "park"
			mid += 1
		else:
			s.kind = "side"


# ------------------------------------------------------------------ what runs along each block face

static func _key(a: Vector2) -> Vector2i:
	return Vector2i((a * 20.0).round())


func _file_faces() -> void:
	var found := []
	var grown := {}
	for f in S.P.get("faces", []):
		var pts: PackedVector2Array = S._line(f["p"])
		for i in pts.size() - 1:
			if i >= f["hw"].size() or i >= f["sw"].size():
				break
			var a := pts[i]; var b := pts[i + 1]
			var sw := float(f["sw"][i]); var hw := float(f["hw"][i])
			if sw < 1.0 or a.distance_to(b) < 3.0:
				continue
			var t := (b - a).normalized()
			var n := t.orthogonal()
			var m := (a + b) * 0.5
			if not S.on_footway(m + n * sw * 0.5):
				n = -n
			var p = near(m + n * hw, t, 4.0)
			if p == null:
				continue
			# which side of the street it is on: right-hand traffic runs along it with the kerb on its right
			var side: float = signf(Vector2(n.y, -n.x).dot(p.b - p.a)) * p.sgn
			var s := 0 if side > 0.0 else 1
			p.road[s] = minf(p.road[s], hw - sw)
			if not grown.has(p.id): grown[p.id] = [0, 0]
			grown[p.id][int(thin_at(m - n * 8.0))] += 1
			found.append([a, p, side, hw - sw])
	for p in pieces:
		var st = streets[p.street]
		# (no bus lane or flower bed between two fields)
		p.thin = grown.has(p.id) and grown[p.id][0] == 0
		if p.thin: continue
		# a median only where the carriageway is wide enough on both sides of it
		if st.kind == "median" and maxf(p.road[0], p.road[1]) < INF and minf(p.open, minf(p.road[0], p.road[1])) >= 5.75:
			p.med = BOULEVARD_MEDIAN if minf(p.road[0], p.road[1]) >= 9.0 else MEDIAN
	for x in found:
		var p = x[1]
		var st = streets[p.street]
		var kind := ""
		if x[2] == st.side and not p.thin:
			if (st.kind == "bus" or (st.kind == "median" and st.w >= BOULEVARD)) and x[3] >= 5.7: kind = "bus"
			elif st.kind == "bike" and x[3] >= 4.4: kind = "bike"
		if kind != "": p.lanes[0 if x[2] > 0.0 else 1] = kind
		_faces[_key(x[0])] = {"kind": kind, "med": p.med, "piece": p, "side": x[2]}


# the face segment that starts at a: {kind, med, piece, side}, or null where it fronts no street line
func face(a: Vector2):
	return _faces.get(_key(a))


# is this stretch an avenue (a short wide stub between two junctions is not)?
func avenue(p: Dictionary) -> bool:
	return p.w >= AVENUE and not p.thin and streets[p.street].len >= 90.0


# How far the line between the two ways lies off the middle, along the left of a->b: a bus lane takes more than a parked row.
func shift(p: Dictionary) -> float:
	var st = streets[p.street]
	return (0.65 * st.side * p.sgn) if st.kind == "bus" and not p.thin and minf(p.road[0], p.road[1]) >= 5.7 else 0.0


# ------------------------------------------------------------------ the plazas

static func _box(r: PackedVector2Array) -> Rect2:
	var b := Rect2(r[0], Vector2.ZERO)
	for q in r: b = b.expand(q)
	return b


# polygons (counter-clockwise, no holes) less another; what comes back with a hole in it is cut in two through the hole
static func _less(polys: Array, by: PackedVector2Array, bb: Rect2) -> Array:
	var out := []
	for p: PackedVector2Array in polys:
		if not _box(p).intersects(bb):
			out.append(p)
			continue
		out.append_array(_whole(Geometry2D.clip_polygons(p, by)))
	return out


static func _whole(got: Array) -> Array:
	var outs := []
	var holes := []
	for g in got:
		if Geometry2D.is_polygon_clockwise(g): holes.append(g)
		else: outs.append(g)
	if holes.is_empty():
		return outs
	var h: PackedVector2Array = holes[0]
	var x := _box(h).get_center().x
	var cut := []
	for o in outs:
		var b := _box(o).grow(1.0)
		for half in [Rect2(b.position, Vector2(maxf(0.01, x - b.position.x), b.size.y)), Rect2(Vector2(x, b.position.y), Vector2(maxf(0.01, b.end.x - x), b.size.y))]:
			var r := PackedVector2Array([half.position, Vector2(half.end.x, half.position.y), half.end, Vector2(half.position.x, half.end.y)])
			var parts: Array = [o]
			for hh in holes:
				var turned: PackedVector2Array = hh.duplicate()
				turned.reverse()
				var np := []
				for q in parts:
					for qq in Geometry2D.intersect_polygons(q, r):
						if not Geometry2D.is_polygon_clockwise(qq):
							for z in Geometry2D.clip_polygons(qq, turned):
								if not Geometry2D.is_polygon_clockwise(z): np.append(z)
				parts = np
			cut.append_array(parts)
	return cut


# the ways round junction n, each as wide as a truck and a little more: from every street's right-hand lane into every other's
const TURN_M := 15.0
func _turns(n: int, half := 2.0) -> Array:
	var out := []
	var at: Vector2 = net.node_pos[n]
	for i: int in net.node_edges[n]:
		for j: int in net.node_edges[n]:
			if i == j: continue
			var u := Vector2.from_angle(net._heading_out(n, i)); var v := Vector2.from_angle(net._heading_out(n, j))
			if u.dot(v) < -0.97: continue
			var a := at + u * minf(TURN_M, net.e_len[i] * 0.5) - u.orthogonal() * 2.0      # (coming in, the lane is on the other side of the line)
			var b := at + v * minf(TURN_M, net.e_len[j] * 0.5) + v.orthogonal() * 2.0
			var way := PackedVector2Array()
			for k in 7: way.append(net._arc([a, -u], [b, v], k / 6.0)[0])
			for ring in Geometry2D.offset_polyline(way, half):
				if not Geometry2D.is_polygon_clockwise(ring): out.append(ring)
	return out


# is q where a car turning at a junction near by would pass, a bus's tail included?
var _swept := {}                 # junction -> its _turns
func swept(q: Vector2) -> bool:
	var c := Vector2i((q / 20.0).floor())
	for x in range(c.x - 1, c.x + 2):
		for y in range(c.y - 1, c.y + 2):
			for j: Vector2 in _junctions.get(Vector2i(x, y), []):
				if j.distance_to(q) > TURN_M + 3.0: continue
				if not _swept.has(j): _swept[j] = _turns(net.node_pos.find(j), 2.7)
				for ring in _swept[j]:
					if Geometry2D.is_point_in_polygon(q, ring): return true
	return false


func find_plazas() -> void:
	var solid := {}                # 60 m cell -> outer rings of blocks, parks and alleys
	var n_solid := [0]
	var put := func(r: PackedVector2Array) -> void:
		var b := _box(r)
		n_solid[0] += 1
		var it := [r, b, n_solid[0]]
		for x in range(floori(b.position.x / 60.0), floori(b.end.x / 60.0) + 1):
			for y in range(floori(b.position.y / 60.0), floori(b.end.y / 60.0) + 1):
				if not solid.has(Vector2i(x, y)): solid[Vector2i(x, y)] = []
				solid[Vector2i(x, y)].append(it)
	for kind in ["sidewalk", "block", "park", "alley", "median", "stream", "pond", "water"]:
		for poly in S.P["ground"].get(kind, []):
			put.call(S.W._ccw(S.W._ring2(poly["r"][0])))
	var ways := {}
	var way := func(p) -> Array:            # the carriageway of a stretch of street and a little more, as a ring and its box
		if not ways.has(p.id):
			var half: float = p.half
			for r in p.road: if r < INF: half = clampf(r, half, half * 1.3)
			var t: Vector2 = (p.b - p.a).normalized() * half
			var n := t.orthogonal() * (half + 0.5) / half
			var ring: PackedVector2Array = S.W._ccw(PackedVector2Array([p.a - t - n, p.b + t - n, p.b + t + n, p.a - t + n]))
			ways[p.id] = [ring, _box(ring)]
		return ways[p.id]
	# and the way of whatever drives: the street ends run on to the next junction over ground no centre line crosses
	var drive := {}
	for e in net.e_a.size():
		var a: Vector2 = net.node_pos[net.e_a[e]]; var b: Vector2 = net.node_pos[net.e_b[e]]
		if a.distance_to(b) < 0.5: continue
		var t := (b - a).normalized() * 4.6
		var n := t.orthogonal() * (4.4 / 4.6)
		var ring: PackedVector2Array = S.W._ccw(PackedVector2Array([a - t - n * 0.5, a - n, b - n, b + t - n * 0.5, b + t + n * 0.5, b + n, a + n, a - t + n * 0.5]))
		var it := [ring, _box(ring), e]
		for x in range(floori(it[1].position.x / 60.0), floori(it[1].end.x / 60.0) + 1):
			for y in range(floori(it[1].position.y / 60.0), floori(it[1].end.y / 60.0) + 1):
				if not drive.has(Vector2i(x, y)): drive[Vector2i(x, y)] = []
				drive[Vector2i(x, y)].append(it)
	for c in _junctions:
		for j: Vector2 in _junctions[c]:
			var ring := PackedVector2Array()
			for k in 10: ring.append(j + Vector2.from_angle(k * TAU / 10.0) * 10.0)
			var it := [ring, _box(ring), -1 - n_solid[0]]
			n_solid[0] += 1
			for x in range(floori(it[1].position.x / 60.0), floori(it[1].end.x / 60.0) + 1):
				for y in range(floori(it[1].position.y / 60.0), floori(it[1].end.y / 60.0) + 1):
					if not drive.has(Vector2i(x, y)): drive[Vector2i(x, y)] = []
					drive[Vector2i(x, y)].append(it)
	var left := []
	# the pavement block by block, and the whole ground round each park (the pavement has gaps there: slivers of the town's
	# base showed between the pieces)
	var grounds := []
	for poly in S.P["ground"].get("pavement", []): grounds.append(S.W._ccw(S.W._ring2(poly["r"][0])))
	var town := PackedVector2Array()
	for poly in S.P["ground"].get("esplanade", []):
		if poly["r"].size() > 1: town = S.W._ccw(S.W._ring2(poly["r"][1]))
	if not town.is_empty():
		var inside: Array = Geometry2D.offset_polygon(town, -6.0)
		for poly in S.P["ground"].get("park", []):
			for g in Geometry2D.offset_polygon(S.W._ccw(S.W._ring2(poly["r"][0])), ROUND_PARK):
				for i in inside:
					for q in Geometry2D.intersect_polygons(g, i):
						if not Geometry2D.is_polygon_clockwise(q): grounds.append(q)
	for ring: PackedVector2Array in grounds:
		await S.W.breathe("plazas")
		var bb := _box(ring)
		var parts: Array = [ring]
		var seen := {}
		for x in range(floori(bb.position.x / CELL) - 1, floori(bb.end.x / CELL) + 2):
			for y in range(floori(bb.position.y / CELL) - 1, floori(bb.end.y / CELL) + 2):
				for p in _at.get(Vector2i(x, y), []):
					if seen.has(p.id) or parts.is_empty(): continue
					seen[p.id] = true
					var c: Array = way.call(p)
					if c[1].intersects(bb): parts = _less(parts, c[0], c[1])
		var driven := {}
		for x in range(floori(bb.position.x / 60.0), floori(bb.end.x / 60.0) + 1):
			for y in range(floori(bb.position.y / 60.0), floori(bb.end.y / 60.0) + 1):
				for it in drive.get(Vector2i(x, y), []):
					if parts.is_empty() or driven.has(it[2]): continue
					driven[it[2]] = true
					if it[1].intersects(bb): parts = _less(parts, it[0], it[1])
		var done := {}
		for x in range(floori(bb.position.x / 60.0), floori(bb.end.x / 60.0) + 1):
			for y in range(floori(bb.position.y / 60.0), floori(bb.end.y / 60.0) + 1):
				for it in solid.get(Vector2i(x, y), []):
					if parts.is_empty() or done.has(it[2]): continue
					done[it[2]] = true
					if it[1].intersects(bb): parts = _less(parts, it[0], it[1])
		for p in parts:
			if absf(S.W._area(p)) > 6.0 and not Geometry2D.offset_polygon(p, -0.6).is_empty():
				for g in Geometry2D.offset_polygon(p, 0.15): left.append(g)
	# the pieces of one square come from the blocks round it
	var boxes := left.map(func(p): return _box(p))
	var i := 0
	while i < left.size():
		var j := i + 1
		while j < left.size():
			if boxes[i].intersects(boxes[j]):
				var m := Geometry2D.merge_polygons(left[i], left[j])
				if m.size() == 1:
					left[i] = m[0]; boxes[i] = _box(m[0])
					left.remove_at(j); boxes.remove_at(j)
					j = i + 1      # (it reaches farther now)
					continue
			j += 1
		i += 1
	await S.W.breathe("plazas")
	# what the cars sweep as they turn is road too: they swing wide of a junction's middle and cut its corners
	var clear := []
	for p in left:
		var parts: Array = [p]
		var bb := _box(p).grow(TURN_M + 4.0)
		for n in net.node_pos.size():
			if net.node_edges[n].size() < 2 or not bb.has_point(net.node_pos[n]): continue
			for ring in _turns(n):
				if not parts.is_empty(): parts = _less(parts, ring, _box(ring))
		clear.append_array(parts)
	left = clear
	for p in left:
		for core in Geometry2D.offset_polygon(p, -2.35, Geometry2D.JOIN_ROUND):
			if Geometry2D.is_polygon_clockwise(core): continue
			for ring in Geometry2D.offset_polygon(core, 2.3, Geometry2D.JOIN_ROUND):
				var area := absf(S.W._area(ring))
				if area > 14.0 and area < PLAZA_M2 and not Geometry2D.is_polygon_clockwise(ring): spare.append(ring)
				if area < PLAZA_M2 or Geometry2D.is_polygon_clockwise(ring): continue
				var slim := PackedVector2Array()
				for q in ring: if slim.is_empty() or slim[-1].distance_to(q) > 0.25: slim.append(q)
				if slim.size() < 3: continue
				var it := {"ring": slim, "area": area, "centre": S.W._centroid(slim), "box": _box(slim)}
				plazas.append(it)
				var b: Rect2 = it.box
				for x in range(floori(b.position.x / 60.0), floori(b.end.x / 60.0) + 1):
					for y in range(floori(b.position.y / 60.0), floori(b.end.y / 60.0) + 1):
						if not _plaza_at.has(Vector2i(x, y)): _plaza_at[Vector2i(x, y)] = []
						_plaza_at[Vector2i(x, y)].append(it)


func in_plaza(q: Vector2) -> bool:
	for it in _plaza_at.get(Vector2i((q / 60.0).floor()), []):
		if it.box.has_point(q) and Geometry2D.is_point_in_polygon(q, it.ring): return true
	return false


# May nothing drive at q: a plaza, or a median? (loops.gd asks from its worker threads, once file_medians has run)
var _median_at := {}             # 30 m cell -> medians
func file_medians() -> void:
	for m in S.medians:
		var n := ceili(m[0].distance_to(m[1]) / 15.0) + 1
		for k in n + 1:
			var c := Vector2i((m[0].lerp(m[1], float(k) / n) / 30.0).floor())
			for x in range(c.x - 1, c.x + 2):
				for y in range(c.y - 1, c.y + 2):
					if not _median_at.has(Vector2i(x, y)): _median_at[Vector2i(x, y)] = []
					if not _median_at[Vector2i(x, y)].has(m): _median_at[Vector2i(x, y)].append(m)

func island(q: Vector2) -> bool:
	for m in _median_at.get(Vector2i((q / 30.0).floor()), []):
		if q.distance_to(Geometry2D.get_closest_point_to_segment(q, m[0], m[1])) < m[2]: return true
	return in_plaza(q)
