# What a driven car meets, and how high the street is under its wheels (drive.gd).
#
# No physics engine: the walls are the city's own volumes (hero.gd files them in `grid`), and everything that stands on a
# street is read from the lists it is drawn from, as boxes and posts at bumper height. A square of the town is filed when a
# car first comes near it, a little a frame (work), and let go of with street view. Nothing is filed while nobody drives.
# Frame: Godot's ground, Vector2(x, z), unless it says payload.
extends RefCounted

const Body := preload("res://car_body.gd")
const CELL := 16.0
const SQUARE := 150.0              # the lists' own cells (streets.gd CELL, world.gd PROP_CELL)
const HERO_CELL := 16.0
enum { RING, BOX, POST, EDGE }

# [x0, z0, x1, z1, top] in the object's own frame, from its triangles between 0.15 and 1.6 m up. A single square one under
# 0.75 m is a round post. What is not here is flat, soft, or too high to touch: covers, weeds, leaves, cones, litter.
const FEET := {
	"rail": [[-1.68, -0.15, 1.6, 0.15, 1.23]],
	"park_fir": [[-0.25, -0.25, 0.25, 0.25, 9.0]],
	"park_border": [[-0.70, -0.86, 0.61, 0.74, 0.96]],
	"park_lantern": [[-0.19, -0.19, 0.19, 0.19, 3.8]],
	"bench": [[-0.90, -0.28, 0.90, 0.37, 0.90]],
	"signal": [[-0.17, -0.18, 0.17, 0.18, 7.0]],
	"namepost": [[-0.05, -0.05, 0.05, 0.05, 3.4]],
	"newsboxes": [[-0.79, -0.25, 0.79, 0.21, 1.34]],
	"oneway": [[-0.04, -0.04, 0.04, 0.04, 2.8]],
	"noparking": [[-0.04, -0.04, 0.04, 0.04, 2.6]],
	"sign": [[-0.04, -0.04, 0.04, 0.04, 2.7]],
	"shelter": [[-2.04, -0.79, 2.08, 0.79, 2.6]],
	"busstop": [[-0.06, -0.06, 0.06, 0.06, 2.9]],
	"bollard": [[-0.29, -0.30, 0.29, 0.30, 0.70]],
	"fountain": [[-4.75, -4.75, 4.75, 4.75, 4.1]],
	"subway": [[-1.02, -2.67, 1.02, 2.64, 2.7]],
	"post": [[-0.12, -0.12, 0.12, 0.12, 0.98]],
	"meter": [[-0.15, -0.13, 0.15, 0.13, 1.78]],
	"planter": [[-0.62, -0.62, 0.62, 0.62, 1.31]],
	"terminal": [[-6.02, -5.52, 6.02, 5.52, 10.0]],
	"barrier": [[-1.00, -0.15, 1.00, 0.15, 1.00]],
	"bikerack": [[-1.03, -0.88, 0.92, 0.88, 0.99]],
	"wirebin": [[-0.35, -0.35, 0.35, 0.35, 0.97]],
	"can": [[-0.32, -0.29, 0.32, 0.29, 0.88]],
	"bin": [[0.05, -0.28, 0.83, 0.28, 0.91], [-0.95, -0.27, -0.18, 0.27, 0.91]],
	"mailbox": [[-0.26, -0.28, 0.26, 0.25, 1.46]],
	"firealarm": [[-0.15, -0.16, 0.15, 0.16, 2.05]],
	"shed_bay": [[-1.57, -1.43, -1.48, -1.34, 4.1], [-1.57, 1.30, -1.48, 1.39, 4.1]],
	"shed_end": [[-0.05, -1.43, 0.04, -1.34, 4.1], [-0.05, 1.30, 0.04, 1.39, 4.1]],
	"foodcart": [[-1.00, -0.56, 1.50, 0.67, 2.8]],
	"newsstand": [[-2.46, -0.90, 2.46, 1.49, 2.5]],
	"chainlink": [[-1.28, -0.10, 1.28, 0.10, 2.4]],
	"rubble": [[-0.80, -0.46, 0.75, 0.59, 0.55]],
	"plazaplanter": [[-1.51, -0.81, 1.51, 0.81, 0.92]],
	"granitebench": [[-1.00, -0.28, 1.00, 0.28, 0.47]],
	"sculpt_cube": [[-1.25, -1.52, 1.25, 1.11, 3.2]],
	"sculpt_arc": [[-0.90, -2.85, 0.04, 2.85, 2.8]],
	"tyrepile": [[-0.38, -0.39, 0.66, 0.39, 0.67]],
	"slab": [[-2.49, -2.05, -0.11, -1.85, 0.45]],
	"medianbed": [[-1.25, -0.46, 1.22, 0.52, 0.58]],
	"mediannose": [[-0.38, -0.26, 0.05, 0.26, 1.8]],
	"cafeset": [[-0.70, -0.70, 0.80, 0.80, 1.6]],
	"treetub": [[-0.88, -0.88, 0.88, 0.88, 0.74]],
	"bikedock": [[-2.32, -0.97, 3.01, 0.99, 1.10]],
	"infokiosk": [[-0.46, -0.15, 0.47, 0.15, 2.9]],
	"steamstack": [[-0.30, -0.31, 0.30, 0.31, 2.6]],
	"bagpile": [[-0.87, -0.36, 1.14, 0.30, 0.88]],
	"splitrail": [[-1.62, -0.10, 1.62, 0.10, 1.12]],
	"headstone_a": [[-0.10, -0.31, 0.12, 0.31, 0.99]],
	"headstone_b": [[-0.16, -0.29, 0.10, 0.30, 0.99]],
	"headstone_c": [[-0.36, -0.36, 0.36, 0.36, 1.63]],
	"headstone_d": [[-0.49, -0.94, 0.49, 0.94, 0.65]],
	"swings": [[-2.65, -1.03, 2.64, 1.03, 2.5]],
	"climber": [[-3.56, -0.95, 4.60, 0.71, 4.0]],
	"springer": [[-0.22, -0.62, 0.22, 0.45, 1.02]],
	"boulder_a": [[-0.62, -0.50, 0.66, 0.52, 0.71]],
	"boulder_c": [[-0.75, -0.42, 0.80, 0.43, 0.48]],
	"driftwood": [[-1.71, -0.40, 1.66, 0.42, 0.76]],
	"lifeguard": [[-0.66, -0.99, 0.74, 1.03, 2.7]],
	"groyne": [[-1.21, -0.24, 1.21, 0.24, 1.08]],
	"receiver": [[-1.23, -0.47, 1.23, 0.67, 1.6]],
	"genset": [[-1.44, -0.66, 1.44, 0.66, 1.6]],
	"lamp": [[-0.13, -0.13, 0.13, 0.13, 3.8]],
	"hydrant": [[-0.14, -0.14, 0.14, 0.17, 0.80]],
	"hydrant_aged": [[-0.14, -0.14, 0.14, 0.17, 0.80]],
	"tree_plane": [[-0.27, -0.26, 0.25, 0.26, 9.0]],
	"tree_plane_y": [[-0.13, -0.14, 0.14, 0.13, 6.0]],
	"tree_locust": [[-0.22, -0.21, 0.21, 0.22, 8.0]],
	"tree_locust_y": [[-0.11, -0.11, 0.11, 0.11, 6.0]],
	"tree_pear": [[-0.15, -0.16, 0.15, 0.15, 7.0]],
	"tree_pear_y": [[-0.09, -0.09, 0.09, 0.09, 4.0]],
	"car_sedan": [[-0.91, -2.47, 0.91, 2.42, 1.48]],
	"car_suv": [[-0.95, -2.36, 0.95, 2.33, 1.78]],
	"car_van": [[-1.00, -2.74, 1.00, 2.72, 2.09]],
	"car_taxi": [[-0.97, -2.54, 0.97, 2.51, 1.98]],
	"car_hatch": [[-0.87, -2.12, 0.87, 2.07, 1.50]],
	"world/lamp": [[-0.13, -0.13, 0.13, 0.13, 3.8]],
	"world/lamp_tall": [[-0.21, -0.21, 0.21, 0.21, 8.0]],
	"world/steps": [[-1.12, -0.02, 1.12, 1.87, 1.7]],
	"world/entry_garden": [[-1.23, -0.33, 1.23, 0.33, 1.27]],
	# what stands at the kerb before a building site (sites.gd _dress)
	"site/site_dumper": [[-1.25, -4.0, 1.25, 4.0, 3.0]],
	"site/site_pump": [[-1.25, -4.9, 1.25, 4.9, 3.6]],
	"site/car_mixer": [[-1.25, -4.1, 1.25, 4.1, 3.6]],
	"site/car_truck": [[-1.20, -3.7, 1.20, 3.7, 3.5]],
	"site/site_dumpster": [[-1.25, -3.2, 1.25, 3.2, 2.0]],
	# and in the open lots (open_lots.gd)
	"site/site_trailer": [[-1.25, -4.9, 1.25, 4.9, 3.2]],
	"site/digger_base": [[-1.45, -2.2, 1.45, 2.2, 3.0]],
	"site/site_beams": [[-1.0, -3.5, 1.0, 3.5, 0.8]],
	"site/site_pallets": [[-2.05, -0.6, 2.05, 0.6, 1.15]],
	"site/site_lumber": [[-0.64, -2.5, 0.64, 2.5, 0.92]],
	"site/site_toilet": [[-0.58, -0.58, 0.58, 0.58, 2.2]],
	"site/truck_base": [[-1.35, -6.3, 1.35, 5.8, 3.0], [-3.0, -3.0, -1.35, -2.2, 1.0], [1.35, -3.0, 3.0, -2.2, 1.0], [-3.0, 5.0, -1.35, 5.8, 1.0], [1.35, 5.0, 3.0, 5.8, 1.0]],
}
const CARS := ["car_sedan", "car_suv", "car_van", "car_taxi", "car_hatch"]       # a parked one (streets.gd LIFE_CARS)


class Solid:
	var kind := RING
	var pts := PackedVector2Array()       # a ring's corners, or a box's four, or an edge's two
	var out := PackedVector2Array()       # the way out from each side
	var at := Vector2.ZERO                # a box's middle, a post's
	var ax := Vector2.RIGHT               # a box's own x
	var hx := 0.0
	var hz := 0.0
	var r := 0.0
	var box := Rect2()
	var lo := 0.0                         # from how high to how high it stands
	var hi := 100.0
	var car := []                         # a parked car's entry in its list (streets.gd)
	var body = null                       # one that gives way (car_body.gd)
	var off := false                      # no longer there
	var through := false                  # appeared on top of the car: let it drive clear first


var city
var streets
var world
var dropper
var grid := {}                     # Vector2i -> [Solid]
var _done := {}                    # a square -> how many times its yards had been laid when it was filed
var _yard := {}                    # a square -> its yards' solids
var _jobs := []                    # what is still to be filed: [what, square, list, how far]
var _shore := false
var _site := {}                    # a square -> what stands at the kerb before its building sites
var _site_rev := -1
var driven = null                  # [car_body.gd, half its length and width] while someone drives: what turns up on top of it lets it out


func begin(c) -> void:
	city = c
	world = c.get("world")
	streets = world.streets if world else null
	dropper = c.get("dropper")


func forget() -> void:
	grid = {}; _done = {}; _yard = {}; _jobs = []; _shore = false; _rings = []; _edges = []; _paved = {}; _site = {}; _site_rev = -1


# ------------------------------------------------------------------ filing

static func _squares(p: Vector2, reach: float) -> Array:
	var out := []
	for x in range(floori((p.x - reach) / SQUARE), floori((p.x + reach) / SQUARE) + 1):
		for y in range(floori((p.y - reach) / SQUARE), floori((p.y + reach) / SQUARE) + 1):
			out.append(Vector2i(x, y))
	return out


# the squares within `reach` of p are wanted: work() files them, the nearest first
func want(p: Vector2, reach: float) -> void:
	if streets == null: return
	if not _shore:
		_shore = true
		_shore_jobs()
	# a month moves the building sites on: what stood at their kerbs is gone, and the next things have come
	var moved: int = world.sites.moved if world.get("sites") != null else 0
	if moved != _site_rev:
		_site_rev = moved
		for sq in _site:
			for s in _site[sq]: s.off = true
		_site = {}
	for sq in _squares(p, reach):
		if not _site.has(sq):
			_site[sq] = []
			_jobs.append(["~sites", sq])
		var rev: int = streets.yards_laid.get(sq, 0)
		if not _done.has(sq):
			_done[sq] = rev
			for kind in streets.xf:
				if kind in CARS or not FEET.has(kind): continue
				if streets.xf[kind].has(sq): _jobs.append([kind, sq, streets.xf[kind][sq], 0])
			var shore: Dictionary = streets.shore_xf()
			for kind in shore:
				if FEET.has(kind) and shore[kind].has(sq): _jobs.append([kind, sq, shore[kind][sq], 0])
			for kind in CARS:
				if streets.parked(kind).has(sq): _jobs.append([kind, sq, streets.parked(kind)[sq], 0])
			var key := "%d,%d" % [sq.x, sq.y]
			for kind in ["lamp", "lamp_tall", "steps", "entry_garden"]:
				var list: Array = world.prop_xf.get(kind, {}).get(key, [])
				if not list.is_empty(): _jobs.append(["world/" + kind, sq, list, 0])
			_jobs.append(["~yards", sq])
		elif _done[sq] != rev:
			_done[sq] = rev
			_jobs.append(["~yards", sq])


func ready() -> bool:
	return _jobs.is_empty()


# has all that stands round p been filed? (if not it is wanted now: flow_live.gd asks again)
func filed(p: Vector2, reach := 8.0) -> bool:
	var all := true
	for sq in _squares(p, reach):
		if not _done.has(sq): all = false
	if all and _jobs.is_empty(): return true
	if not all: want(p, reach)
	work(400)
	return false


# files what is wanted until `us` microseconds are gone (0: all of it). True when nothing is left.
func work(us: int) -> bool:
	var t0 := Time.get_ticks_usec()
	while not _jobs.is_empty():
		var j: Array = _jobs[0]
		if j[0] == "~yards": _file_yards(j[1]); _jobs.pop_front()
		elif j[0] == "~sites": _file_sites(j[1]); _jobs.pop_front()
		else:
			var list = j[2]
			var to: int = mini(j[3] + 24, list.size())
			for i in range(j[3], to):
				if j[0] == "~coast": _coast(j[1], j[5][list[i]], j[4])
				elif j[0] == "~shore": _side(list, i, j[4])
				elif list[i] is Transform3D: _stand(j[0], list[i])
				elif not streets.taken_cars.has([j[0], j[1], i]):
					var s := _stand(j[0], list[i][0])
					if j[0] in CARS: s[0].car = list[i]
			j[3] = to
			if to == list.size(): _jobs.pop_front()
		if us > 0 and Time.get_ticks_usec() - t0 >= us: break
	return _jobs.is_empty()


func _file_sites(sq: Vector2i) -> void:
	if world.get("sites") == null: return
	var mine := []
	for bbl in world.sites.jobs:
		var j: Dictionary = world.sites.jobs[bbl]
		for it in j.get("list", []):
			var o: Vector3 = it[1].origin
			if o.y < 0.16 and FEET.has("site/" + str(it[0])) and Vector2i((Vector2(o.x, o.z) / SQUARE).floor()) == sq:
				mine.append_array(_stand("site/" + str(it[0]), it[1]))
		if j.get("kind", "") == "truck" and j.has("at"):       # the crane on a truck (sites.gd _put_mast)
			var at := Vector2(j.at.x, -j.at.y)
			if Vector2i((at / SQUARE).floor()) == sq:
				mine.append_array(_stand("site/truck_base", Transform3D(world.sites.way(j.stand_way), Vector3(at.x, 0.15, at.y))))
	_site[sq] = mine


func _file_yards(sq: Vector2i) -> void:
	for s in _yard.get(sq, []): s.off = true
	var mine := []
	for id in streets.cell_yards.get(sq, {}):
		var y: Dictionary = streets.yards.get(id, {})
		for it in y.get("items", []):
			if not FEET.has(it[0]): continue
			if it[0] in CARS and streets.taken_cars.has(streets._car_key(it)): continue
			var s := _stand(it[0], it[1])
			if it[0] in CARS: s[0].car = it
			mine.append_array(s)
		for m in y.get("machines", []):
			if FEET.has("site/" + m[0]): mine.append_array(_stand("site/" + m[0], m[1]))
		for h in y.get("heaps", []):                # (soil; what grows in a garden's boxes is in them)
			if not h[1] is Vector2: mine.append(_box(Vector2(h[0].x, -h[0].y), Vector2.RIGHT, h[1] * 0.7, h[1] * 0.7, 0.15, 0.15 + h[2]))
		for part in y.get("parts", []) + y.get("solids", []):      # garden walls, containers, guard posts, paving (streets.gd _draw_pad)
			var r: PackedVector2Array = streets._rect(part[0], part[1], part[2], part[3])
			if float(part[7]) <= 0.0 and float(part[2]) * float(part[3]) > 8.0: _pave(r, 0.15 + float(part[4]))
			if float(part[7]) < 0.3 or float(part[4]) > 1.2: continue
			var mid := (r[0] + r[2]) * 0.5
			var t: Vector2 = part[1]
			mine.append(_box(Vector2(mid.x, -mid.y), Vector2(t.x, -t.y), float(part[2]) * 0.5, float(part[3]) * 0.5, 0.0, 0.15 + float(part[4]) + float(part[7])))
	_yard[sq] = mine


# The sea wall, the piers and the ponds are kerbs too high to climb, and the town's own edge is where the road ends: each
# side of them stops what comes from the open side of it. Their outlines are looked for a few squares at a time.
func _shore_jobs() -> void:
	if dropper == null: return
	for kind in ["seawall", "pier", "pond", "land"]:
		var polys: Dictionary = dropper._polys.get(kind, {})
		_jobs.append(["~coast", kind, polys.keys(), 0, {}, polys])


func _coast(kind: String, lists: Array, seen: Dictionary) -> void:
	for rings in lists:
		var ring: PackedVector2Array = rings[0]
		if ring.size() < 3 or seen.has(ring[0]): continue
		seen[ring[0]] = true
		var turn := (1.0 if _area(ring) > 0.0 else -1.0) * (-1.0 if kind == "land" else 1.0)
		_jobs.append(["~shore", null, ring, 0, turn])


# the side of an outline that begins at its corner i, in short pieces
func _side(ring: PackedVector2Array, i: int, turn: float) -> void:
	var a := ring[i]
	var b := ring[(i + 1) % ring.size()]
	var l := a.distance_to(b)
	if l < 0.01: return
	var n := Vector2((b - a).y, -(b - a).x) / l * turn
	var parts := ceili(l / CELL)
	for k in parts: _edge([a.lerp(b, float(k) / parts), a.lerp(b, float(k + 1) / parts), n])


func _edge(e: Array) -> void:
	var s := Solid.new()
	s.kind = EDGE
	s.pts = PackedVector2Array([e[0], e[1]])
	s.out = PackedVector2Array([e[2]])
	s.r = e[0].distance_to(e[1])
	s.hi = 0.6
	s.box = Rect2(e[0], Vector2.ZERO).expand(e[1]).grow(1.0)
	_add(s)


static func _area(r: PackedVector2Array) -> float:
	var a := 0.0
	for i in r.size():
		a += r[i].cross(r[(i + 1) % r.size()])
	return a


# one of the town's things, where its list has it
func _stand(kind: String, t: Transform3D) -> Array:
	var x := t.basis.x
	var z := t.basis.z
	var sx := x.length(); var sz := z.length()
	var at := Vector2(t.origin.x, t.origin.z)
	var ax := Vector2(x.x, x.z) / maxf(sx, 0.01)
	var az := Vector2(z.x, z.z) / maxf(sz, 0.01)
	var all := []
	for f in FEET[kind]:
		var hx: float = (f[2] - f[0]) * 0.5 * sx
		var hz: float = (f[3] - f[1]) * 0.5 * sz
		var mid: Vector2 = at + ax * (f[0] + f[2]) * 0.5 * sx + az * (f[1] + f[3]) * 0.5 * sz
		var top: float = t.origin.y + float(f[4]) * t.basis.y.length()
		if maxf(hx, hz) < 0.38 and absf(hx - hz) < 0.08:
			var last := Solid.new()
			last.kind = POST
			last.at = mid
			last.r = maxf((hx + hz) * 0.5, 0.07)
			last.lo = t.origin.y; last.hi = top
			last.box = Rect2(mid, Vector2.ZERO).grow(last.r)
			_add(last)
			all.append(last)
		else:
			all.append(_box(mid, ax, hx, hz, t.origin.y, top))
	return all


func _box(mid: Vector2, ax: Vector2, hx: float, hz: float, lo: float, hi: float) -> Solid:
	var s := Solid.new()
	s.kind = BOX
	s.lo = lo; s.hi = hi
	turn_box(s, mid, ax, hx, hz)
	_add(s)
	return s


# a box's place: its middle, which way its own x points, and half its sizes
static func turn_box(s: Solid, mid: Vector2, ax: Vector2, hx: float, hz: float) -> void:
	s.at = mid; s.ax = ax; s.hx = hx; s.hz = hz
	var a := ax * hx
	var b := Vector2(-ax.y, ax.x) * hz
	s.pts = PackedVector2Array([mid - a - b, mid + a - b, mid + a + b, mid - a + b])
	var r := Rect2(s.pts[0], Vector2.ZERO)
	for i in 3: r = r.expand(s.pts[i + 1])
	s.box = r


static func _ring(r: PackedVector2Array, lo: float, hi: float) -> Solid:
	var s := Solid.new()
	s.kind = RING
	s.pts = r
	s.lo = lo; s.hi = hi
	var turn := 1.0 if _area(r) > 0.0 else -1.0
	var box := Rect2(r[0], Vector2.ZERO)
	for i in r.size():
		var e := r[(i + 1) % r.size()] - r[i]
		s.out.append(Vector2(e.y, -e.x).normalized() * turn)
		box = box.expand(r[i])
	s.box = box
	return s


func _add(s: Solid) -> void:
	_let_out(s)
	for x in range(floori(s.box.position.x / CELL), floori(s.box.end.x / CELL) + 1):
		for y in range(floori(s.box.position.y / CELL), floori(s.box.end.y / CELL) + 1):
			var k := Vector2i(x, y)
			if not grid.has(k): grid[k] = []
			grid[k].append(s)


# what turns up where the driven car is does not throw it aside: it can drive out of it first
func _let_out(s: Solid) -> void:
	if driven == null: return
	var b = driven[0]
	var m: Vector2 = b.middle()
	if s.box.grow(driven[1].length()).has_point(m) and not _touch(s, m, b.fwd(), b.right(), driven[1]).is_empty(): s.through = true


# everything within `reach` of p that stands between lo and hi up: [Solid]
func near(p: Vector2, reach: float, lo := 0.25, hi := 2.0) -> Array:
	var seen := {}
	var box := Rect2(p, Vector2.ZERO).grow(reach)
	var c0 := Vector2i((box.position / CELL).floor())
	var c1 := Vector2i((box.end / CELL).floor())
	for x in range(c0.x, c1.x + 1):
		for y in range(c0.y, c1.y + 1):
			var k := Vector2i(x, y)
			for s: Solid in grid.get(k, []):
				if not s.off and s.hi > lo and s.lo < hi and s.box.intersects(box): seen[s] = true
			for i in city.hero.grid.get(k, []):
				if i >= city.B.size(): continue
				var v: Dictionary = city.B[i]
				if float(v["y0"]) >= hi or float(v["y1"]) <= lo: continue
				var s: Solid = v.get("solid")
				if s == null:
					s = _ring(v["ring"], v["y0"], v["y1"])
					_let_out(s)
					v["solid"] = s
				if s.box.intersects(box): seen[s] = true
	return seen.keys()


# ------------------------------------------------------------------ the street's height

const ROAD := 0.04
const WALK := 0.15
var _paved := {}                   # Vector2i -> [[outline (payload), its height]]: parking and paths on the lots

func _pave(r: PackedVector2Array, y: float) -> void:
	var box := Rect2(r[0], Vector2.ZERO).expand(r[1]).expand(r[2]).expand(r[3])
	for cx in range(floori(box.position.x / CELL), floori(box.end.x / CELL) + 1):
		for cy in range(floori(box.position.y / CELL), floori(box.end.y / CELL) + 1):
			var k := Vector2i(cx, cy)
			if not _paved.has(k): _paved[k] = []
			_paved[k].append([r, y])


func height(x: float, z: float) -> float:
	var q := Vector2(x, -z)
	for rings in streets.sw_cells.get(Vector2i(floori(q.x / 40.0), floori(q.y / 40.0)), []):
		if not Geometry2D.is_point_in_polygon(q, rings[0]): continue
		for i in range(1, rings.size()):
			if Geometry2D.is_point_in_polygon(q, rings[i]):       # inside the block: a park, a lot, or its parking
				if dropper and dropper.on("park", Vector2(x, z)): return 0.17
				for e in _paved.get(Vector2i((q / CELL).floor()), []):
					if Geometry2D.is_point_in_polygon(q, e[0]): return e[1]
				return 0.14
		return WALK
	if dropper:
		if dropper.on("park", Vector2(x, z)): return 0.17
		if dropper.on("esplanade", Vector2(x, z)): return 0.012
	if streets.plan != null and streets.plan.island(q): return 0.07 if streets.plan.in_plaza(q) else 0.17
	return ROAD


# solid ground a car or a person may stand on
func land(p: Vector2) -> bool:
	if dropper == null or dropper._polys.get("land", {}).is_empty(): return true
	for off in NEAR:
		if dropper.on("land", p + off): return not (dropper.on("pond", p) and dropper.on("pond", p + NEAR[1]))
	return false


# Geometry2D.is_point_in_polygon counts the sides a line from the point crosses, and is wrong where that line meets a corner: one
# point in a street was no land (World City, -729.3458, 600.1716). So whoever acts on it asks again a hand's width away.
const NEAR := [Vector2.ZERO, Vector2(0.11, 0.07), Vector2(-0.07, 0.11)]
static func within(p: Vector2, ring: PackedVector2Array) -> bool:
	return Geometry2D.is_point_in_polygon(p, ring) and Geometry2D.is_point_in_polygon(p + NEAR[1], ring)


# ------------------------------------------------------------------ the car against them

const SLACK := 0.002               # it rests this far into what it leans on, or it would leave it and meet it again at every step
const SHOVE := 0.02                # and is pushed out at most this far a step, and what it moved in it: a push, never a jump
const SCRAPE := 0.28              # friction along a wall

# One car (car_body.gd) against the solids near it: pushed clear, and its speed into them taken away. Returns the hardest
# knock in m/s. `half`: half its length and width.
func meet(c, solids: Array, half: Vector2, high: float) -> float:
	var worst := 0.0
	var most: float = SHOVE + c.speed() * Body.STEP * 1.5
	for turn in 4:
		var any := false
		var f: Vector2 = c.fwd()
		var s: Vector2 = c.right()
		var m: Vector2 = c.middle()
		var reach := Vector2(absf(f.x) * half.x + absf(s.x) * half.y, absf(f.y) * half.x + absf(s.y) * half.y)
		var box := Rect2(m - reach, reach * 2.0)
		for o: Solid in solids:
			if o.off or o.lo > high or not o.box.intersects(box): continue
			var hit := _touch(o, m, f, s, half)
			if hit.is_empty():
				if o.through: o.through = false
				continue
			if o.through: continue
			var push := clampf(hit[1] - SLACK, 0.0, most)
			most -= push
			worst = maxf(worst, _knock(c, o, hit[0], push, hit[2]))
			if push <= 0.0: continue
			any = true
			f = c.fwd(); s = c.right(); m = c.middle()
			box.position = m - reach
		if not any: break
	return worst


# [the way out, how deep, where] or nothing
func _touch(o: Solid, m: Vector2, f: Vector2, s: Vector2, half: Vector2) -> Array:
	match o.kind:
		POST:
			var d := o.at - m
			var a := d.dot(f); var b := d.dot(s)
			var ca := clampf(a, -half.x, half.x); var cb := clampf(b, -half.y, half.y)
			if ca != a or cb != b:
				var at := m + f * ca + s * cb
				var gap := at - o.at
				var l := gap.length()
				if l >= o.r: return []
				# (its middle on the very edge of the car: there is no way from the one to the other)
				if l > 1e-4: return [gap / l, o.r - l, at]
			if half.y - absf(b) < half.x - absf(a): return [-s * signf(b + 1e-9), half.y - absf(b) + o.r, o.at]
			return [-f * signf(a + 1e-9), half.x - absf(a) + o.r, o.at]
		EDGE:
			var n := o.out[0]
			if (m - o.pts[0]).dot(n) <= 0.0: return []        # (from the other side it is no wall: a strip has two)
			var worst := 0.0
			var at := Vector2.ZERO
			var t := (o.pts[1] - o.pts[0]) / o.r
			for k in 4:
				var c := m + f * (half.x if k < 2 else -half.x) + s * (half.y if k % 2 == 0 else -half.y)
				var d := c - o.pts[0]
				var deep := -d.dot(n)
				if deep > worst and d.dot(t) > -0.2 and d.dot(t) < o.r + 0.2 and not _nearer(o, c, m):
					worst = deep; at = c
			if worst <= 0.0:
				# a corner of the wall in the side of the car
				var d := o.pts[0] - m
				var a := d.dot(f); var b := d.dot(s)
				if absf(a) < half.x and absf(b) < half.y:
					var da := half.x - absf(a); var db := half.y - absf(b)
					var out := -s * signf(b + 1e-9) if db < da else -f * signf(a + 1e-9)
					if out.dot(n) > 0.05: return [out, minf(da, db), o.pts[0]]
			return [n, worst, at] if worst > 0.0 else []
		BOX: return _touch_box(o, m, f, s, half)
	return _touch_ring(o, m, f, s, half)


# is another side of the water's edge nearer to c, which is behind both? Then that one is its way out
func _nearer(o: Solid, c: Vector2, m: Vector2) -> bool:
	var mine := c.distance_to(Geometry2D.get_closest_point_to_segment(c, o.pts[0], o.pts[1])) - 1e-3
	for p: Solid in _edges:
		if p == o or p.off or (c - p.pts[0]).dot(p.out[0]) >= 0.0 or (m - p.pts[0]).dot(p.out[0]) <= 0.0: continue
		if c.distance_to(Geometry2D.get_closest_point_to_segment(c, p.pts[0], p.pts[1])) < mine: return true
	return false


# two boxes: the shortest way apart
func _touch_box(o: Solid, m: Vector2, f: Vector2, s: Vector2, half: Vector2) -> Array:
	var d := m - o.at
	var oz := Vector2(-o.ax.y, o.ax.x)
	var best := INF
	var n := Vector2.ZERO
	var mine := false                  # (the side that is pushed on is the car's own)
	for k in 4:
		var a: Vector2 = f if k == 0 else (s if k == 1 else (o.ax if k == 2 else oz))
		var reach := absf(a.dot(f)) * half.x + absf(a.dot(s)) * half.y + absf(a.dot(o.ax)) * o.hx + absf(a.dot(oz)) * o.hz
		var far := a.dot(d)
		var deep := reach - absf(far)
		if deep <= 0.0: return []
		if deep < best - 1e-4:
			best = deep
			n = a * (1.0 if far >= 0.0 else -1.0)
			mine = k < 2
	# where they touch: the corner furthest in, or the middle of the two when they meet flat
	var at := Vector2.ZERO
	var least := INF
	var w := 0.0
	for k in 4:
		var c: Vector2 = o.pts[k] if mine else m + f * (half.x if k < 2 else -half.x) + s * (half.y if k % 2 == 0 else -half.y)
		var z := -c.dot(n) if mine else c.dot(n)
		if z < least - 0.03: least = z; at = c; w = 1.0
		elif z < least + 0.03: at += c; w += 1.0
	return [n, best, _inside(at / w, m, f, s, half)]


static func _inside(at: Vector2, m: Vector2, f: Vector2, s: Vector2, half: Vector2) -> Vector2:
	var d := at - m
	return m + f * clampf(d.dot(f), -half.x, half.x) + s * clampf(d.dot(s), -half.y, half.y)


# a building's outline: a corner of the car inside it, or a corner of it inside the car
func _touch_ring(o: Solid, m: Vector2, f: Vector2, s: Vector2, half: Vector2) -> Array:
	var best := 0.0
	var n := Vector2.ZERO
	var at := Vector2.ZERO
	var r := o.pts
	var count := r.size()
	for k in 4:
		var c := m + f * (half.x if k < 2 else -half.x) + s * (half.y if k % 2 == 0 else -half.y)
		if not o.box.has_point(c) or not Geometry2D.is_point_in_polygon(c, r): continue
		var least := INF
		var side := -1
		for i in count:
			var on := Geometry2D.get_closest_point_to_segment(c, r[i], r[(i + 1) % count])
			var d := c.distance_squared_to(on)
			if d < least and not _covered(o, on + o.out[i] * 0.06):
				least = d; side = i
		if side < 0: continue
		var deep := (r[side] - c).dot(o.out[side])
		if deep > best: best = deep; n = o.out[side]; at = c
	for i in count:
		var d := r[i] - m
		var a := d.dot(f); var b := d.dot(s)
		if absf(a) >= half.x or absf(b) >= half.y: continue
		var da := half.x - absf(a); var db := half.y - absf(b)
		var na := -f * signf(a + 1e-9); var nb := -s * signf(b + 1e-9)
		# (out by the nearest side of the car, if this corner has a wall that looks that way)
		var before := o.out[(i + count - 1) % count]; var after := o.out[i]
		if _covered(o, r[i] + (before + after).normalized() * 0.06): continue
		var first := [nb, db] if db < da else [na, da]
		var other := [na, da] if db < da else [nb, db]
		for way in [first, other]:
			if maxf(before.dot(way[0]), after.dot(way[0])) > 0.05:
				if way[1] > best: best = way[1]; n = way[0]; at = r[i]
				break
	return [n, best, at] if best > 0.0 else []


var _rings: Array = []             # the outlines near the car, for _covered
var _edges: Array = []             # and the water's edge, for _nearer

# is the place just outside a wall inside the next building? Then nobody can touch that wall
func _covered(o: Solid, q: Vector2) -> bool:
	for p: Solid in _rings:
		if p != o and p.box.has_point(q) and Geometry2D.is_point_in_polygon(q, p.pts): return true
	return false


func rings_of(solids: Array) -> void:
	_rings = []
	_edges = []
	for o: Solid in solids:
		if o.kind == EDGE: _edges.append(o)
		if o.kind == RING and o.lo < 0.5: _rings.append(o)       # (a roof wider than the walls under it covers none of them)


# push c clear of o along n and take the speed into it away; what gives way takes its share of both
func _knock(c, o: Solid, n: Vector2, deep: float, at: Vector2) -> float:
	var b = o.body
	var part := 1.0
	if b != null:
		part = float(b.k["mass"]) / (float(b.k["mass"]) + float(c.k["mass"]))
		b.p -= n * deep * (1.0 - part)
		b.box()
	c.p += n * deep * part
	var rel: Vector2 = c.speed_at(at) - (b.speed_at(at) if b != null else Vector2.ZERO)
	var into := rel.dot(n)
	if into >= 0.0: return 0.0
	var give: float = c.give(at, n) + (b.give(at, n) if b != null else 0.0)
	var j := -into * (1.15 if into < -1.5 else 1.0) / give
	c.hit(at, n * j, -0.2)
	if b != null: b.hit(at, -n * j, -0.2)
	# and what scrapes along it
	var t := Vector2(-n.y, n.x)
	rel = c.speed_at(at) - (b.speed_at(at) if b != null else Vector2.ZERO)
	var along := rel.dot(t)
	var give_t: float = c.give(at, t) + (b.give(at, t) if b != null else 0.0)
	var jt := clampf(-along / give_t, -j * SCRAPE, j * SCRAPE)
	c.hit(at, t * jt, 0.0)
	if b != null: b.hit(at, -t * jt, 0.0)
	return -into


# ------------------------------------------------------------------ for the eye, and for feet

# the share of the way from a to b (in the air, Godot frame) that no wall or big thing crosses. What stands lower than
# `low` does not count: the eye goes over it (lift).
func clear(a: Vector3, b: Vector3, solids: Array, skin: float, low := 1.7) -> float:
	var a2 := Vector2(a.x, a.z)
	var d2 := Vector2(b.x, b.z) - a2
	var l := d2.length()
	if l < 1e-3: return 1.0
	var best := 1.0 + skin / l
	var way := Rect2(a2, Vector2.ZERO).expand(a2 + d2 * best)
	for o: Solid in solids:
		if o.off or o.kind == EDGE or o.kind == POST or not o.box.intersects(way): continue
		if o.kind == BOX and o.hi < low: continue
		var count := o.pts.size()
		for i in count:
			var p := o.pts[i]
			var e := o.pts[(i + 1) % count] - p
			var den := d2.cross(e)
			if absf(den) < 1e-9: continue
			var t := (p - a2).cross(e) / den
			if t <= 0.0 or t >= best: continue
			var u := (p - a2).cross(d2) / den
			if u < 0.0 or u > 1.0: continue
			var y := lerpf(a.y, b.y, t)
			if y < o.lo - 0.2 or y > o.hi + 0.2: continue
			# the skin is kept square to the wall
			var n := Vector2(e.y, -e.x).normalized()
			t -= skin / l / maxf(0.35, absf(n.dot(d2) / l))
			best = minf(best, t)
	return clampf(best, 0.0, 1.0)


const OVER := 2.3                  # a car, an SUV and a van are looked over; what is higher is a wall to the eye

# how far up an eye at p goes to look over a car it is at, a little before it gets there
func lift(p: Vector3, solids: Array) -> float:
	var up := 0.0
	var q := Vector2(p.x, p.z)
	for o: Solid in solids:
		if o.off or o.kind != BOX or o.hi >= OVER or o.hi + 0.25 <= p.y or not o.box.grow(1.3).has_point(q): continue
		var d := q - o.at
		var out := Vector2(maxf(absf(d.dot(o.ax)) - o.hx, 0.0), maxf(absf(d.cross(o.ax)) - o.hz, 0.0)).length()
		up = maxf(up, (o.hi + 0.25 - p.y) * (1.0 - smoothstep(0.1, 1.3, out)))
	return up


# is an eye at p in a wall, or in a thing too big to look over?
func inside(p: Vector3, solids: Array) -> bool:
	var q := Vector2(p.x, p.z)
	for o: Solid in solids:
		if o.off or o.kind == EDGE or o.kind == POST or (o.kind == BOX and o.hi < OVER) or p.y < o.lo or p.y > o.hi or not o.box.has_point(q): continue
		if Geometry2D.is_point_in_polygon(q, o.pts): return true
	return false


# may a person stand at q? `r` metres of room from everything
func room(q: Vector2, r: float, skip: Solid = null) -> bool:
	if not land(q): return false
	for o: Solid in near(q, r + 0.1, 0.2, 1.8):
		if o == skip or o.off: continue
		match o.kind:
			POST:
				if q.distance_to(o.at) < o.r + r: return false
			EDGE:
				if q.distance_to(Geometry2D.get_closest_point_to_segment(q, o.pts[0], o.pts[1])) < r: return false
			_:
				if Geometry2D.is_point_in_polygon(q, o.pts): return false
				for i in o.pts.size():
					if q.distance_to(Geometry2D.get_closest_point_to_segment(q, o.pts[i], o.pts[(i + 1) % o.pts.size()])) < r: return false
	return true


# is the straight way from a to b free of walls and big things?
func open(a: Vector2, b: Vector2, skip: Solid = null) -> bool:
	for o: Solid in near((a + b) * 0.5, a.distance_to(b) * 0.5 + 0.1, 0.2, 1.8):
		if o == skip or o.off or o.kind in [POST, EDGE]: continue
		for i in o.pts.size():
			if Geometry2D.segment_intersects_segment(a, b, o.pts[i], o.pts[(i + 1) % o.pts.size()]) != null: return false
	return true
