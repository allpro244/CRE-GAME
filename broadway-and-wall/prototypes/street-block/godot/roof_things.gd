# What stands on the roofs round the walker, as something solid: stair huts, tanks, planters, pergolas, a crown's walls.
#
# A roof's furniture comes from the building library (mason.gd) or the older roof kit (world.gd prop_xf), as shapes and not
# as a list of things. So the shape itself is asked: a worker thread draws the roof once more, coarser, and notes for every
# 30 cm of it from what height to what height something is there. hero.gd asks that for the body, the feet and the eye.
# Only the roofs near the walker are kept, and only while the walker is up there or on the way: in the street this costs nothing.
#
# Frame: Godot's (x, up, z).
extends RefCounted

const CELL := 0.3
const ROUGH := 1.0                   # the same two, for the first look at where a building's roofs are
const ROUGH_SAMPLE := 0.6
const SAMPLE := 0.22                 # metres between the points looked at on a face
const DOWN := 45.0                   # metres under the main roof a terrace is still looked for
const HEAD := 1.9                    # what leaves this much free under it can be walked under
const LIP := 0.9                     # this near the building's edge a parapet
const LIP_H := 1.45                  # up to this high does not stop anyone climbing over it
const NEAR := 18.0
const FORGET := 90.0
const LOOK_S := 0.2
const KIT := ["bulkhead", "bulkhead_zinc", "bulkhead_precast", "shed_stair", "vented_stair", "daylight_stair", "monitor_stair", "machine_room",
	"machine_room_zinc", "machine_room_precast", "intake_house", "tank", "rtu", "twin_cooler", "cooling_tower", "air_bank", "ridge_light", "vents",
	"hatch", "chimney", "deck_planter", "deck_umbrella", "deck_pergola", "bal_chairs", "ac"]

var hero                             # hero.gd
var here := {}                       # bbl -> {of, box, cols}, cols: cell number -> [low, high, low, high ...]; empty while it is worked out
var _next := 0.0
var _task := -1
var _done := {}                      # what the worker has made, until it has ended
var _kit := {}                       # kit part -> its corners, three a face


func close() -> void:
	if _task >= 0:
		WorkerThreadPool.wait_for_task_completion(_task)
		_task = -1
	here.clear()


# once a frame (hero.gd step)
func look(delta: float, now := false) -> void:
	if _task >= 0 and (now or WorkerThreadPool.is_task_completed(_task)):
		WorkerThreadPool.wait_for_task_completion(_task)
		_task = -1
		here[_done["bbl"]] = _done
	_next -= delta
	if _next > 0.0 and not now:
		return
	_next = LOOK_S
	var p: Vector3 = hero.pos
	if here.is_empty() and p.y < 2.5:
		return
	for bbl in here.keys():
		if here[bbl]["box"].grow(FORGET).has_point(Vector2(p.x, p.z)) == false:
			here.erase(bbl)
	if _task >= 0 or p.y < 2.5:
		return
	var best := {}
	var far := INF
	for i in hero._near(p, NEAR):
		var x: Dictionary = hero.city.B[i]
		var bbl := str(x["b"].get("bbl", ""))
		if bbl == "" or absf(hero.roof(x) - p.y) > 30.0:
			continue
		var from := _from(bbl)
		if here.has(bbl) and here[bbl]["of"] == from[0]:
			continue
		var a: AABB = x["aabb"]
		var d := Vector2(clampf(p.x, a.position.x, a.end.x) - p.x, clampf(p.z, a.position.z, a.end.z) - p.z).length()
		if d < far:
			far = d
			best = {"bbl": bbl, "from": from}
	if best.is_empty():
		return
	var job := _job(best["bbl"], best["from"])
	if job["parts"].is_empty():
		here[best["bbl"]] = {"bbl": best["bbl"], "of": best["from"][0], "box": Rect2(p.x, p.z, 0, 0), "cols": {}, "wide": 1, "low": INF, "high": -INF, "base": INF}
		if now: look(0.0, true)
		return
	_done = {}
	_task = WorkerThreadPool.add_task(_make.bind(job), false, "what stands on a roof")
	if now:
		look(0.0, true)


# what stands on a lot's roofs is made of: [a number that changes with it, the library's drawings, the kit's cells]
func _from(bbl: String) -> Array:
	var w = hero.city.get("world")
	if w == null or w.get("mason") == null:
		return [0, [], [], []]
	var all := []
	var m: Dictionary = w.mason.stands(bbl)
	if not m.is_empty():
		all.append(m)
	else:
		all.append_array(w.mason.tops(bbl))
	var kit := []
	if not w.dyn.has(bbl):
		kit = w.prop_cells_of.get(bbl, {}).keys()
	var dyn: Array = w.dyn_props.get(bbl, []) if w.dyn.has(bbl) else []
	return [hash([all.map(func(r): return [r.get("key"), r.get("roof"), r.get("z"), r.get("floors"), r.get("w"), r.get("d")]), kit.size(), dyn.size()]), all, kit, dyn]


# everything the worker needs, so that it asks nothing of the scene
func _job(bbl: String, from: Array) -> Dictionary:
	var w = hero.city.get("world")
	if w == null:
		return {"parts": []}
	var rings := []                      # [ring, its roof's height]
	var box := Rect2()
	for i in hero.city.by_bbl.get(bbl, []) if "by_bbl" in hero.city else []:
		var x: Dictionary = hero.city.B[i]
		rings.append([x["ring"], hero.roof(x)])
		for v in x["ring"]:
			box = Rect2(v, Vector2.ZERO) if rings.size() == 1 and box.size == Vector2.ZERO and box.position == Vector2.ZERO else box.expand(v)
	var parts := []                      # [its roof, what mason draws or null, corners, where they stand]
	for m in from[1]:
		parts.append([hero.deck_of(m) if m["key"] != "roof" else float(m["z"]), m, PackedVector3Array(), Transform3D()])
	for k: String in from[2]:
		var kind := k.get_slice("|", 0)
		if not kind in KIT:
			continue
		var cell := k.get_slice("|", 1)
		var own: Array = w.prop_own[kind][cell]
		for i in own.size():
			if own[i] == bbl:
				var x: Transform3D = w.prop_xf[kind][cell][i]
				parts.append([x.origin.y, null, _corners(kind), x])
	for e in from[3]:
		if e[0] in KIT:
			parts.append([e[1].y, null, _corners(e[0]), Transform3D(Basis(Vector3.UP, float(e[2])), e[1])])
	return {"bbl": bbl, "of": from[0], "rings": rings, "box": box.grow(1.0), "parts": parts, "lib": w.mason.lib}


func _corners(kind: String) -> PackedVector3Array:
	if not _kit.has(kind):
		var out := PackedVector3Array()
		for part in hero.city.world.prop_meshes.get(kind, []):
			var mesh: Mesh = part[0]
			for s in mesh.get_surface_count():
				var a := mesh.surface_get_arrays(s)
				for i in a[Mesh.ARRAY_INDEX]:
					out.append(part[1] * a[Mesh.ARRAY_VERTEX][i])
		_kit[kind] = out
	return _kit[kind]


# on a worker thread
func _make(job: Dictionary) -> void:
	var box: Rect2 = job["box"]
	var wide := int(box.size.x / CELL) + 2
	var at := {}                         # cell number -> the heights something was met at
	var base := INF                      # under this the building is solid (hero.gd has its volume)
	for part in job["parts"]:
		var deck: float = part[0]
		var three: PackedVector3Array = part[2]
		if part[1] != null:
			three = PackedVector3Array()
			for s in job["lib"].draw([part[1]], 1):
				var v: PackedVector3Array = s["arrays"][Mesh.ARRAY_VERTEX]
				for i in s["arrays"][Mesh.ARRAY_INDEX]:
					three.append(v[i])
			if part[1]["key"] != "roof":
				# a whole building: its flat faces first; the lowest open to the sky, not more than DOWN under the
				# main roof, is where its volume ends
				var tops := {}
				_faces(tops, box, wide, maxf(4.0, deck - DOWN), three, part[3], true)
				deck = _lowest(tops, box, wide, job["rings"], deck)
		_faces(at, box, wide, deck - 0.1, three, part[3], false)
		base = minf(base, deck)
	var top := {}
	for c: int in at:
		var ys: PackedFloat32Array = at[c]
		ys.sort()
		at[c] = ys
		top[c] = ys[-1]
	var cols := {}
	var low := INF; var high := -INF
	for c: int in at:
		var ys: PackedFloat32Array = at[c]
		var mid := box.position + Vector2(c % wide + 0.5, c / wide + 0.5) * CELL
		# a parapet: no higher than one climbs over, from the floor behind it
		if _by_edge(job["rings"], mid):
			var floor_y := ys[-1]
			for dx in range(-4, 5):
				for dz in range(-4, 5):
					floor_y = minf(floor_y, top.get(c + dx + dz * wide, INF))
			if ys[-1] - floor_y < LIP_H:
				ys = PackedFloat32Array([maxf(floor_y, base)])
		var out := PackedFloat32Array([base if whole_under(ys[0], base, job) else ys[0]])
		for i in range(1, ys.size()):
			if ys[i] - ys[i - 1] > HEAD:     # (nobody fits in a smaller gap)
				out.append(ys[i - 1]); out.append(ys[i])
		out.append(ys[-1])
		cols[c] = out
		low = minf(low, out[0]); high = maxf(high, ys[-1])
	_done = {"bbl": job["bbl"], "of": job["of"], "box": box, "wide": wide, "cols": cols, "low": low, "high": high, "base": base}


# does what is met first here stand on the building (or on air: a pergola's beam over a roof that is not drawn with it)?
static func whole_under(y: float, base: float, job: Dictionary) -> bool:
	return y - base < HEAD or job["parts"][0][1] != null and job["parts"][0][1]["key"] != "roof"


# the lowest place on a roof, well inside its edges, that lies open to the sky
func _lowest(tops: Dictionary, box: Rect2, wide: int, rings: Array, deck: float) -> float:
	var all := PackedFloat32Array()
	for c: int in tops:
		if not _by_edge(rings, box.position + Vector2(c % wide + 0.5, c / wide + 0.5) * ROUGH):
			var ys: PackedFloat32Array = tops[c]
			var y := ys[0]
			for q in ys: y = maxf(y, q)
			all.append(y)
	if all.size() < 8:
		return deck
	all.sort()
	return minf(deck, all[all.size() / 40])


func _by_edge(rings: Array, p: Vector2) -> bool:
	for r in rings:
		var ring: PackedVector2Array = r[0]
		if not Geometry2D.is_point_in_polygon(p, ring):
			continue
		for i in ring.size():
			if Geometry2D.get_closest_point_to_segment(p, ring[i], ring[(i + 1) % ring.size()]).distance_squared_to(p) < LIP * LIP:
				return true
		return false
	return true


# points all over these faces, as far as they lie over `least`, each into its cell. `flat`: only of what one could stand on
func _faces(at: Dictionary, box: Rect2, wide: int, least: float, three: PackedVector3Array, x: Transform3D, flat: bool) -> void:
	var over := Plane(Vector3.DOWN, -least)
	var sample := ROUGH_SAMPLE if flat else SAMPLE
	var cell := ROUGH if flat else CELL
	for t in range(0, three.size() - 2, 3):
		var a := x * three[t]; var b := x * three[t + 1]; var c := x * three[t + 2]
		if maxf(a.y, maxf(b.y, c.y)) < least:
			continue
		var n := (b - a).cross(c - a)
		var steep := absf(n.y) < 0.4 * n.length()
		if n.y > 0.0 and not steep or flat and steep:
			continue                     # (the underside of something: its top tells enough)
		if maxf(a.distance_squared_to(b), maxf(b.distance_squared_to(c), c.distance_squared_to(a))) < 0.03:
			_note(at, box, wide, a if a.y >= maxf(b.y, c.y) else (b if b.y >= c.y else c), cell)
			continue                     # (smaller than a cell)
		var poly := PackedVector3Array([a, b, c])
		if minf(a.y, minf(b.y, c.y)) < least:
			poly = Geometry3D.clip_polygon(poly, over)
		for k in range(1, poly.size() - 1):
			var o := poly[0]; var u := poly[k] - o; var v := poly[k + 1] - o
			if steep:
				# (up a wall every metre will do: the gaps are closed; along it every cell has to be met)
				var tall := maxf(o.y, maxf(poly[k].y, poly[k + 1].y)) - minf(o.y, minf(poly[k].y, poly[k + 1].y))
				_wall(at, box, wide, o, poly[k], poly[k + 1], tall)
				continue
			var across := ceili(maxf(1.0, u.length() / sample))
			var along := ceili(maxf(1.0, maxf(v.length(), (v - u).length()) / sample))
			for i in across + 1:
				var s := float(i) / across
				var rest := maxi(1, ceili(along * (1.0 - s)))
				for j in rest + 1:
					_note(at, box, wide, o + u * s + v * (1.0 - s) * (float(j) / rest), cell)


# the same for an upright face: level lines across it, a metre apart
func _wall(at: Dictionary, box: Rect2, wide: int, a: Vector3, b: Vector3, c: Vector3, tall: float) -> void:
	var lo := minf(a.y, minf(b.y, c.y))
	var n := maxi(1, ceili(tall / 1.0))
	for i in n + 1:
		var y := lo + tall * i / n
		var ends := PackedVector3Array()
		for e in [[a, b], [b, c], [c, a]]:
			var p: Vector3 = e[0]; var q: Vector3 = e[1]
			if absf(q.y - p.y) < 1e-4:
				if absf(p.y - y) < 1e-3:
					ends.append(p); ends.append(q)
			elif (y - p.y) / (q.y - p.y) >= -1e-4 and (y - p.y) / (q.y - p.y) <= 1.0001:
				ends.append(p.lerp(q, clampf((y - p.y) / (q.y - p.y), 0.0, 1.0)))
		if ends.is_empty():
			continue
		var from := ends[0]; var to := ends[0]
		for p in ends:
			if p.distance_squared_to(from) > to.distance_squared_to(from): to = p
		for p in ends:
			if p.distance_squared_to(to) > from.distance_squared_to(to): from = p
		var m := maxi(1, ceili(from.distance_to(to) / SAMPLE))
		for j in m + 1:
			_note(at, box, wide, from.lerp(to, float(j) / m))


static func _note(at: Dictionary, box: Rect2, wide: int, q: Vector3, cell := CELL) -> void:
	var cx := int((q.x - box.position.x) / cell); var cz := int((q.z - box.position.y) / cell)
	if q.x < box.position.x or q.z < box.position.y or cx >= wide or q.z > box.end.y:
		return
	var id := cx + cz * wide
	if at.has(id): at[id].append(q.y)
	else: at[id] = PackedFloat32Array([q.y])


# ------------------------------------------------------------------ what the walker asks

func _col(x: float, z: float) -> Variant:
	for bbl in here:
		var b: Dictionary = here[bbl]
		var box: Rect2 = b["box"]
		if box.has_point(Vector2(x, z)):
			var got = b["cols"].get(int((x - box.position.x) / CELL) + int((z - box.position.y) / CELL) * int(b["wide"]))
			if got != null:
				return got
	return null


# where a loaded building's volume ends, or `least` (hero.gd roof)
func base_of(bbl: String, least: float) -> float:
	var b = here.get(bbl)
	return least if b == null or b["cols"].is_empty() else b["base"]


# the highest top no higher than `most` under (x, z), or `least`
func floor_at(x: float, z: float, most: float, least: float) -> float:
	if here.is_empty():
		return least
	var c = _col(x, z)
	if c != null:
		for i in range(1, c.size(), 2):
			if c[i] <= most and c[i] > least:
				least = c[i]
	return least


# a point moved out of everything that stands between these two heights, `r` round it
func push(q: Vector2, low: float, high: float, r: float, was: Vector2) -> Vector2:
	if here.is_empty():
		return q
	for bbl in here:
		var b: Dictionary = here[bbl]
		var box: Rect2 = b["box"]
		if b["low"] > high or b["high"] < low or not box.grow(r).has_point(q):
			continue
		for turn in 2:
			var moved := false
			var n := int(r / CELL) + 1
			var cx := floori((q.x - box.position.x) / CELL); var cz := floori((q.y - box.position.y) / CELL)
			for dx in range(-n, n + 1):
				for dz in range(-n, n + 1):
					var ix := cx + dx; var iz := cz + dz
					if ix < 0 or iz < 0 or ix >= int(b["wide"]):
						continue
					var c = b["cols"].get(ix + iz * int(b["wide"]))
					if c == null or not _between(c, low, high):
						continue
					var corner := box.position + Vector2(ix, iz) * CELL
					var near := q.clamp(corner, corner + Vector2(CELL, CELL))
					var d := q.distance_to(near)
					if d >= r:
						continue
					if d < 1e-4:
						# in the middle of it: back to where he came from, or if that is no better, let him walk out
						var old = _col(was.x, was.y)
						return q if old != null and _between(old, low, high) else was
					q = near + (q - near) / d * r
					moved = true
			if not moved:
				break
	return q


static func _between(c: PackedFloat32Array, low: float, high: float) -> bool:
	for i in range(0, c.size(), 2):
		if c[i + 1] > low and c[i] < high:
			return true
	return false


# the top of what stands at (x, z) on a roof `deck` high: a crown's wall over the facade goes on up from it
func lip(x: float, z: float, deck: float) -> float:
	if here.is_empty():
		return deck
	var c = _col(x, z)
	return c[1] if c != null and c[0] < deck + 0.6 and c[1] > deck else deck


# how far along o -> o + d * length the first thing is, or `length`
func ray(o: Vector3, d: Vector3, length: float) -> float:
	for bbl in here:
		var b: Dictionary = here[bbl]
		var cols: Dictionary = b["cols"]
		if cols.is_empty() or maxf(o.y, o.y + d.y * length) < b["low"] or minf(o.y, o.y + d.y * length) > b["high"]:
			continue
		var box: Rect2 = b["box"]
		var ox := (o.x - box.position.x) / CELL; var oz := (o.z - box.position.y) / CELL
		var w: float = b["wide"]
		var tall := box.size.y / CELL
		# (the part of the way that is over this building)
		var t0 := 0.0; var t1 := length
		for ax in [[ox, d.x / CELL, w], [oz, d.z / CELL, tall]]:
			if absf(ax[1]) < 1e-6:
				if ax[0] < 0.0 or ax[0] >= ax[2]: t1 = -1.0
				continue
			var p: float = -ax[0] / ax[1]; var q: float = (ax[2] - 0.01 - ax[0]) / ax[1]
			t0 = maxf(t0, minf(p, q)); t1 = minf(t1, maxf(p, q))
		var t := t0
		while t <= t1:
			var c := int(ox + d.x * t / CELL) + int(oz + d.z * t / CELL) * int(w)
			var y := o.y + d.y * t
			var got = cols.get(c)
			if got != null and _between(got, y - 0.05, y + 0.05):
				length = maxf(0.0, t - 0.1)
				break
			t += 0.15
	return length
