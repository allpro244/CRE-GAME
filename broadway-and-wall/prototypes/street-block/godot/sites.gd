# WHAT WORKS ON A BUILDING SITE: the cranes and everything else that stands or moves on one. world.gd _job_site draws
# the building as far as it has got and says here how far that is (raise); this file fits a crane to the lot, keeps it
# clear of what stands round it, and moves it, its crew and their machines near the camera. A look only: nothing here
# reaches the game. The parts are Blender's (blender/site_kit.py), all with one material: a MultiMesh a part for each
# STILL_M square of the town ("still") and for each site that moves ("live"). Never one for the whole town: its box holds the
# camera, so every crane in the city was drawn whole, in the picture and in each of the sun's four shadow layers.
#
# THE CRANE. Up to five floors: a truck crane at the kerb. Higher: a tower crane on the building's edge, beside it where
# the lot has room (tied back to it), else in a bay the floors leave open. A flat arm where it can go all the way round
# above the neighbours; else one that tilts, and swings only where it clears them. Two cranes near each other keep to
# their own half of the ground between them.
#
# Plan: the payload's metres (x east, y north), as world.gd. An angle `az` is anticlockwise from east.
extends Node3D

const PARTS := ["crane_mast", "crane_collar", "crane_head", "crane_jib", "crane_jibend", "crane_trolley", "crane_luffer",
	"crane_boom", "crane_boomend", "crane_hook", "crane_rope", "load_steel", "load_panel", "load_skip", "truck_base",
	"truck_house", "truck_boom", "digger_base", "digger_top", "site_trailer", "site_dumpster", "site_worker_walk",
	"site_worker_bend", "site_worker_wave", "site_beams", "site_lumber", "site_pallets", "site_toilet", "site_dumper",
	"site_pump", "site_placer", "site_hoist", "site_hoistcar", "site_topping", "site_flag"]
const VEHICLES := ["car_mixer", "car_truck"]
const LOAD_DEEP := {"load_steel": 4.0, "load_panel": 6.6, "load_skip": 4.6}      # from the hook's rope down to its foot
const BINS := 72                     # directions round a crane, 5 degrees each
const OVER := 7.0                    # metres an arm keeps above a neighbour's roof (its tank and plant stand there)
const STEEPEST := 80.0
const TRUCK_FLOORS := 5
const NEAR_M := 450.0                # what is farther from the camera than this stands still
const MOST_LIVE := 10
const RISE_M := 350.0                # a building nearer than this goes up floor by floor
const STEP_S := 0.6
const CYCLE := 58.0
const STILL_M := 500.0               # metres: what stands still is drawn in squares of the town this size

var W                                # the world (world.gd)
var parts := {}                      # name -> [mesh, its own transform]
var paint: StandardMaterial3D
var moved := 0                      # how often a job has changed (car_walls.gd)
var jobs := {}                       # bbl -> the job as it stands (raise)
var still := {}                      # square -> {part -> MultiMeshInstance3D}
var live := {}                       # bbl -> {part -> MultiMeshInstance3D}
var _stale := {}                     # squares to lay out again -> from which frame on
var sun: DirectionalLight3D           # whose shadows count as seen (city.gd _shadow_step)
var resting := false                 # the clock runs or a desk is open: only what is going up goes on
var posed := false                   # a picture (the Build desk's block): nothing moves at all
var clock := 0.0
var _near := []                      # the jobs that move
var _near_at := Vector3.INF
var _begun := -1                     # when the game first told of its lots: the sites of one just opened stand at once


func begin(from = null) -> void:
	if not parts.is_empty(): return
	if from != null and not from.parts.is_empty():
		parts = from.parts
		paint = from.paint
		return
	for k in PARTS: _part(k, "res://kit/%s.glb" % k)
	for k in VEHICLES: _part(k, "res://life/%s.glb" % k)
	paint = StandardMaterial3D.new()
	paint.vertex_color_use_as_albedo = true
	paint.roughness = 0.55
	paint.metallic = 0.25


func _part(k: String, path: String) -> void:
	var p: Array = W._load_prop(path)
	if not p.is_empty(): parts[k] = p[0]


static func way(az: float) -> Basis:
	return Basis(Vector3.UP, az - PI * 0.5)


static func g3(v: Vector2, h: float) -> Vector3:
	return Vector3(v.x, h, -v.y)


# from `a` to `b`, `t` thick
static func bar(a: Vector3, b: Vector3, t: float) -> Transform3D:
	var d := b - a
	var l := maxf(d.length(), 0.01)
	var z := -d / l
	var x := (Vector3.UP if absf(z.y) < 0.99 else Vector3.RIGHT).cross(z).normalized()
	return Transform3D(Basis(x * t, z.cross(x) * t, z * l), a)


# ------------------------------------------------------------------------------------------------------- the kerb
# The kerb before a lot: {at, along, out, far, front}; the lot's edge nearest one, `out` to the street. Empty for none.
func kerb(lot: PackedVector2Array) -> Dictionary:
	var best := {}
	for i in lot.size():
		var p: Vector2 = lot[i]; var q: Vector2 = lot[(i + 1) % lot.size()]
		var l := p.distance_to(q)
		if l < 5.0: continue
		var k := _kerb_by((p + q) * 0.5)
		if k.is_empty() or k.far > 12.0 or (not best.is_empty() and k.far - minf(l, 40.0) * 0.05 >= best.far - minf(best.front, 40.0) * 0.05): continue
		var along := (q - p) / l
		var out := Vector2(along.y, -along.x)
		if (k.at - (p + q) * 0.5).dot(out) < 0.0: continue
		best = {"at": k.at, "along": along, "out": out, "far": k.far, "front": l}
	return best


var _kerbs := {}                     # what _kerb_by found, by the point asked for: the kerbs stay as they are for a town's life
var _kerbs_of := [null, -1]
func _kerb_by(m: Vector2) -> Dictionary:
	if not is_same(_kerbs_of[0], W.curb_cells) or _kerbs_of[1] != W.curb_cells.size():
		_kerbs.clear()
		_kerbs_of = [W.curb_cells, W.curb_cells.size()]
	if _kerbs.has(m): return _kerbs[m]
	var best := {}
	var far := INF
	var k := Vector2i(floori(m.x / 40.0), floori(m.y / 40.0))
	for dx in [-1, 0, 1]:
		for dy in [-1, 0, 1]:
			for sg in W.curb_cells.get(k + Vector2i(dx, dy), []):
				var at: Vector2 = Geometry2D.get_closest_point_to_segment(m, sg[0], sg[1])
				var d := m.distance_to(at)
				if d < far:
					far = d
					best = {"at": at, "far": d}
	_kerbs[m] = best
	return best


# --------------------------------------------------------------------------------------------------- where it stands
# Where a tower crane's mast goes on this building, before its floors are drawn: {at, half, scale, inside, wall}.
# `ring` is its highest part's outline, `bay` the distance between its columns.
func mast_place(bbl: String, lot: PackedVector2Array, ring: PackedVector2Array, bay: float) -> Dictionary:
	var c: Vector2 = W._centroid(ring)
	var span := 0.0
	for v in ring: span = maxf(span, v.distance_to(c))
	var scale := 0.7 if span < 14.0 else (0.85 if span < 24.0 else 1.0)
	var half := scale + 0.35
	var best := {}
	var most := -INF
	for i in ring.size():
		var p := ring[i]; var q := ring[(i + 1) % ring.size()]
		var l := p.distance_to(q)
		if l < half * 2.0 + 1.5: continue
		var n := maxi(1, roundi(l / bay))
		var along := (q - p) / l
		var out := Vector2(along.y, -along.x)
		var wall := p.lerp(q, (n / 2 + 0.5) / n)
		var rear: float = clampf(_kerb_by(wall).get("far", 20.0), 0.0, 20.0) * 0.12
		var at := wall + out * (half + 1.4)
		if _inside(at, lot, half + 0.15):
			var score := 10.0 + rear + minf(l, 30.0) * 0.05
			if score > most:
				most = score
				best = {"at": at, "half": half, "scale": scale, "inside": false, "wall": wall, "out": out}
		at = wall - out * (half + 0.3)
		if Geometry2D.is_point_in_polygon(at, ring):
			var score := rear + minf(l, 30.0) * 0.05
			if score > most:
				most = score
				best = {"at": at, "half": half, "scale": scale, "inside": true, "wall": wall, "out": out}
	return best


static func _inside(at: Vector2, ring: PackedVector2Array, by: float) -> bool:
	if not Geometry2D.is_point_in_polygon(at, ring): return false
	for i in ring.size():
		if Geometry2D.get_closest_point_to_segment(at, ring[i], ring[(i + 1) % ring.size()]).distance_to(at) < by: return false
	return true


# A floor with the bay the mast stands in left open: the plate in two halves about the mast, less its square, so that
# an opening in the middle needs no hole in a polygon.
static func opened(ring: PackedVector2Array, at: Vector2, out: Vector2, half: float) -> Array:
	if not Geometry2D.is_point_in_polygon(at, ring): return [ring]
	var side := out.orthogonal()
	var sq := PackedVector2Array([at - out * half - side * half, at + out * (half + 0.9) - side * half, at + out * (half + 0.9) + side * half, at - out * half + side * half])
	var plates := []
	for s in [-1.0, 1.0]:
		var far := 400.0
		var part := PackedVector2Array([at - out * far, at + out * far, at + out * far + side * s * far, at - out * far + side * s * far])
		for piece in Geometry2D.intersect_polygons(ring, part):
			for left in Geometry2D.clip_polygons(piece, sq):
				if left.size() >= 3 and not Geometry2D.is_polygon_clockwise(left): plates.append(left)
	return plates


# ------------------------------------------------------------------------------------------------- what stands round it
# What an arm at `c` has to clear, by direction: a list of (metres away, height) for each of BINS.
func skyline(bbl: String, c: Vector2, reach: float) -> Array:
	var bins := []
	for i in BINS: bins.append(PackedVector2Array())
	if W.bidx.is_empty(): W._bidx_build()
	var seen := {}
	var near := Rect2(c - Vector2(reach, reach), Vector2(reach, reach) * 2.0)
	for cx in range(floori(near.position.x / 30.0), floori(near.end.x / 30.0) + 1):
		for cy in range(floori(near.position.y / 30.0), floori(near.end.y / 30.0) + 1):
			for v in W.bidx.get(Vector2i(cx, cy), []):
				if seen.has(v[5]) or v[3] == bbl or W.dyn.has(v[3]): continue
				seen[v[5]] = true
				_shade(bins, c, reach, v[0], v[2])
	for other in _lots_by(bbl, c, reach):
		var it = W.dyn.get(other)
		if it == null or other == bbl or float(it.get("h", 0.0)) <= 0.0: continue
		_shade(bins, c, reach, W._footing(it, W.lot_ring[other]), float(it.h))
	return bins.map(_outline)


# what counts of a direction: nothing behind something as high and nearer
static func _outline(points: PackedVector2Array) -> PackedVector2Array:
	points.sort()
	var out := PackedVector2Array()
	for p in points:
		if out.is_empty() or p.y > out[-1].y: out.append(p)
	return out


# what the town round a crane is, in as few numbers as tell one month's from the next
func _town_round(bbl: String, c: Vector2) -> int:
	var out := []
	for other in _lots_by(bbl, c, 60.0):
		var it = W.dyn.get(other)
		if it != null: out.append([other, it.get("h", 0.0), it.get("fp"), it.get("fill")])
	return hash(out)


var _by_lot := {}
func _lots_by(bbl: String, c: Vector2, reach: float) -> Array:
	if reach > 100.0:      # (the tour's camera, once)
		return W.lot_ring.keys().filter(func(o): return not W.lot_ring[o].is_empty() and W.lot_ring[o][0].distance_to(c) < reach + 50.0)
	if not _by_lot.has(bbl):
		var out := []
		for other in W.lot_ring:
			var r: PackedVector2Array = W.lot_ring[other]
			if not r.is_empty() and r[0].distance_squared_to(c) < 130.0 * 130.0: out.append(other)
		_by_lot[bbl] = out
	return _by_lot[bbl]


func _shade(bins: Array, c: Vector2, reach: float, ring: PackedVector2Array, top: float) -> void:
	for i in ring.size():
		var a := ring[i]; var b := ring[(i + 1) % ring.size()]
		if Geometry2D.get_closest_point_to_segment(c, a, b).distance_to(c) > reach: continue
		var n := maxi(1, ceili(a.distance_to(b) / 2.5))
		for k in n:
			var v := a.lerp(b, float(k) / n) - c
			var d := maxf(v.length(), 0.5)
			if d > reach: continue
			# (as wide as the arm is, and half the distance to the next point)
			var wide := ceili(atan2(2.2, d) / TAU * BINS)
			var at := roundi(v.angle() / TAU * BINS)
			for j in range(at - wide, at + wide + 1): bins[posmod(j, BINS)].append(Vector2(d, top))


# The least tilt (radians) an arm `long` metres on a mast of `mast` metres needs in each direction; INF where it may not
# point. A flat arm has no tilt to give: 0 or INF.
func _tilts(j: Dictionary, mast: float) -> PackedFloat32Array:
	var out := PackedFloat32Array()
	out.resize(BINS)
	var foot: float = mast + 1.0
	var s: float = j.scale
	var flat: bool = j.kind == "flat"
	var tail: float = 3.2 if j.kind == "truck" else (11.8 if flat else 6.9) * s
	var held := []                   # the directions its short end cannot go
	for i in BINS:
		var hit := false
		for o in j.around[i]:
			if o.x < tail and o.y > mast - 0.5: hit = true; break
		held.append(hit)
	for i in BINS:
		var az := TAU * i / BINS
		var tilt := 0.0 if flat else deg_to_rad(18.0)
		if held[(i + BINS / 2) % BINS]: tilt = INF
		for o in j.around[i]:
			if is_inf(tilt): break
			if o.y + OVER <= foot: continue
			if flat:
				if o.x < j.long + 1.0: tilt = INF
				continue
			while o.x < j.long * cos(tilt) + 1.5 and foot + (o.x - 1.0) * tan(tilt) < o.y + OVER:
				tilt += deg_to_rad(4.0)
				if tilt > deg_to_rad(STEEPEST): tilt = INF; break
		for n in j.rivals:
			var turn := cos(az - n.y)
			var mine: float = n.x * 0.5 - 1.0
			if -turn * tail > mine: tilt = INF
			if is_inf(tilt) or turn <= 0.0: continue
			if flat:
				if j.long * turn > mine: tilt = INF
			elif mine <= 0.0 or j.long * cos(deg_to_rad(STEEPEST)) * turn > mine: tilt = INF
			else: tilt = maxf(tilt, acos(clampf(mine / (j.long * turn), 0.0, 1.0)))
		out[i] = tilt
	return out


static func _bin(az: float) -> int:
	return posmod(roundi(az / TAU * BINS), BINS)


# the turn from `a` to `b` that stays where the arm may point, as an angle to add to `a`; INF for none. `most`: the
# steepest tilt on the way comes back in it
func _turn(tilts: PackedFloat32Array, a: float, b: float, most: Array) -> float:
	var short := angle_difference(a, b)
	for turn in [short, short - signf(short if short != 0.0 else 1.0) * TAU]:
		var n := maxi(1, ceili(absf(turn) / TAU * BINS))
		var worst := 0.0
		for k in n + 1: worst = maxf(worst, tilts[_bin(a + turn * k / n)])
		if not is_inf(worst):
			most[0] = worst
			return turn
	return INF


# metres out the hook hangs with the arm at `tilt`, and back
static func _out(j: Dictionary, tilt: float) -> float:
	return 1.3 * j.scale + j.long * cos(tilt)

static func _tilt_for(j: Dictionary, r: float, least: float) -> float:
	return clampf(acos(clampf((r - 1.3 * j.scale) / j.long, 0.0, 1.0)), least, deg_to_rad(STEEPEST + 2.0))


# The crane for a job: its kind and arm once, its mast and where it may swing each time the building or its neighbours change.
# (Most months nothing that decides this has changed: then `was`, the same job a month ago, is what it still is.)
func _fit(j: Dictionary, was := {}) -> void:
	if not j.has("at"): return
	var ring: PackedVector2Array = j.plate
	var reach := 0.0
	for v in ring: reach = maxf(reach, v.distance_to(j.at))
	j.rivals = []
	for other in jobs:
		var o: Dictionary = jobs[other]
		if other == j.bbl or not o.has("at") or o.get("going", false): continue
		var d: float = j.at.distance_to(o.at)
		if d < 115.0: j.rivals.append(Vector2(maxf(d, 0.1), (o.at - j.at).angle()))
	var piece: float = 9.0 * j.scale      # it climbs three pieces of mast at a time
	var of := [j.at, _town_round(j.bbl, j.at)]
	var fits := [of, j.rivals, reach, j.h, 0.0 if j.kind == "truck" else ceilf((j.top + 12.0) / piece), 0.0 if j.kind == "truck" else ceilf((maxf(j.top, 5.0) + 9.0) / piece)]
	if was.get("fits") == fits:
		for k in ["fits", "of", "around", "kind", "long", "mast", "tilts"]: j[k] = was[k]
		_work(j)
		return
	j.fits = fits
	j.around = was.around if was.get("of") == of and was.kind != "truck" and j.kind != "truck" else skyline(j.bbl, j.at, 60.0)
	j.of = of
	if j.kind == "truck":
		# (its boom goes over its own building's edge as well)
		var over := []
		for i in BINS: over.append(j.around[i].duplicate())
		_shade(over, j.at, 60.0, j.foot, j.h - 5.0)
		j.around = over
		j.mast = 1.6
		j.long = 46.0
		var mid: Vector2 = W._centroid(ring) - j.at
		var least := _tilts(j, j.mast)[_bin(mid.angle())]
		if not is_inf(least): j.long = clampf(mid.length() / cos(least), 14.0, 46.0)
		j.tilts = _tilts(j, j.mast)
		_work(j)
		return
	# as high as a flat arm has to be to go round: if the building ends up higher than that, it gets one
	var s: float = j.scale
	j.long = clampf(ceilf((reach + 1.5) / (5.0 * s)) * 5.0 * s, 14.0, 55.0)
	var clear := 0.0
	for i in BINS:
		for o in j.around[i]:
			if o.x < maxf(j.long + 1.0, 11.8 * s): clear = maxf(clear, o.y + OVER)
	j.kind = "flat" if clear <= minf(j.h + 14.0, 55.0) else "luffer"
	if j.kind == "flat":
		j.mast = maxf(clear, ceilf((j.top + 12.0) / piece) * piece)
		j.tilts = _tilts(j, j.mast)
	else:
		j.long = clampf(ceilf((reach * 1.08 + 1.5) / (5.0 * s)) * 5.0 * s, 15.0, 55.0)
		j.mast = ceilf((maxf(j.top, 5.0) + 9.0) / piece) * piece
		var best := {}
		for k in 9:                        # higher until it has room to swing over its own building
			var tilts := _tilts(j, j.mast + k * piece)
			var free := 0
			for t in tilts: free += int(not is_inf(t))
			if best.is_empty() or free > best.free + 2: best = {"free": free, "tilts": tilts, "mast": j.mast + k * piece}
			if free >= BINS / 3 and not is_inf(tilts[_bin((W._centroid(ring) - j.at).angle())]): break
		j.mast = best.mast
		j.tilts = best.tilts
	_work(j)


# Its round: from the truck at the kerb to a few places on the deck, each by a way it may swing.
func _work(j: Dictionary) -> void:
	j.lifts = []
	var from := []
	if j.has("bay"): from.append([j.bay, 1.3])
	for k in 8:
		var p: Vector2 = j.lot[k % j.lot.size()].lerp(W._centroid(j.lot), 0.12 if k < j.lot.size() else 0.3)
		if not Geometry2D.is_point_in_polygon(p, j.plate): from.append([p, 0.3])
	for p in j.spots: from.append([p, j.deck])
	var least := func(p: Vector2) -> float:
		var v: Vector2 = p - j.at
		var t: float = j.tilts[_bin(v.angle())]
		if is_inf(t) or v.length() < 4.0 * j.scale or v.length() > (j.long - 1.0 if j.kind == "flat" else _out(j, t)): return INF
		return t
	for a in from:
		if is_inf(least.call(a[0])): continue
		var az: float = (a[0] - j.at).angle()
		for p in j.spots:
			if a[0].distance_to(p) < 5.0 or is_inf(least.call(p)): continue
			var most := [0.0]
			var turn := _turn(j.tilts, az, (p - j.at).angle(), most)
			if is_inf(turn): continue
			j.lifts.append({"az": az, "r0": a[0].distance_to(j.at), "z0": a[1], "turn": turn, "r1": p.distance_to(j.at), "tilt": most[0]})
		if not j.lifts.is_empty(): break
	if j.lifts.is_empty(): _hemmed(j)
	# where it waits: the middle of the widest part it may point to
	var run := 0; var widest := -1
	for i in BINS * 2:
		run = 0 if is_inf(j.tilts[i % BINS]) else mini(run + 1, BINS)
		if run > widest:
			widest = run
			j.rest_az = TAU * (i - run / 2) / BINS
	j.rest_tilt = 0.0
	for i in BINS:
		if _bin(j.rest_az) == i: j.rest_tilt = j.tilts[i]
	j.can = widest > 0


# A crane hemmed in: none of the usual places is where it may swing. It works in what is open to it then, between any two
# places there on its own lot: the ground beside the building or the deck, as far apart as they come.
func _hemmed(j: Dictionary) -> void:
	var runs := []                       # the directions open to it, each run in one piece
	var shut := -1
	for i in BINS:
		if is_inf(j.tilts[i]): shut = i; break
	var run := []
	for k in range(1, BINS + 1):
		var i := (maxi(shut, 0) + k) % BINS
		if not is_inf(j.tilts[i]): run.append(i)
		if (is_inf(j.tilts[i]) or k == BINS) and not run.is_empty():
			runs.append(run)
			run = []
	runs.sort_custom(func(a, b): return a.size() > b.size())
	for open: Array in runs:
		var decks := []; var grounds := []       # [direction, metres out]
		var tilt := 0.0
		for i in open: tilt = maxf(tilt, j.tilts[i])
		var reach: float = j.long - 1.0 if j.kind == "flat" else _out(j, tilt)
		for i in open:
			var az: float = TAU * i / BINS
			var r: float = 3.6 * j.scale
			while r <= reach:
				var p: Vector2 = j.at + Vector2.from_angle(az) * r
				if _inside(p, j.plate, 0.9):
					if not j.has("core") or p.distance_to(j.core[0]) > j.core[1] * 0.75 + 0.8: decks.append([az, r])
				elif not Geometry2D.is_point_in_polygon(p, j.foot) and _inside(p, j.lot, 0.9): grounds.append([az, r])
				r += 1.5
		for from in [grounds, decks]:
			var most := 2.5
			var best := []
			for a in from:
				for b in decks:
					var far: float = (Vector2.from_angle(a[0]) * a[1]).distance_to(Vector2.from_angle(b[0]) * b[1])
					if far > most:
						most = far
						best = [a, b]
			if best.is_empty(): continue
			var a: Array = best[0]; var b: Array = best[1]
			var worst := [0.0]
			var turn := _turn(j.tilts, a[0], b[0], worst)
			if is_inf(turn): continue
			j.lifts.append({"az": a[0], "r0": a[1], "z0": 0.3 if from == grounds else float(j.deck), "turn": turn, "r1": b[1], "tilt": worst[0]})
			return


# ------------------------------------------------------------------------------------------------------------- a job
# world.gd _job_site: this is how far the building has got. `d`: lot, plate (its highest part's outline), h, top (the frame),
# deck (the floor they work on), floors, prog, stopped, steel, place (mast_place), pit, core [middle, side], seed.
func raise(bbl: String, d: Dictionary) -> void:
	begin()
	var was: Dictionary = jobs.get(bbl, {})
	var j := d
	j.bbl = bbl
	j.shown = float(was.get("shown", -1.0))
	j.mast = 0.0
	j.kerb = kerb(j.lot)
	j.spots = _spots(j)
	_dress(j)
	if j.prog >= 0.1 and j.prog < 0.9:
		if j.floors <= TRUCK_FLOORS:
			if not j.kerb.is_empty() and j.prog >= 0.14:
				j.kind = "truck"
				j.scale = 1.0
				j.at = j.stand
		elif not d.get("mast_at", {}).is_empty():
			j.kind = "tower"
			j.scale = d.mast_at.scale
			j.at = d.mast_at.at
	jobs[bbl] = j
	if j.has("at"):
		_fit(j, was)
		if not was.has("at") or was.at != j.at: _others(j)
		if not j.can or is_zero_approx(j.long) or j.lifts.is_empty():      # (nowhere to lift from at all: no crane)
			_no_crane(j)
	if not j.has("at") and was.has("at") and was.kind != "truck" and _seen(was.at):
		# taken down: it goes piece by piece
		for k in ["at", "kind", "scale", "long", "tilts", "lifts", "rest_az", "rest_tilt", "can", "around", "rivals"]: j[k] = was[k]
		j.going = true
		j.mast = 0.0
	elif j.has("at") and (j.shown < 0.0 or was.get("going", false)):
		j.shown = 0.0 if not _early() and _seen(j.at) and j.kind != "truck" else j.mast
	if j.has("at") and not _seen(j.at): j.shown = j.mast
	if not was.is_empty(): _touch(was)
	_touch(j)


func _no_crane(j: Dictionary) -> void:
	j.erase("at")


func _early() -> bool:
	if _begun < 0: _begun = Time.get_ticks_msec()
	return posed or Time.get_ticks_msec() - _begun < 4000


func _seen(at: Vector2, far := 700.0) -> bool:
	var cam := get_viewport().get_camera_3d() if is_inside_tree() else null
	return cam != null and not posed and cam.global_position.distance_to(g3(at, 0.0)) < far


# the cranes near one that came or went share the ground anew
func _others(j: Dictionary) -> void:
	for other in jobs:
		var o: Dictionary = jobs[other]
		if other != j.bbl and o.has("at") and not o.get("going", false) and o.at.distance_to(j.at) < 115.0:
			_fit(o, o.duplicate())
			if not o.can or o.lifts.is_empty(): _no_crane(o)
			_touch(o)


func drop(bbl: String) -> void:
	lifted.erase(bbl)
	_by_lot.erase(bbl)
	_held.erase(bbl)
	_posed_at.erase(bbl)
	if not jobs.has(bbl): return
	var was: Dictionary = jobs[bbl]
	jobs.erase(bbl)
	if was.has("at"): _others(was)
	_touch(was)


# what is no longer a site (world.gd set_dyn). One that stands keeps its crane until it goes itself (world.gd site_goes).
func keep(dyn: Dictionary) -> void:
	_early()
	for bbl in jobs.keys():
		if W._apart(dyn.get(bbl)): continue
		steps.erase(bbl)
		if not W.sites_up.has(bbl): drop(bbl)
	for bbl in steps.keys():
		if not jobs.has(bbl): steps.erase(bbl)


# This job changed: its square is laid out again, not the whole town's kit (a month brings some thirty jobs, a few a frame).
func _touch(j: Dictionary) -> void:
	moved += 1
	_near_at = Vector3.INF
	_live_due = true
	# (in fast months a site or two a frame: those out of reach of a close look wait for each other)
	var at := _square(j)
	_stale[at] = mini(_stale.get(at, 1 << 40), 0 if posed or _near.has(j.bbl) else Engine.get_process_frames() + 6)


# Places on the deck to work and to set things down: clear of its edge, the core and the mast.
func _spots(j: Dictionary) -> PackedVector2Array:
	var out := PackedVector2Array()
	var ring: PackedVector2Array = j.plate
	var box := Rect2(ring[0], Vector2.ZERO)
	for v in ring: box = box.expand(v)
	for i in 60:
		var p := box.position + Vector2(W._h("%s%dx" % [j.bbl, i]), W._h("%s%dy" % [j.bbl, i])) * box.size
		if not _inside(p, ring, 1.6): continue
		if j.has("core") and p.distance_to(j.core[0]) < j.core[1] * 0.75 + 1.2: continue
		var place: Dictionary = j.get("mast_at", {})
		if not place.is_empty() and p.distance_to(place.at) < place.half + 1.6: continue
		out.append(p)
		if out.size() >= 14: break
	if out.is_empty(): out.append(W._centroid(ring))
	return out


# What stands on the site and at its kerb until the next month: [part, Transform3D]; and the crew that moves.
func _dress(j: Dictionary) -> void:
	var list := []
	var bbl: String = j.bbl
	var prog: float = j.prog
	var working: bool = not j.stopped
	var ground: float = W.KERB_H + 0.03
	var hs: float = W._h(bbl + "trucks")
	var k: Dictionary = j.kerb
	if not k.is_empty():
		# along the kerb before the lot, one behind another: what the work needs this month, as far as the frontage goes
		var row := []
		if working and prog >= 0.14 and prog < 0.9 and j.floors <= TRUCK_FLOORS: row.append(["", 12.5])
		if working and prog < 0.1: row.append(["site_dumper", 9.5])
		elif working and prog < 0.74 and not j.steel: row.append(["site_pump" if j.floors > 2 else "car_mixer", 10.5])
		elif working and prog < 0.74: row.append(["car_mixer", 9.5])
		if working and prog >= 0.1 and prog < 0.97: row.append(["car_truck", 9.5])
		if prog < 0.97: row.append(["site_dumpster", 7.5])
		var room: float = maxf(k.front + 8.0, 22.0)
		var long := 0.0
		var fits := []
		for r in row:
			if long + r[1] > room and not fits.is_empty(): continue
			fits.append(r); long += r[1]
		var fwd: Vector2 = k.along if hs < 0.5 else -k.along
		var x := -long * 0.5
		for r in fits:
			var at: Vector2 = k.at + k.out * 1.5 + k.along * (x + r[1] * 0.5)
			x += r[1]
			if r[0] == "":
				j.stand = at + k.out * 0.3
				j.stand_way = fwd.angle()
			else: list.append([r[0], Transform3D(way(fwd.angle()), g3(at, 0.15))])
			if r[0] == "car_truck": j.bay = at
		if not j.has("stand"): j.stand = k.at + k.out * 1.8; j.stand_way = fwd.angle()
	# the site office and the toilet along the lot's longest edge, inside the hoarding, where the building leaves room
	var lot: PackedVector2Array = j.lot
	if working and prog < 0.9 and not j.has("pit"):
		for part in [["site_trailer", 2.2, 6.0], ["site_toilet", 1.0, 1.0], ["site_lumber", 1.3, 1.6], ["site_pallets", 1.1, 2.2]]:
			for i in lot.size():
				var p: Vector2 = lot[i]; var q: Vector2 = lot[(i + 1) % lot.size()]
				var l := p.distance_to(q)
				if l < part[2] * 2.0 + 2.0: continue
				var t := (q - p) / l
				var at: Vector2 = p + t * (part[2] + 1.0 + (0.0 if part[0] == "site_trailer" else 7.0 + 2.6 * list.size())) - Vector2(t.y, -t.x) * (part[1] + 0.5)
				if not _free(j, at, t, part[1], part[2]): continue
				list.append([part[0], Transform3D(way(t.angle()), g3(at, ground))])
				break
	j.crew = []
	if working and not j.has("pit") and prog < 0.92 and j.deck >= 0.0:
		var n := clampi(int(W._area(j.plate) / 70.0), 2, 7)
		var spots: PackedVector2Array = j.spots
		for i in mini(n, spots.size()):
			var a := spots[i]
			var b := a
			for o in spots:
				if o != a and o.distance_to(a) < 9.0 and _inside((o + a) * 0.5, j.plate, 0.8) and not (j.has("core") and ((o + a) * 0.5).distance_to(j.core[0]) < j.core[1] * 0.8): b = o
			j.crew.append([a, b, W._h("%screw%d" % [bbl, i])])
		# stacks on the deck, turned with the building
		if j.deck > 1.0 and prog < 0.8:
			var turn: float = (j.lot[1] - j.lot[0]).angle()
			var kinds := ["site_beams", "site_lumber"] if j.steel else ["site_lumber", "site_pallets"]
			for i in 2:
				for p in spots:
					var wide := 4.4 if kinds[i] == "site_beams" else 2.9
					if not _inside(p, j.plate, wide): continue
					if j.has("core") and p.distance_to(j.core[0]) < j.core[1] * 0.75 + wide: continue
					if not j.get("mast_at", {}).is_empty() and p.distance_to(j.mast_at.at) < wide + 1.5: continue
					if list.any(func(x): return x[0] == "site_beams" and Vector2(x[1].origin.x, -x[1].origin.z).distance_to(p) < 7.0): continue
					list.append([kinds[i], Transform3D(way(turn), g3(p, j.deck + 0.03))])
					break
	# topped out: the tree and the flag on the highest corner
	if working and prog >= 0.74 and prog < 0.86 and j.floors > 1 and j.has("plate"):
		var c: Vector2 = W._centroid(j.plate)
		j.flag = g3(j.plate[0].lerp(c, 0.12), j.top + 0.1)
		list.append(["site_topping", Transform3D(Basis(), j.flag)])
	_hoist(j, list)
	j.list = list


func _free(j: Dictionary, at: Vector2, t: Vector2, wide: float, long: float) -> bool:
	for a in [-1.0, 0.0, 1.0]:
		for b in [-1.0, 1.0]:
			var p: Vector2 = at + t * long * a + t.orthogonal() * wide * b
			if not Geometry2D.is_point_in_polygon(p, j.lot) or Geometry2D.is_point_in_polygon(p, j.foot): return false
			if not j.get("mast_at", {}).is_empty() and p.distance_to(j.mast_at.at) < j.mast_at.half + 1.0: return false
	return true


# The hoist up the side of a building of eight floors or more, where the lot leaves it 3.5 m.
func _hoist(j: Dictionary, list: Array) -> void:
	if j.floors < 8 or j.top < 7.0 or j.prog >= 0.94: return
	var ring: PackedVector2Array = j.plate
	for i in ring.size():
		var p := ring[i]; var q := ring[(i + 1) % ring.size()]
		var l := p.distance_to(q)
		if l < 9.0: continue
		var t := (q - p) / l
		var out := Vector2(t.y, -t.x)
		for f in [0.25, 0.75, 0.5]:
			var at := p.lerp(q, f) + out * 1.65
			if not _inside(at, j.lot, 1.0) or not Geometry2D.is_point_in_polygon(at + t.rotated(0.0) * 2.4, j.lot): continue
			if Geometry2D.is_point_in_polygon(at, j.foot): continue
			if not j.get("mast_at", {}).is_empty() and at.distance_to(j.mast_at.at) < j.mast_at.half + 4.5: continue
			var b := way(out.angle())
			for k in int(j.top / 3.0) + 1: list.append(["site_hoist", Transform3D(b, g3(at, k * 3.0 + 0.1))])
			j.lift_car = [at, b]
			return


# ---------------------------------------------------------------------------------------------------------- the pose
static func _ease(t: float, a: float, b: float) -> float:
	return smoothstep(a, b, t)


# the crane as it is at `t` seconds: [az, metres out, hook's height, what hangs on it]
func _pose(j: Dictionary, t: float) -> Array:
	var tip: float = j.shown + 1.0 * j.scale
	if j.lifts.is_empty() or j.stopped or j.get("going", false) or j.shown < j.mast * 0.6:
		var az: float = j.rest_az
		var tilt: float = maxf(j.rest_tilt, deg_to_rad(48.0))
		if j.kind == "flat": return [az, minf(6.0, j.long - 2.0), tip - 4.0, ""]
		return [az, _out(j, tilt), tip + sin(tilt) * j.long - 5.0, ""]
	t += j.seed * CYCLE * 7.0
	var n := int(t / CYCLE)
	var u := fmod(t, CYCLE)
	var l: Dictionary = j.lifts[(n * 5 + int(j.seed * 97.0)) % j.lifts.size()]
	var what: String = "load_steel" if j.steel else ["load_skip", "load_steel"][n % 2]
	if j.skin > 0 and n % 3 != 0: what = "load_panel"
	var out_u := _ease(u, 14.0, 26.0) - _ease(u, 42.0, 51.0)
	var az: float = l.az + l.turn * out_u
	var over: float = minf(minf(l.r0, l.r1), _out(j, l.tilt)) if j.kind != "flat" else minf(l.r0, l.r1)
	var r: float
	if j.kind == "flat": r = lerpf(l.r0, l.r1, out_u)
	elif u < 20.0: r = lerpf(l.r0, over, _ease(u, 4.0, 13.5))
	elif u < 39.0: r = lerpf(over, l.r1, _ease(u, 26.0, 33.0))
	elif u < 46.0: r = lerpf(l.r1, over, _ease(u, 36.0, 42.0))
	else: r = lerpf(over, l.r0, _ease(u, 51.0, 57.0))
	var tip_z := tip
	if j.kind != "flat": tip_z += sin(_tilt_for(j, r, 0.0)) * j.long
	var deep: float = LOAD_DEEP[what]
	var high: float = minf(tip_z - 2.5, maxf(j.top + 6.0 + deep, tip - 1.5))
	var z0: float = l.z0 + deep
	var z1: float = j.deck + deep + 0.1
	var z: float
	if u < 20.0: z = lerpf(z0, high, _ease(u, 3.5, 14.0))
	elif u < 39.0: z = lerpf(high, z1, _ease(u, 25.0, 34.0))
	elif u < 46.0: z = lerpf(z1, high, _ease(u, 36.0, 42.0))
	else: z = lerpf(high, z0, _ease(u, 50.0, 58.0))
	return [az, r, minf(z, tip_z - 2.0), what if u > 1.5 and u < 35.0 else ""]


func _add(into: Dictionary, part: String, x: Transform3D) -> void:
	if not into.has(part): into[part] = []
	into[part].append(x)


# A crane never jumps: when its round changes under it (a new floor, a job stopped) it goes over to the new one at its own
# pace, and stays as steep as the way there needs.
var _held := {}                      # bbl -> [az, metres out, hook's height, the clock then]
func _follow(j: Dictionary, pose: Array) -> void:
	var h: Array = _held.get(j.bbl, [])
	if h.is_empty() or absf(clock - h[3]) > 2.0:
		_held[j.bbl] = [pose[0], pose[1], pose[2], clock]
		return
	var dt: float = clock - h[3]
	h[3] = clock
	var gap := angle_difference(h[0], pose[0])
	if absf(gap) > 0.12:
		var way_round := _turn(j.tilts, h[0], pose[0], [0.0])
		if not is_inf(way_round): gap = way_round
	h[0] += clampf(gap, -0.45 * dt, 0.45 * dt)
	h[1] = move_toward(h[1], pose[1], 7.0 * dt)
	h[2] = move_toward(h[2], pose[2], 9.0 * dt)
	if absf(gap) > 0.12 or absf(h[2] - pose[2]) > 3.0: pose[3] = ""
	pose[0] = h[0]
	pose[1] = h[1]
	if j.kind != "flat":
		var need: float = j.tilts[_bin(h[0])]
		if not is_inf(need): pose[1] = minf(pose[1], _out(j, need))
	pose[2] = h[2]


# What of a crane stands: its mast, what ties it to the building, a truck crane's truck. It is laid out once, while the
# rest is posed every frame; only a crane on its way up or down takes all of it along.
func _put_mast(into: Dictionary, j: Dictionary) -> void:
	var s: float = j.scale
	var foot := g3(j.at, 0.0)
	if j.kind == "truck":
		_add(into, "truck_base", Transform3D(way(j.stand_way), foot + Vector3(0, 0.15, 0)))
		return
	var up: float = 3.0 * s
	var y: float = j.shown - up
	var mast := way(j.square).scaled(Vector3(s, s, s))
	while y > -up:
		_add(into, "crane_mast", Transform3D(mast, foot + Vector3(0, y, 0)))
		y -= up
	# a mast beside the building is held to it every 18 m
	var place: Dictionary = j.get("mast_at", {})
	if place.is_empty() or place.inside: return
	y = 14.0
	while y < minf(j.top - 1.0, j.shown - 6.0):
		var at := foot + Vector3(0, y, 0)
		_add(into, "crane_collar", Transform3D(way(j.square).scaled(Vector3(s, s, s)), at))
		var side: Vector2 = place.out.orthogonal() * s
		for x in [-1.0, 1.0]: _add(into, "crane_rope", bar(at + g3(side * x * 1.2, 0.0), g3(place.wall - place.out * 0.5 + side * x * 1.8, y), 0.2))
		y += 18.0


func _climbing(j: Dictionary) -> bool:
	return absf(j.shown - j.mast) >= 0.01


func _put_crane(into: Dictionary, j: Dictionary, t: float, moving := false) -> void:
	var s: float = j.scale
	var foot := g3(j.at, 0.0)
	var pose := _pose(j, t)
	if moving: _follow(j, pose)
	var b := way(pose[0])
	var big := b.scaled(Vector3(s, s, s))
	var head := foot + Vector3(0, j.shown, 0)
	var ahead := -b.z
	var tip: Vector3
	if j.kind == "truck":
		var tilt := _tilt_for(j, pose[1], 0.0)
		_add(into, "truck_house", Transform3D(b, head))
		var arm := ahead * cos(tilt) + Vector3.UP * sin(tilt)
		var root := head + Vector3(0, 1.3, 0) + b.x * 0.35
		tip = root + arm * j.long
		for k in 4:
			var a: float = 0.0 if k == 0 else j.long * (k * 0.25 - 0.02)
			var x := bar(root + arm * a, root + arm * j.long * (k + 1) * 0.25, 0.78 - k * 0.13)
			_add(into, "truck_boom", x)
	else:
		if j.kind == "flat":
			_add(into, "crane_head", Transform3D(big, head))
			var base := head + Vector3(0, 0.75 * s, 0)
			var n := int(round(j.long / (5.0 * s)))
			for k in n: _add(into, "crane_jib", Transform3D(big, base + ahead * (1.0 + k * 5.0) * s))
			_add(into, "crane_jibend", Transform3D(big, base + ahead * (1.0 + n * 5.0) * s))
			var apex := head + Vector3(0, 7.7 * s, 0)
			for f in [0.36, 0.76]:
				_add(into, "crane_rope", bar(apex, base + ahead * j.long * f + Vector3(0, 1.25 * s, 0), 0.09))
			tip = base + ahead * pose[1]
			_add(into, "crane_trolley", Transform3D(big, tip))
			tip.y -= 0.25 * s
		else:
			_add(into, "crane_luffer", Transform3D(big, head))
			var tilt := _tilt_for(j, pose[1], 0.0)
			var root := head + Vector3(0, 1.5 * s, 0) + ahead * 1.3 * s
			var arm := ahead * cos(tilt) + Vector3.UP * sin(tilt)
			var lean := (b * Basis(Vector3.RIGHT, tilt)).scaled(Vector3(s, s, s))
			var n := maxi(1, int(round((j.long - 2.6 * s) / (5.0 * s))))
			var piece: float = (j.long - 2.6 * s) / n
			var stretch := lean * Basis.from_scale(Vector3(1, 1, piece / (5.0 * s)))
			for k in n: _add(into, "crane_boom", Transform3D(stretch, root + arm * piece * k))
			_add(into, "crane_boomend", Transform3D(lean, root + arm * piece * n))
			tip = root + arm * j.long
			var apex := head + Vector3(0, 9.3 * s, 0) - ahead * 2.6 * s
			for x in [-0.4, 0.4]: _add(into, "crane_rope", bar(apex + b.x * x * s, root + arm * (j.long - 2.0 * s) + b.x * x * s, 0.08))
	# the hook swings a little behind the arm
	var hook := Vector3(tip.x, maxf(pose[2], 1.0), tip.z)
	var sway := sin(t * 1.1 + j.seed * 9.0) * minf(0.02 * (tip.y - hook.y), 0.35)
	hook += b.x * sway
	for x in [-0.14, 0.14]: _add(into, "crane_rope", bar(tip + b.x * x, hook + b.x * x + Vector3(0, -0.1, 0), 0.05))
	_add(into, "crane_hook", Transform3D(b, hook))
	if pose[3] != "": _add(into, pose[3], Transform3D(way(j.square + sway * 0.4), hook + Vector3(0, -1.3, 0)))


# the crew, the hoist's car, the placing boom, the digger, the flag
func _put_crew(into: Dictionary, j: Dictionary, t: float) -> void:
	for c in j.crew:
		var a: Vector2 = c[0]; var b: Vector2 = c[1]
		var walk := maxf(a.distance_to(b) / 1.2, 0.1)
		var turn: float = 9.0 + c[2] * 6.0
		var u := fmod(t + c[2] * 100.0, (walk + turn) * 2.0)
		var back := u > walk + turn
		if back: u -= walk + turn
		var from := b if back else a
		var to := a if back else b
		var at := to
		var part := "site_worker_bend" if c[2] < 0.6 or back else "site_worker_wave"
		var face: float = c[2] * TAU + (2.0 if back else 0.0)
		if u < walk and a != b:
			at = from.lerp(to, u / walk)
			face = (to - from).angle()
			part = "site_worker_walk"
		var bob := absf(sin(u * 5.0)) * 0.05 if part == "site_worker_walk" else 0.0
		var x := way(face)
		_add(into, part, Transform3D(x, g3(at, j.deck + 0.03 + bob)))
	if j.has("lift_car"):
		var u := 0.0
		if not j.stopped:
			var n := int(t / 26.0 + j.seed * 50.0)
			var s := fmod(t + j.seed * 1300.0, 26.0)
			var stop: float = floorf((0.4 + 0.6 * W._h("%s%d" % [j.bbl, n])) * j.top / W.FLOOR_M) * W.FLOOR_M
			u = stop * (_ease(s, 3.0, 11.0) - _ease(s, 15.0, 23.0))
		_add(into, "site_hoistcar", Transform3D(j.lift_car[1], g3(j.lift_car[0], u + 0.2)))
	if j.has("placer") and not j.stopped:
		_add(into, "site_placer", Transform3D(way(j.placer[1] + sin(t * 0.13 + j.seed * 6.0) * 0.9).scaled(Vector3.ONE * j.placer[2]), g3(j.placer[0], j.deck + 0.03)))
	if j.has("digger"):
		var d: Array = j.digger
		var u := fmod(t + j.seed * 40.0, 16.0)
		var turn := (_ease(u, 4.0, 7.0) - _ease(u, 10.0, 13.0)) * 1.9 if not j.stopped else 0.0
		_add(into, "digger_base", Transform3D(way(d[1]), d[0]))
		_add(into, "digger_top", Transform3D(way(d[1] + turn), d[0]))
	if j.has("flag"):
		var b := way(0.6 + sin(t * 1.7) * 0.16)
		_add(into, "site_flag", Transform3D(b, j.flag + Vector3(2.2, 5.0, 0)))


# ------------------------------------------------------------------------------------------------- drawn, frame by frame
const LongFrames := preload("res://long_frames.gd")

func _process(delta: float) -> void:
	if W == null or (jobs.is_empty() and still.is_empty() and live.is_empty() and wrecks.is_empty()): return
	var t := Time.get_ticks_usec()
	_frame_work(minf(delta, 0.1))
	LongFrames.add("building sites", t)


func _frame_work(delta: float) -> void:
	for bbl in jobs.keys():
		var j: Dictionary = jobs[bbl]
		if not j.has("at") or not _climbing(j):
			if j.get("going", false):
				_no_crane(j)
				j.going = false
				_others_at(j)
				_touch(j)
			continue
		# up or down with what there is to do, so that a tall one takes no longer than a low one
		j.shown = move_toward(j.shown, j.mast, delta * maxf(5.0, absf(j.mast - j.shown) * 0.9))
		_live_due = true
		if not _climbing(j) or not _near.has(bbl): _stale[_square(j)] = 0         # (it stands: its mast is laid out with the rest)
	_step(delta)
	_lower(delta)
	_wreck(delta)
	if not resting and not posed: clock += delta
	_choose()
	if not _stale.is_empty(): _stand_still()
	if not _near.is_empty() or _live_due: _move()


func _others_at(j: Dictionary) -> void:
	for o in jobs.values():
		if o.has("at") and o.lot[0].distance_to(j.lot[0]) < 160.0:
			_fit(o)
			if not o.can or o.lifts.is_empty(): _no_crane(o)
			_touch(o)


var _live_due := false
var _posed_at := {}                  # bbl -> the clock as one that moves was last posed

func _choose() -> void:
	var cam := get_viewport().get_camera_3d()
	if cam == null or posed: return
	var eye := cam.global_position
	if eye.distance_to(_near_at) < 20.0: return
	_near_at = eye
	var by := []
	for bbl in jobs:
		var j: Dictionary = jobs[bbl]
		var d := eye.distance_to(g3(j.lot[0], minf(eye.y, j.top)))
		if d < NEAR_M: by.append([d, bbl])
	by.sort()
	var now := by.slice(0, MOST_LIVE).map(func(x): return x[1])
	now.sort()
	if now != _near:
		for bbl in now + _near:      # (only the squares of those that begin or stop moving)
			if jobs.has(bbl) and now.has(bbl) != _near.has(bbl): _stale[_square(jobs[bbl])] = 0
		_near = now


static func _square(j: Dictionary) -> Vector2i:
	return Vector2i((j.lot[0] / STILL_M).floor())


# everything that does not move: the kit of every site, the masts, and whole cranes and crews of those far off
func _stand_still() -> void:
	var lists := {}
	for at in _stale.keys():
		if _stale[at] > Engine.get_process_frames(): continue
		lists[at] = {}
		_stale.erase(at)
	if lists.is_empty(): return
	_live_due = true
	for bbl in jobs:
		var j: Dictionary = jobs[bbl]
		if not lists.has(_square(j)): continue
		var x: Dictionary = lists[_square(j)]
		for p in j.list: _add(x, p[0], p[1])
		var moves := _near.has(bbl)
		if j.has("at") and not (moves and _climbing(j)): _put_mast(x, j)
		if moves: continue
		if j.has("at"): _put_crane(x, j, 20.0 * j.seed)
		_put_crew(x, j, 20.0 * j.seed)
	for at in lists: _draw(still, at, lists[at])


# those near the camera, each as it is now; one that is out of the picture, and whose shadow is, waits as it was
func _move() -> void:
	var all := _live_due
	_live_due = false
	var seen := _seer()
	for bbl in live.keys():
		if not _near.has(bbl) and bbl != "": _draw(live, bbl, {})
	for bbl in _near:
		if not jobs.has(bbl): continue
		var j: Dictionary = jobs[bbl]
		if not all and (_posed_at.get(bbl, -1.0) == clock or not _in_picture(j, seen)): continue      # (the clock stands: so does it)
		_posed_at[bbl] = clock
		var x := {}
		if j.has("at"):
			if _climbing(j): _put_mast(x, j)
			_put_crane(x, j, clock, true)
		_put_crew(x, j, clock)
		_draw(live, bbl, x)
	if wrecks.is_empty() and not live.has(""): return
	var x := {}
	for w in wrecks:
		if w.top > 4.0:
			var b := way(w.turn + sin(clock * 1.5) * 0.5).scaled(Vector3.ONE * 0.6)
			_add(x, "digger_base", Transform3D(way(w.turn).scaled(Vector3.ONE * 0.6), g3(w.at, w.top)))
			_add(x, "digger_top", Transform3D(b, g3(w.at, w.top)))
	_draw(live, "", x)


# the picture's edges and the way the sun's light goes, for _in_picture; [] where there is no telling
func _seer() -> Array:
	var cam := get_viewport().get_camera_3d()
	if cam == null or not is_instance_valid(sun): return []
	return [cam.get_frustum(), -sun.global_basis.z]


# Could any of a site, or of the shadow it throws, be in the picture? A box round all its crane reaches, drawn out along the
# sunlight down to the ground, against the picture's edges. When in doubt, yes.
func _in_picture(j: Dictionary, seen: Array) -> bool:
	if seen.is_empty(): return true
	var tall: float = maxf(j.top, j.get("shown", 0.0)) + float(j.get("long", 0.0)) + 25.0
	var wide: float = float(j.get("long", 0.0)) + 45.0
	var mid: Vector2 = j.get("at", j.lot[0])
	var box := AABB(g3(mid, -5.0) - Vector3(wide, 0, wide), Vector3(wide * 2.0, tall, wide * 2.0))
	var light: Vector3 = seen[1]
	if light.y > -0.05: return true
	box = box.merge(AABB(box.position + Vector3(light.x, 0, light.z) * (tall / -light.y), box.size))
	for edge: Plane in seen[0]:
		if edge.distance_to(box.get_support(-edge.normal)) > 0.0: return false
	return true


func _draw(set_of: Dictionary, key: Variant, lists: Dictionary) -> void:
	if not set_of.has(key):
		if lists.is_empty(): return
		set_of[key] = {}
	var into: Dictionary = set_of[key]
	if lists.is_empty():
		for part in into: into[part].queue_free()
		set_of.erase(key)
		return
	for part in into: into[part].visible = lists.has(part)
	for part in lists:
		if not parts.has(part): continue
		var list: Array = lists[part]
		if not into.has(part):
			var mmi := MultiMeshInstance3D.new()
			mmi.multimesh = MultiMesh.new()
			mmi.multimesh.transform_format = MultiMesh.TRANSFORM_3D
			mmi.multimesh.mesh = parts[part][0]
			mmi.material_override = paint
			mmi.gi_mode = GeometryInstance3D.GI_MODE_DISABLED
			# (its box is its own instances', which Godot measures: so what is out of the picture is not drawn, and what is
			# far takes the mesh's own lighter levels, here twice as late as Godot would, under half a pixel off)
			mmi.lod_bias = 2.0
			add_child(mmi)
			into[part] = mmi
		var mm: MultiMesh = into[part].multimesh
		if mm.instance_count < list.size(): mm.instance_count = maxi(8, list.size() * 3 / 2)
		mm.visible_instance_count = list.size()
		var own: Transform3D = parts[part][1]
		for i in list.size(): mm.set_instance_transform(i, list[i] * own)




# ------------------------------------------------------------------------------------- going up floor by floor
# A month near the camera is not one jump: the building is drawn again for each floor it gained, and what is new comes
# down into place from above as if off the hook (world.gd _job_site puts it in `lifted`).
var steps := {}                      # bbl -> [the progress drawn, those still to draw, seconds to the next]
var lifted := {}                     # bbl -> an MB: the newest floor, kept apart from the rest
var _coming := []                    # [node, seconds]

# world.gd set_dyn: this job had got to `was` and now to `now`. (Floors of the month before not seen yet come all at once: in fast
# months they would add up, and the building fall ever further behind.)
func went_on(bbl: String, was: float, now: float, floors: int, steel: bool) -> void:
	steps.erase(bbl)
	var lot: PackedVector2Array = W.lot_ring.get(bbl, PackedVector2Array())
	if now <= was or lot.is_empty() or _early() or steps.size() >= 4 or not _seen(lot[0], RISE_M): return
	var stops := []
	var last: Vector3i = W._site_levels(was, floors, steel)
	for k in range(1, 25):
		var p := lerpf(was, now, k / 24.0)
		var at: Vector3i = W._site_levels(p, floors, steel)
		if at != last or k == 24:
			stops.append(p)
			last = at
	if stops.size() > 4: stops = range(1, 5).map(func(i): return stops[stops.size() * i / 4 - 1])
	if stops.size() < 2 and now - was < 0.004: return
	steps[bbl] = [stops.pop_front(), stops, STEP_S]


# A month on, and it looks no different: what is left to come of the month before comes now.
func catch_up(bbl: String) -> void:
	if not steps.has(bbl) or steps[bbl][1].is_empty(): return
	steps.erase(bbl)
	W._queue_cell(W.SITE + bbl)


func drawn(bbl: String, prog: float) -> float:
	return minf(steps[bbl][0], prog) if steps.has(bbl) else prog


func _step(delta: float) -> void:
	for bbl in steps.keys():
		var s: Array = steps[bbl]
		s[2] -= delta
		if s[2] > 0.0 or W.cells_due_set.has(W.SITE + bbl): continue
		if s[1].is_empty():
			steps.erase(bbl)
			continue
		s[0] = s[1].pop_front()
		s[2] = STEP_S
		W._queue_cell(W.SITE + bbl)
	if not lapse.is_empty(): _lapse_step(delta)


func newest(bbl: String) -> bool:
	return steps.has(bbl) or lapse.get("bbl", "") == bbl


# world.gd _cell_stands: the site's new mesh is up; its newest floor comes down onto it
func lower(bbl: String, onto: Node3D) -> void:
	if not lifted.has(bbl): return
	var mi := MeshInstance3D.new()
	mi.mesh = lifted[bbl].commit()
	lifted.erase(bbl)
	onto.add_child(mi)
	mi.position.y = 7.0
	_coming.append([mi, 0.0])


func _lower(delta: float) -> void:
	for c in _coming.duplicate():
		c[1] += delta
		if not is_instance_valid(c[0]) or c[1] >= 0.55:
			if is_instance_valid(c[0]): c[0].position.y = 0.0
			_coming.erase(c)
			continue
		c[0].position.y = 7.0 * pow(1.0 - c[1] / 0.55, 2.0)


# ------------------------------------------------------------------------------------------------ the old building goes
# What stood there comes down behind netting, floor by floor, with a digger on top and dust round it.
var wrecks := []                     # {levels: [[node, top]], at, top, turn, wait, dust}

func wreck(bbl: String, vols: Array) -> void:      # vols: [outline, from, to]
	if vols.is_empty() or _early() or wrecks.size() >= 3 or not _seen(vols[0][0][0], 600.0): return
	begin()
	var tall := 0.0
	var at: Vector2 = W._centroid(vols[0][0])
	for v in vols:
		if v[2] > tall:
			tall = v[2]
			at = W._centroid(v[0])
	if tall < 3.0: return
	var n := clampi(roundi(tall / W.FLOOR_M), 1, 16)
	var node := Node3D.new()
	add_child(node)
	var levels := []
	for k in n:
		var z0 := tall * k / n
		var z1 := tall * (k + 1) / n
		var mb = W.MB.new()
		for v in vols:
			if v[1] > z0 + 0.5 or v[2] < z1 - 0.5: continue
			var ring: PackedVector2Array = W._ccw(v[0])
			W._prism(mb, W._site_mat("slab"), ring, z1 - 0.35, z1)
			for inner in Geometry2D.offset_polygon(ring, -0.4): W._prism(mb, W._site_mat("column"), W._ccw(inner), z0, z1 - 0.35, false)
			for outer in Geometry2D.offset_polygon(ring, 0.9): W._prism(mb, W._site_mat("scaffold"), W._ccw(outer), z0, z1 + 0.8, false, Vector2(0.4, 1000.0))
		var mi := MeshInstance3D.new()
		mi.mesh = mb.commit()
		node.add_child(mi)
		levels.append([mi, z1])
	wrecks.append({"bbl": bbl, "node": node, "levels": levels, "at": at, "top": tall, "turn": W._h(bbl) * TAU, "wait": 1.4, "dust": _dust(node, vols[0][0])})


func _dust(under: Node3D, ring: PackedVector2Array) -> CPUParticles3D:
	var p := CPUParticles3D.new()
	var q := QuadMesh.new()
	q.size = Vector2(7, 7)
	var m := StandardMaterial3D.new()
	m.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	m.billboard_mode = BaseMaterial3D.BILLBOARD_PARTICLES
	m.billboard_keep_scale = true      # (without it the puffs not yet thrown up stand in the middle at full size)
	m.vertex_color_use_as_albedo = true
	m.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	var g := Gradient.new()
	g.colors = PackedColorArray([Color(1, 1, 1, 0.5), Color(1, 1, 1, 0.0)])
	var t := GradientTexture2D.new()
	t.gradient = g
	t.fill = GradientTexture2D.FILL_RADIAL
	t.fill_from = Vector2(0.5, 0.5)
	t.fill_to = Vector2(0.98, 0.5)
	m.albedo_texture = t
	q.material = m
	p.mesh = q
	p.amount = 40
	p.lifetime = 2.6
	p.emission_shape = CPUParticles3D.EMISSION_SHAPE_BOX
	p.emission_box_extents = Vector3(sqrt(W._area(ring)) * 0.5, 0.6, sqrt(W._area(ring)) * 0.5)
	p.direction = Vector3.UP
	p.spread = 70.0
	p.initial_velocity_min = 0.6
	p.initial_velocity_max = 2.4
	p.gravity = Vector3(0.5, -0.7, 0.2)
	p.scale_amount_min = 0.7
	p.scale_amount_max = 1.6
	p.color = Color(0.72, 0.67, 0.6, 0.55)
	var fade := Gradient.new()
	fade.colors = PackedColorArray([Color(1, 1, 1, 0.9), Color(1, 1, 1, 0.0)])
	p.color_ramp = fade
	p.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	under.add_child(p)
	return p


func _wreck(delta: float) -> void:
	for w in wrecks.duplicate():
		w.wait -= delta
		_live_due = true
		if w.levels.is_empty():
			w.dust.emitting = false
			if w.wait <= 0.0:
				w.node.queue_free()
				wrecks.erase(w)
			continue
		w.dust.position = g3(w.at, w.top)
		if w.wait > 0.0: continue
		w.levels.pop_back()[0].queue_free()
		w.top = w.levels[-1][1] if not w.levels.is_empty() else 0.0
		w.wait = 0.38 if not w.levels.is_empty() else 2.6


# ----------------------------------------------------------------------------------------------------- the time-lapse
# A finished building put up again before the player's eyes, from the hole to the opening, in about fifteen seconds. Only
# what is drawn changes; the month's next message ends it.
signal lapsed(bbl: String)
var lapse := {}                      # {bbl, item, prog, wait}

func play(bbl: String) -> bool:
	var it = W.dyn.get(bbl)
	if not lapse.is_empty() or not it is Dictionary or it.get("cons", false) or float(it.get("h", 0.0)) <= 0.0: return false
	if W.lot_ring.get(bbl, PackedVector2Array()).size() < 3: return false
	lapse = {"bbl": bbl, "item": it, "prog": 0.02, "wait": 0.9}
	_lapse_show()
	W._queue_cell(W.cell_of_bbl.get(bbl, ""))
	return true


func _lapse_show() -> void:
	var it: Dictionary = lapse.item.duplicate()
	it.cons = true
	it.fresh = false
	it.prog = lapse.prog
	W.dyn[lapse.bbl] = it
	W._queue_cell(W.SITE + lapse.bbl)


func _lapse_step(delta: float) -> void:
	lapse.wait -= delta
	if lapse.wait > 0.0 or W.cells_due_set.has(W.SITE + lapse.bbl): return
	var f := maxi(1, int(lapse.item.get("floors", 1)))
	lapse.prog += clampf(0.6 / f, 0.028, 0.06)
	lapse.wait = 0.45
	if lapse.prog >= 0.945: play_end()
	else: _lapse_show()


func play_end() -> void:
	if lapse.is_empty(): return
	var bbl: String = lapse.bbl
	W.dyn[bbl] = lapse.item
	lapse = {}
	W.site_over(bbl)
	W._queue_cell(W.cell_of_bbl.get(bbl, ""))
	if not W.sites_up.has(bbl): drop(bbl)
	lapsed.emit(bbl)
