# THE ROADS AT THE EDGE OF TOWN. Drawing only: nothing of the game reads it.
#
# A street between open land (street_plan.gd `thin`) with no building along it is a country road: a gravel shoulder over its kerb, the
# meadow over its footway with a path trodden through, no crosswalks, signals, arrows, bollards, parked cars or bins, half the trees.
# Everything it does without is made all the same and kept here. Put up a building on a lot beside it, and the street and the junctions at
# its ends are given theirs: `built` is told of every building the game draws, a loaded game's as well.
extends RefCounted

const FRONT := 6.0          # metres past the street's own width: a lot that near fronts it
const JUNCTION := 14.0      # a crossing or signal belongs to a junction whose streets come this near it
const SQUARE := 300.0       # what is painted on these roads is one mesh a square

var S                       # streets.gd
var wild := {}              # a piece of street (street_plan.gd) that is a country road -> the piece
var country := {}           # those that were country roads when the town was laid out (photo_streets.gd: what the town has reached since is painted here)
var fronts := {}            # lot -> the ids of the pieces it stands on
var groups: Array = []      # {at, pid (-1: a junction's), on, items, town, edge, edge_items}
var _about := {}            # 60 m cells with thin streets in or beside them
var _by_square := {}
var _nodes := {}
var _due := {}              # squares to lay again


func _init(streets_node) -> void:
	S = streets_node
	var near := {}           # 60 m cell -> thin pieces
	for p in S.plan.pieces:
		if not p.thin: continue
		wild[p.id] = p
		var n := ceili(p.a.distance_to(p.b) / 30.0)
		for k in n + 1:
			var c := Vector2i((p.a.lerp(p.b, float(k) / n) / 60.0).floor())
			for x in range(c.x - 1, c.x + 2):
				for y in range(c.y - 1, c.y + 2):
					if not near.has(Vector2i(x, y)): near[Vector2i(x, y)] = {}
					near[Vector2i(x, y)][p.id] = p
	if wild.is_empty(): return
	_about = near
	var stands := {}
	for q in S.P.get("parcels", []):
		var bbl := str(q["bbl"])
		var r: PackedVector2Array = S.W._ring2(q["ring"])      # (the lots are not filed yet)
		if r.size() < 3: continue
		for p in near.get(Vector2i((S.W._centroid(r) / 60.0).floor()), {}).values():
			for i in r.size():
				var g := Geometry2D.get_closest_points_between_segments(r[i], r[(i + 1) % r.size()], p.a, p.b)
				if g[0].distance_to(g[1]) < p.w * 0.5 + FRONT:
					if not fronts.has(bbl): fronts[bbl] = []
					fronts[bbl].append(p.id)
					if str(q["cls"]) != "land": stands[p.id] = true
					break
	for id in stands: wild.erase(id)
	country = wild.duplicate()


# the country road this side of a block lies on (from a to b; the short ones round a corner find the nearest), or -1
func road(a: Vector2, b: Vector2) -> int:
	if wild.is_empty(): return -1
	var f = S.plan.face(a)
	if f != null: return f.piece.id if wild.has(f.piece.id) else -1
	return by((a + b) * 0.5)

func by(q: Vector2) -> int:
	if wild.is_empty() or not _about.has(Vector2i((q / 60.0).floor())): return -1
	var p = S.plan.near(q, Vector2.INF, 18.0)
	return p.id if p != null and wild.has(p.id) else -1


# The gravel over a country road's kerb and out onto the asphalt, ragged along its edge, corners and all.
func shoulders(M: Dictionary) -> void:
	if wild.is_empty(): return
	var held := {}
	for line in S.P["lines"].get("curb", []):
		var l: PackedVector2Array = S._line(line)
		if l.size() < 2: continue
		var pts := PackedVector2Array([l[0]])
		for i in l.size() - 1:
			var n := maxi(1, roundi(l[i].distance_to(l[i + 1]) / 3.5))
			for k in n: pts.append(l[i].lerp(l[i + 1], (k + 1.0) / n))
		var closed := pts[0].distance_to(pts[-1]) < 0.05
		var out := PackedVector2Array()        # at each point, the way out over the road
		for i in pts.size():
			var from := pts[i - 1] if i > 0 else (pts[-2] if closed else pts[0])
			var to := pts[i + 1] if i + 1 < pts.size() else (pts[1] if closed else pts[-1])
			var o := (to - from).normalized().orthogonal()
			out.append(-o if S.on_footway(pts[i] + o * 0.6) else o)
		for i in pts.size() - 1:
			var id := by((pts[i] + pts[i + 1]) * 0.5)
			if id < 0: continue
			if not held.has(id): held[id] = group((wild[id].a + wild[id].b) * 0.5, id)
			var a := pts[i]; var b := pts[i + 1]; var u := out[i]; var v := out[i + 1]
			held[id].edge.append(func(m):
				var z: float = S.KERB_H + 0.016
				var rows := [[-0.45 - 0.4 * S.hsh(a.x, a.y, 382), -0.45 - 0.4 * S.hsh(b.x, b.y, 382), z], [0.05, 0.05, z], [0.32 + 0.6 * S.hsh(a.x, a.y, 381), 0.32 + 0.6 * S.hsh(b.x, b.y, 381), 0.053]]
				for r in 2:
					var c := [a + u * rows[r][0], b + v * rows[r][1], b + v * rows[r + 1][1], a + u * rows[r + 1][0]]
					var q := [S.g3(c[0].x, c[0].y, rows[r][2]), S.g3(c[1].x, c[1].y, rows[r][2]), S.g3(c[2].x, c[2].y, rows[r + 1][2]), S.g3(c[3].x, c[3].y, rows[r + 1][2])]
					if (q[2] - q[0]).cross(q[1] - q[0]).y < 0.0: q.reverse()
					m.quad(M["shoulder"], q[0], q[1], q[2], q[3], Vector3.UP))


# does no street of the junction here belong to the town?
func lonely(q: Vector2, among := wild) -> bool:
	if among.is_empty(): return false
	var c := Vector2i((q / S.plan.CELL).floor())
	var any := false
	for x in range(c.x - 1, c.x + 2):
		for y in range(c.y - 1, c.y + 2):
			for p in S.plan._at.get(Vector2i(x, y), []):
				if q.distance_to(Geometry2D.get_closest_point_to_segment(q, p.a, p.b)) < JUNCTION:
					if not among.has(p.id): return false
					any = true
	return any


# Things to hold back until the town reaches them. town, edge: what is painted then and until then, each a call that takes the mesh builder.
func group(at: Vector2, pid := -1) -> Dictionary:
	var g := {"id": groups.size(), "at": at, "pid": pid, "on": false, "items": [], "town": [], "edge": [], "edge_items": [], "only": true}
	groups.append(g)
	var k := Vector2i((at / SQUARE).floor())
	if not _by_square.has(k): _by_square[k] = []
	_by_square[k].append(g)
	return g


# once all of it is planned: what stands and lies there from the start
func open() -> void:
	for g in groups:
		if not g.edge_items.is_empty(): S.dress_street("~%d" % g.id, g.at, g.edge_items)
	for k in _by_square: _due[k] = true
	work(0)
	if not wild.is_empty(): print("STREETS edge roads: %d of %d pieces, %d things held back" % [wild.size(), S.plan.pieces.size(), groups.reduce(func(n, g): return n + g.items.size(), 0)])


# a building stands on the lot (or its site is at work)
func built(bbl: String) -> void:
	var ids: Array = fronts.get(bbl, []).filter(func(id): return wild.has(id))
	if ids.is_empty(): return
	var now: Array = ids.map(func(id): return wild[id])
	for id in ids: wild.erase(id)
	for g in groups:
		if g.on: continue
		if g.pid >= 0:
			if not g.pid in ids: continue
		elif not now.any(func(p): return g.at.distance_to(Geometry2D.get_closest_point_to_segment(g.at, p.a, p.b)) < JUNCTION): continue
		g.on = true
		if not (g.items.is_empty() and g.edge_items.is_empty()): S.dress_street("~%d" % g.id, g.at, g.items)
		_due[Vector2i((g.at / SQUARE).floor())] = true


# a square's paint is laid again thing by thing, limit_us of it a frame (0: all of it now); what lay there stays until the new is whole
var _job := {}
func work(limit_us: int) -> void:
	var t0 := Time.get_ticks_usec()
	while not _due.is_empty() or not _job.is_empty():
		if _job.is_empty() or _due.has(_job.k):
			var k: Vector2i = _due.keys()[0] if _job.is_empty() else _job.k      # (changed again while it was at it: from the start)
			_due.erase(k)
			_job = {"k": k, "mb": S.W.mesh_builder(), "i": 0, "any": false}
		var all: Array = _by_square[_job.k]
		while _job.i < all.size():
			var g: Dictionary = all[_job.i]
			_job.i += 1
			for f: Callable in (g.town if g.on else g.edge):
				f.call(_job.mb)
				_job.any = true
			if limit_us > 0 and Time.get_ticks_usec() - t0 >= limit_us: return
		if _nodes.has(_job.k):
			_nodes[_job.k].queue_free()
			_nodes.erase(_job.k)
		if _job.any:
			var mi := MeshInstance3D.new()
			mi.mesh = _job.mb.commit()
			mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
			S.add_child(mi)
			_nodes[_job.k] = mi
		_job = {}
		if limit_us > 0 and Time.get_ticks_usec() - t0 >= limit_us: return


func idle() -> bool: return _due.is_empty() and _job.is_empty()


# the cars that will park here (traffic.gd keeps its lanes clear of them from the start)
func cars() -> Array:
	var out := []
	for g in groups:
		for it in g.items:
			if it[0] in S.LIFE_CARS: out.append(it)
	return out
