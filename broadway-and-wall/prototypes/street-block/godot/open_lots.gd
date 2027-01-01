# THE OPEN LOTS OF THE PHOTOGRAPHIC LOOK, from High up (the other look, and Low and Medium, keep the gravel, weeds and fence of
# streets.gd). In New York an empty lot in the built town is in use: a car park, a contractor's yard, a site just cleared, the floor of
# what stood there, a garden of its neighbours, or brush that grew over it. Which one it is, and how worn, comes from the lot's own
# place on the map, so a town always looks the same. None of it is a building: a lot that is free still reads as free.
#
# Lists only (lay, on whatever thread streets.gd _yard runs); draw puts them into the meshes of its 150 m cell.
extends RefCounted

enum {WILD, CARS, STALLS, STORE, CLEARED, FLOOR, GARDEN, HEAP, BED, YARD}      # (as open_lot.gdshader has them)
const DEEP := 5.0            # metres: a parking bay
const AISLE := 6.0
const LIFT := 0.006          # the ground of a lot over its block's paving
const LAID := 0.014          # a row of bays over that
# What stands about, as a screen shows it: shipping containers, plywood round a site (the city asks for green; older ones are blue)
const BOXES := [Color(0.43, 0.22, 0.17), Color(0.18, 0.28, 0.38), Color(0.60, 0.59, 0.55), Color(0.22, 0.33, 0.28), Color(0.50, 0.35, 0.22), Color(0.34, 0.35, 0.37)]
const PLY := [Color(0.13, 0.27, 0.20), Color(0.13, 0.27, 0.20), Color(0.16, 0.29, 0.42), Color(0.58, 0.47, 0.33), Color(0.47, 0.48, 0.48)]
const STEEL := Color(0.50, 0.51, 0.52)
# Between two yards: cedar boards gone grey or stained, walls of brick, of concrete block, or of block under grey stucco
const BOARDS := [Color(0.43, 0.38, 0.32), Color(0.33, 0.25, 0.19), Color(0.50, 0.47, 0.42)]
const WALLS := [Color(0.43, 0.28, 0.22), Color(0.55, 0.53, 0.49), Color(0.60, 0.58, 0.53)]

var S                        # streets.gd
var _mat: ShaderMaterial


func _init(streets) -> void:
	S = streets


# ------------------------------------------------------------------ the same chances as in the shader (whole numbers: to the bit)

static func pick(x: int, y: int, salt: int) -> float:
	var h := (((x & 0xffffffff) * 73856093) & 0xffffffff) ^ (((y & 0xffffffff) * 19349663) & 0xffffffff) ^ ((salt * 83492791) & 0xffffffff)
	h = ((h ^ (h >> 13)) * 1274126177) & 0xffffffff
	h ^= h >> 16
	return float(h & 65535) / 65535.0


static func field(p: Vector2, salt: int) -> float:
	var x := floori(p.x); var y := floori(p.y)
	var f := Vector2(p.x - x, p.y - y)
	f = f * f * (Vector2(3.0, 3.0) - 2.0 * f)
	return lerpf(lerpf(pick(x, y, salt), pick(x + 1, y, salt), f.x), lerpf(pick(x, y + 1, salt), pick(x + 1, y + 1, salt), f.x), f.y)


# ------------------------------------------------------------------ what a lot is

# A lot as all of the below see it: its open ground, its street front (from `o` along `t`, in toward `v`), numbers of its own.
func _lot(ground: PackedVector2Array) -> Dictionary:
	var n := ground.size()
	var best := -1
	var long := 0.0
	var streets := []
	for i in n:
		var a := ground[i]; var b := ground[(i + 1) % n]
		var l := a.distance_to(b)
		if l < 2.0: continue
		var t := (b - a) / l
		var on: bool = S.on_footway((a + b) * 0.5 + Vector2(t.y, -t.x) * 0.8)
		if on: streets.append(i)
		if l + (1000.0 if on else 0.0) > long:
			long = l + (1000.0 if on else 0.0)
			best = i
	if best < 0: return {}
	var o := ground[best]
	var t := o.direction_to(ground[(best + 1) % n])
	var v := Vector2(-t.y, t.x)
	var lo := Vector2(INF, INF); var hi := -lo
	for p in ground:
		var q := Vector2((p - o).dot(t), (p - o).dot(v))
		lo = lo.min(q); hi = hi.max(q)
	var c: Vector2 = S.W._centroid(ground)
	# (its four longest sides, for the shader: what has gathered along them)
	var hull := Geometry2D.convex_hull(ground)
	var sides := []
	for i in hull.size() - 1:
		var e := hull[i + 1] - hull[i]
		sides.append([hull[i], -e.normalized().orthogonal(), e.length_squared()])
	sides.sort_custom(func(x, y): return x[2] > y[2])
	var own := roundi(S.hsh(c.x, c.y, 501) * 255.0)
	return {"ring": ground, "o": o, "t": t, "v": v, "lo": lo, "hi": hi, "c": c, "sides": sides.slice(0, 4), "streets": streets, "front": best, "own": own,
		"worn": S.hsh(c.x, c.y, 502), "more": S.hsh(c.x, c.y, 503), "area": absf(S.W._area(ground)), "gate": lerpf(lo.x, hi.x, 0.25 + 0.5 * S.hsh(c.x, c.y, 504)),
		"used": [], "gates": []}


func _chance(l: Dictionary, salt: int) -> float: return pick(l.own, roundi(l.c.x), 600 + salt)


# the yard of an empty lot, as streets.gd keeps it. `cleared`: a building of the game's came down here
func lay(polys: Array, cleared: bool) -> Dictionary:
	var y := {"items": [], "lawn": [], "parts": [], "solids": [], "machines": [], "grounds": [], "heaps": []}
	for ground: PackedVector2Array in polys:
		var l := _lot(ground)
		if l.is_empty(): continue
		l.gate = _way_in(l)
		var wide: float = minf(l.hi.x - l.lo.x, l.hi.y - l.lo.y)
		var h: float = S.hsh(l.c.x, l.c.y, 505)
		var kind := CLEARED
		if cleared: pass
		elif l.area < 60.0 or wide < 7.0: kind = WILD
		elif l.area < 240.0: kind = GARDEN if h < 0.34 else (WILD if h < 0.58 else (STORE if h < 0.80 else FLOOR))
		elif l.area < 560.0: kind = CARS if h < 0.40 else (STORE if h < 0.56 else (CLEARED if h < 0.68 else (GARDEN if h < 0.79 else (WILD if h < 0.91 else FLOOR))))
		else: kind = CARS if h < 0.48 else (STORE if h < 0.66 else (CLEARED if h < 0.80 else (WILD if h < 0.90 else FLOOR)))
		if kind == CARS and not _cars(y, l): kind = STORE
		match kind:
			CARS: pass
			STORE: _store(y, l)
			CLEARED: _cleared(y, l)
			FLOOR: _floor(y, l)
			GARDEN: _garden(y, l)
			_: _wild(y, l)
		y.grounds.append([ground, kind, l, 0.0])
	return y


# The gate is where the row of parked cars before the lot leaves the widest way, if that is wide enough to drive in.
func _way_in(l: Dictionary) -> float:
	var at: PackedFloat32Array = S.parked_before(l.o + l.t * l.lo.x, l.t, l.hi.x - l.lo.x)
	at.append_array([-3.0, l.hi.x - l.lo.x + 3.0])
	at.sort()
	var best := 9.5
	var gate: float = l.gate
	for i in at.size() - 1:
		var mid: float = clampf(0.5 * (at[i] + at[i + 1]), 3.4, maxf(l.hi.x - l.lo.x - 3.4, 3.4))
		if at[i + 1] - at[i] > best and minf(mid - at[i], at[i + 1] - mid) > 4.7:
			best = at[i + 1] - at[i]
			gate = l.lo.x + mid
	return gate


# is this outline on the lot, off the street and off all that stands there already? Then it does too, from now on.
func _room(l: Dictionary, r: PackedVector2Array, keep := true) -> bool:
	for p in r:
		if not Geometry2D.is_point_in_polygon(p, l.ring): return false
	if not Geometry2D.clip_polygons(r, l.ring).is_empty(): return false
	for u in l.used:
		if not Geometry2D.intersect_polygons(r, u).is_empty(): return false
	if keep: l.used.append(r)
	return true


# A place `wide` along and `deep` off one of the sides that no street passes: [its corner, along, in], or [] where none is left.
func _berth(l: Dictionary, wide: float, deep: float, salt: int, off := 0.5) -> Array:
	var n: int = l.ring.size()
	var first := int(_chance(l, salt) * n)
	var yard: bool = l.get("yard", false)
	for turn in (1 if yard else 2):
		for k in n:
			var i := (first + k) % n
			if i in l.streets: continue
			var a: Vector2 = l.ring[i]; var b: Vector2 = l.ring[(i + 1) % n]
			var long := a.distance_to(b)
			if long < wide + 1.0: continue
			var t := (b - a) / long
			var v := Vector2(-t.y, t.x)
			for s in (2 if yard else 4):
				var f := fposmod(_chance(l, salt + 1) + (0.43 if yard else 0.27) * s + 0.4 * turn, 1.0)
				var p := a + t * (0.5 + (long - wide - 1.0) * f) + v * off
				if yard and range(maxi(1, ceili(wide / 2.5))).any(func(j): return S.near_door(p + t * wide * (j + 0.5) / maxi(1, ceili(wide / 2.5)) + v * deep * 0.5, 2.6)): continue
				if _room(l, S._rect(p, t, wide, deep)): return [p, t, v]
	return []


# the way in from the gate stays clear
func _keep_way(l: Dictionary, wide: float, deep: float) -> void:
	l.used.append(S._rect(l.o + l.t * (l.gate - wide * 0.5) - l.v * 2.0, l.t, wide, deep + 2.0))


func _box(y: Dictionary, p: Vector2, t: Vector2, w: float, d: float, z: float, h: float, col: Color) -> void:
	S._pad(y.solids, p, t, w, d, z, "", col, h)


func _at(p: Vector2, yaw: float, z := 0.0) -> Transform3D:
	return Transform3D(Basis(Vector3.UP, yaw), S.g3(p.x, p.y, S.KERB_H + LIFT + z))


# Every side of a lot, in panels of 2.5 m of chain link: along the streets with a gap for the gate, and where the next lot is open too
# (either lot has that side; the one it runs east on puts up the fence).
func _mesh(y: Dictionary, l: Dictionary, gap: float, down := 0.0) -> void:
	var n: int = l.ring.size()
	for i in n:
		var a: Vector2 = l.ring[i]; var b: Vector2 = l.ring[(i + 1) % n]
		var long := a.distance_to(b)
		if long < 2.5: continue
		var t := (b - a) / long
		var out := Vector2(t.y, -t.x)
		if not i in l.streets and (t.x + 0.001 * t.y < 0.0 or S._built_at((a + b) * 0.5 + out * 1.2) > 0.0): continue
		var k := maxi(1, roundi((long - 0.4) / 2.5))
		var step := (long - 0.4) / k
		for j in k:
			var s := 0.2 + step * (j + 0.5)
			var q := a + t * s - out * 0.25
			if i == l.front and absf(s - l.gate) < gap * 0.5 + step * 0.4: continue
			if down > 0.0 and S.hsh(q.x, q.y, 511) < down: continue
			y.items.append(["chainlink", Transform3D(Basis(Vector3.UP, S._yaw_of(t)) * Basis.from_scale(Vector3(step / 2.5, 1.0, 1.0)), S.g3(q.x, q.y, S.KERB_H)), Color.WHITE])


# a steel rail on posts, or blocks of concrete, along the streets of a car park
func _rail(y: Dictionary, l: Dictionary, gap: float, blocks: bool) -> void:
	for i: int in l.streets:
		var a: Vector2 = l.ring[i]; var b: Vector2 = l.ring[(i + 1) % l.ring.size()]
		var long := a.distance_to(b)
		var t := (b - a) / long
		var v := Vector2(-t.y, t.x)
		var step := 3.05
		var s := 0.4
		while s + step < long:
			if i != l.front or absf(s + step * 0.5 - l.gate) > gap * 0.5 + step * 0.5:
				if blocks: _box(y, a + t * (s + 0.06) + v * 0.15, t, step - 0.12, 0.42, 0.0, 0.81, Color(0.64, 0.63, 0.59) * (0.9 + 0.14 * S.hsh(a.x + s, a.y, 512)))
				else:
					_box(y, a + t * s + v * 0.30, t, step, 0.07, 0.42, 0.30, STEEL)
					_box(y, a + t * s + v * 0.22, t, 0.12, 0.10, 0.0, 0.76, STEEL * 0.8)
			s += step


# painted plywood, 2.4 m high, round a site: along its streets, and where the next lot is open
func _hoarding(y: Dictionary, l: Dictionary, gap: float, col: Color) -> void:
	var n: int = l.ring.size()
	for i in n:
		var a: Vector2 = l.ring[i]; var b: Vector2 = l.ring[(i + 1) % n]
		var long := a.distance_to(b)
		if long < 2.0: continue
		var t := (b - a) / long
		var v := Vector2(-t.y, t.x)
		if not i in l.streets and S._built_at((a + b) * 0.5 - v * 1.2) > 0.0: continue
		var runs := [[0.15, long - 0.15]]
		if i == l.front: runs = [[0.15, l.gate - gap * 0.5], [l.gate + gap * 0.5, long - 0.15]]
		for r in runs:
			if r[1] - r[0] < 0.6: continue
			_box(y, a + t * r[0] + v * 0.16, t, r[1] - r[0], 0.06, 0.0, 2.40, col)
			_box(y, a + t * r[0] + v * 0.13, t, r[1] - r[0], 0.12, 2.40, 0.06, col * 0.8)
			var s: float = r[0] + 1.2
			while s < r[1] - 0.3:
				_box(y, a + t * s + v * 0.22, t, 0.07, 0.34, 0.0, 1.6, Color(0.40, 0.33, 0.24))      # (the struts behind it, one a sheet)
				s += 2.44


func _heap(y: Dictionary, l: Dictionary, p: Vector2, r: float, high: float, of: float) -> bool:
	var ring := PackedVector2Array()
	for k in 8: ring.append(p + Vector2.from_angle(TAU * k / 8.0) * r * 0.9)
	if not _room(l, ring): return false
	y.heaps.append([p, r, high, of, S.hsh(p.x, p.y, 520)])
	return true


func _machine(y: Dictionary, l: Dictionary, part: String, wide: float, long: float, salt: int, along := true) -> Array:
	# (its model lies along its own z: with its side, or its back, to one of the lot's)
	var b := _berth(l, long if along else wide, wide if along else long, salt, 0.7)
	if b.is_empty(): return []
	var mid: Vector2 = b[0] + b[1] * (long if along else wide) * 0.5 + b[2] * (wide if along else long) * 0.5
	var way: Vector2 = b[1] if along else b[2]
	if _chance(l, salt + 3) < 0.5 or part == "site_trailer": way = -way
	# (the site office's steps, 1.24 m wide, are on its own right: they lead into the lot)
	y.machines.append([part, _at(mid, S._yaw_of(way) - PI * 0.5).translated_local(Vector3(-0.62 if part == "site_trailer" else 0.0, 0.0, 0.0))])
	return [mid, way]


# what grows by itself against the sides, and where the shader has the ground green
func _weeds(y: Dictionary, l: Dictionary, per: float, wild := false) -> void:
	var z: float = S.KERB_H + LIFT - 0.01
	var step := 2.1 if wild else 2.9
	var x: float = l.lo.x + 0.6
	while x < l.hi.x:
		var d: float = l.lo.y + 0.6
		while d < l.hi.y:
			var q := Vector2(x, d)
			var a := pick(int(x * 10.0), int(d * 10.0), l.own + 40)
			var b := pick(int(x * 10.0), int(d * 10.0), l.own + 41)
			d += step
			var p: Vector2 = l.o + l.t * (q.x + (a - 0.5) * 1.8) + l.v * (q.y + (b - 0.5) * 1.8)
			if not Geometry2D.is_point_in_polygon(p, l.ring): continue
			var rim: float = S._edge_dist(p, l.ring)
			if rim < 0.5: continue
			if wild:
				var w := Vector2(p.x, -p.y)
				var drift: float = 0.62 * field(w / 8.7, l.own) + 0.38 * field(w / 3.1, l.own + 1) + 0.36 * (l.more - 0.5)
				if drift < 0.56: continue
				if drift > 0.66 and a < 0.42 and rim > 1.0:
					y.items.append(["weedbrush", Transform3D(Basis(Vector3.UP, b * TAU).scaled(Vector3.ONE * (0.8 + 1.1 * a)), S.g3(p.x, p.y, z)), Color(0.14 + 0.10 * b, 0.21 + 0.10 * a, 0.05)])
				else:
					y.items.append(["weeds_tall" if b < 0.6 else "grassmat", Transform3D(Basis(Vector3.UP, a * TAU).scaled(Vector3.ONE * (0.8 + 0.7 * b)), S.g3(p.x, p.y, z)), Color(0.17 + 0.13 * a, 0.27 + 0.06 * b, 0.08)])
			elif rim < 1.6 and a < per:
				var used := false
				for u in l.used: used = used or Geometry2D.is_point_in_polygon(p, u)
				if used: continue
				y.items.append(["weedbrush" if b < 0.35 else "weeds_tall", Transform3D(Basis(Vector3.UP, a * 40.0).scaled(Vector3.ONE * (0.6 + 0.6 * b)), S.g3(p.x, p.y, z)), Color(0.16 + 0.12 * b, 0.25 + 0.06 * a, 0.07)])
		x += step


# (a young locust's crown is 3.2 m from its trunk, a pear's 1.7: half a metre of it at most hangs over what stands `room` away)
func _tree(y: Dictionary, p: Vector2, big: float, room: float) -> void:
	var h: float = S.hsh(p.x, p.y, 530)
	var locust := h < 0.6 and room > 1.6
	big = minf(big, (room + 0.5) / (3.2 if locust else 1.7))
	y.items.append(["tree_locust_y" if locust else "tree_pear_y", Transform3D(Basis(Vector3.UP, h * TAU).scaled(Vector3.ONE * big), S.g3(p.x, p.y, S.KERB_H)), Color(0.94 + 0.14 * h, 1.0, 0.86)])


# ------------------------------------------------------------------ car parks

# Rows of bays with their backs to the lot's sides and to each other, and an aisle before each, along the street or in from it,
# whichever takes more cars. Nine bays in ten are taken, in some lots all.
func _cars(y: Dictionary, l: Dictionary) -> bool:
	var pitch := 2.55 + 0.2 * _chance(l, 1)
	var best := []
	var most := 0
	for axis in 2:
		var r: Vector2 = l.t if axis == 0 else l.v
		var s: Vector2 = l.v if axis == 0 else l.t
		var r0: float = l.lo.x if axis == 0 else l.lo.y; var r1: float = l.hi.x if axis == 0 else l.hi.y
		var s0: float = (l.lo.y if axis == 0 else l.lo.x) + 0.7; var s1: float = (l.hi.y if axis == 0 else l.hi.x) - 0.7
		var rows := []               # [where its back is, which way it opens]
		var aisles := 0
		var at := s0
		while at + DEEP + AISLE - 0.9 <= s1:
			rows.append([at, 1.0]); aisles += 1
			if at + 2.0 * DEEP + AISLE <= s1: rows.append([at + 2.0 * DEEP + AISLE, -1.0])
			at += 2.0 * DEEP + AISLE
		if rows.is_empty(): continue
		# (what is left over widens the aisles)
		var spare: float = maxf(s1 - rows[-1][0] - (0.0 if rows[-1][1] < 0.0 else DEEP + AISLE), 0.0) / aisles
		spare = minf(spare, 2.5)
		for i in rows.size(): rows[i][0] += spare * (floorf((i + 1) * 0.5))
		var gate: float = l.gate if axis == 0 else rows[0][0] + DEEP + (AISLE + spare) * 0.5
		var bays := []               # [row, its number along it]
		for i in rows.size():
			var back: float = rows[i][0]; var to: float = rows[i][1]
			var n := int((r1 - r0 - 1.2) / pitch)
			for k in n:
				var a := r0 + 0.6 + (r1 - r0 - 1.2 - n * pitch) * 0.5 + k * pitch
				if axis == 0 and i == 0 and a + pitch > gate - 2.9 and a < gate + 2.9: continue
				var ok := true
				for c: Array in [[a + 0.1, back], [a + pitch - 0.1, back], [a + 0.1, back + to * DEEP], [a + pitch - 0.1, back + to * DEEP]]:
					ok = ok and Geometry2D.is_point_in_polygon(l.o + r * c[0] + s * c[1], l.ring)
				if ok: bays.append([i, a])
		if bays.size() > most:
			most = bays.size()
			best = [r, s, rows, bays, gate]
	if most < 5: return false
	l.gate = best[4]
	var r: Vector2 = best[0]; var s: Vector2 = best[1]
	var full := 0.86 + 0.14 * _chance(l, 2)
	var strips := {}                 # row -> [[from, bays]]
	for b in best[3]:
		var runs: Array = strips.get_or_add(b[0], [])
		if runs.is_empty() or absf(runs[-1][0] + runs[-1][1] * pitch - b[1]) > 0.01: runs.append([b[1], 0])
		runs[-1][1] += 1
		var row: Array = best[2][b[0]]
		var mid: Vector2 = l.o + r * (b[1] + pitch * 0.5) + s * (row[0] + row[1] * (DEEP * 0.5 + 0.15))
		var h: float = S.hsh(mid.x, mid.y, 541)
		if h > full: continue
		var k: float = S.hsh(mid.y, mid.x, 542)
		var kind: String = S.CARS[int(k * S.CARS.size()) % S.CARS.size()]
		if kind == "car_van" and k > 0.94: kind = "car_suv"
		# (a van is 5.4 m long: it stands out into the aisle, or it would reach into the one behind it)
		mid += r * (S.hsh(mid.x, mid.y, 543) - 0.5) * 0.3 + s * ((S.hsh(mid.y, mid.x, 544) - 0.5) * 0.4 + row[1] * maxf(S._car_len(kind) * 0.5 + 0.2 - DEEP * 0.5 - 0.15, 0.0))
		# (three in four drove in nose first)
		var way: Vector2 = s * (-row[1] if fposmod(k * 7.0, 1.0) < 0.74 else row[1])
		y.items.append([kind, _at(mid, S._yaw_of(way) - PI * 0.5 + (h - 0.3) * 0.05), _paint(mid, kind)])
	for i in strips:
		for run in strips[i]: y.grounds.append([_strip(l, r, s, run[0], best[2][i], run[1] * pitch), STALLS, l, pitch, i * 11 + int(run[0])])
	# its keeper's booth by the gate, a fence or a rail to the street
	var p: Vector2 = l.o + l.t * (l.gate + 3.1) + l.v * 0.9
	if l.area > 420.0 and _chance(l, 3) < 0.7 and Geometry2D.is_point_in_polygon(p + l.t * 2.0 + l.v * 2.4, l.ring):
		for i in range(y.items.size() - 1, -1, -1):
			var at: Vector3 = y.items[i][1].origin
			if Vector2(at.x, -at.z).distance_to(p + l.t * 0.8 + l.v * 1.1) < 4.1: y.items.remove_at(i)
		var col: Color = [Color(0.80, 0.79, 0.74), Color(0.72, 0.56, 0.20), Color(0.22, 0.36, 0.50)][int(_chance(l, 4) * 2.99)]
		_box(y, p, l.t, 1.6, 2.2, 0.0, 1.0, col)
		_box(y, p + l.t * 0.04 + l.v * 0.04, l.t, 1.52, 2.12, 1.0, 1.05, Color(0.10, 0.13, 0.15))
		_box(y, p - l.t * 0.2 - l.v * 0.2, l.t, 2.0, 2.6, 2.05, 0.18, col)
	var how := _chance(l, 5)
	if how < 0.45: _mesh(y, l, 6.0)
	elif how < 0.85: _rail(y, l, 6.0, how > 0.7)
	_weeds(y, l, 0.10)
	return true


# a run of bays as an outline: its back first, from `from` on along r
func _strip(l: Dictionary, r: Vector2, s: Vector2, from: float, row: Array, long: float) -> PackedVector2Array:
	var a: Vector2 = l.o + r * from + s * row[0]
	return PackedVector2Array([a, a + r * long, a + r * long + s * row[1] * DEEP, a + s * row[1] * DEEP])


func _paint(at: Vector2, kind: String) -> Color:
	var h: float = S.hsh(at.x, at.y, 412)
	if kind == "car_van" and h < 0.6: return S.PAINTS[0][0]
	h = S.hsh(at.y, at.x, 413)
	for p in S.PAINTS:
		h -= p[1]
		if h < 0.0: return p[0]
	return S.PAINTS[0][0]


# ------------------------------------------------------------------ the others

# a contractor's or a mover's yard: containers, skips and trailers along its sides, trucks, stock, a pile of gravel
func _store(y: Dictionary, l: Dictionary) -> void:
	_keep_way(l, 5.0, minf(l.hi.y * 0.55, 14.0))
	_mesh(y, l, 6.0)
	var n := 1 + int(clampf(l.area / 240.0, 0.0, 4.0))
	for i in n:
		var h := _chance(l, 20 + i * 9)
		var long := 6.06 if h < 0.6 else 12.19
		var b := _berth(l, 2.44, long, 21 + i * 9, 0.35) if h < 0.3 else _berth(l, long, 2.44, 21 + i * 9, 0.35)
		if b.is_empty(): continue
		var col: Color = BOXES[int(fposmod(h * 17.0, 1.0) * BOXES.size())]
		for k in (2 if l.area > 420.0 and fposmod(h * 29.0, 1.0) < 0.3 else 1):
			if h < 0.3: _container(y, b[0], b[1], long, 2.59 * k, col)
			else: _container(y, b[0] + b[1] * long, b[2], long, 2.59 * k, col)
			col = BOXES[int(fposmod(h * 53.0, 1.0) * BOXES.size())]
	if l.area > 520.0: _fleet(y, l, false)
	if l.area > 900.0: _fleet(y, l, true)
	if _chance(l, 70) < 0.6: _machine(y, l, "site_dumpster", 2.6, 6.2, 71)
	if l.area > 380.0 and _chance(l, 74) < 0.5: _machine(y, l, "site_trailer", 3.9, 9.9, 75)
	if _chance(l, 78) < 0.5: _machine(y, l, "site_lumber", 1.3, 5.1, 79)
	for i in int(clampf(l.area / 260.0, 1.0, 4.0)):
		var h := _chance(l, 80 + i * 7)
		if h < 0.40: _machine(y, l, "car_truck", 2.9, 7.8, 81 + i * 7, h < 0.2)
		elif h < 0.55: _machine(y, l, "site_dumper", 2.7, 7.9, 81 + i * 7, false)
		else:
			var b := _berth(l, 2.6, 5.6, 82 + i * 7, 0.6)
			if b.is_empty(): continue
			var mid: Vector2 = b[0] + b[1] * 1.3 + b[2] * 2.8
			y.items.append(["car_van", _at(mid, S._yaw_of(b[2]) - PI * 0.5), _paint(mid, "car_van")])
	for i in 2 + int(l.area / 400.0):
		var h := _chance(l, 112 + i * 5)
		var b := _berth(l, 2.6, 4.4 if h < 0.7 else 7.2, 110 + i * 5, 0.4)
		if b.is_empty(): continue
		if h < 0.4: S._skids(y.solids, y.items, b[0], b[1], l.own + i, 3)
		elif h < 0.7: y.machines.append(["site_pallets", _at(b[0] + b[1] * 1.3 + b[2] * 2.1, S._yaw_of(b[2]))])
		else: y.machines.append(["site_beams", _at(b[0] + b[1] * 1.3 + b[2] * 3.6, S._yaw_of(b[1]), 0.02)])
	for i in 1 + int(l.more * 2.0):
		var b := _berth(l, 4.2, 4.2, 130 + i * 3, 0.2)
		if not b.is_empty(): y.heaps.append([b[0] + b[1] * 2.1 + b[2] * 2.1, 2.1, 1.1 + 0.5 * l.worn, [0.5, 0.9, 0.2][int(_chance(l, 131 + i * 3) * 2.99)], S.hsh(b[0].x, b[0].y, 520)])
	_weeds(y, l, 0.22)


# somebody's vans or trucks for the night, side by side: with their backs to the fence, or in a row across the yard
func _fleet(y: Dictionary, l: Dictionary, across: bool) -> void:
	var salt := 180 if across else 140
	var big := _chance(l, salt) < 0.4
	var wide := 3.5 if big else 2.9
	var deep := 8.0 if big else 6.3
	for n in [9, 7, 5, 4, 3]:
		var b := []
		if not across: b = _berth(l, n * wide, deep, salt + 1, 0.7)
		for f in ([0.5, 0.15, 0.85] if across else []):
			var p: Vector2 = l.o + l.t * lerpf(l.lo.x + 2.0, l.hi.x - 2.0 - n * wide, f) + l.v * l.hi.y * (0.38 + 0.24 * _chance(l, salt + 1))
			if b.is_empty() and l.hi.x - l.lo.x > n * wide + 4.0 and _room(l, S._rect(p, l.t, n * wide, deep)): b = [p, l.t, l.v]
		if b.is_empty(): continue
		for i in n:
			if _chance(l, salt + 3 + i) > 0.86: continue
			var mid: Vector2 = b[0] + b[1] * (i + 0.5) * wide + b[2] * (3.9 if big else 3.0 + 0.5 * _chance(l, salt + 13 + i))
			var at := _at(mid, S._yaw_of(b[2]) - PI * 0.5 + 0.04 * (_chance(l, salt + 23 + i) - 0.5))
			if big: y.machines.append(["car_truck", at])
			else: y.items.append(["car_van", at, S.PAINTS[0][0] if l.more < 0.75 else _paint(mid, "car_van")])
		return


# a container, `long` metres in from its corner p (with streets.gd's ribs: they show from the walk)
func _container(y: Dictionary, p: Vector2, across: Vector2, long: float, z: float, col: Color) -> void:
	S._freight(y.solids, p, across, col, z, long)


# what the wreckers left: plywood round it, piles of rubble and soil, now and then their machine
func _cleared(y: Dictionary, l: Dictionary) -> void:
	_keep_way(l, 5.0, minf(l.hi.y * 0.4, 9.0))
	_hoarding(y, l, 6.0, PLY[int(_chance(l, 10) * PLY.size())])
	if l.area > 330.0 and _chance(l, 11) < 0.6:
		var spot: Vector2 = l.c + l.t * (_chance(l, 12) - 0.5) * 6.0
		if _room(l, S._rect(spot - l.t * 3.6 - l.v * 2.0, l.t, 7.2, 4.0)):
			var turn := _chance(l, 13) * TAU
			y.machines.append(["digger_base", _at(spot, turn)])
			y.machines.append(["digger_top", _at(spot, turn + 0.9 * (_chance(l, 14) - 0.3))])
			_heap(y, l, spot + l.t * 6.6 * (1.0 if _chance(l, 15) < 0.5 else -1.0), 2.6, 1.7, 0.1)
	for i in 1 + int(clampf(l.area / 260.0, 0.0, 4.0) * (0.4 + _chance(l, 16))):
		var h := _chance(l, 30 + i * 4)
		var r := 1.7 + 1.9 * _chance(l, 31 + i * 4)
		var p: Vector2 = l.o + l.t * lerpf(l.lo.x + r, l.hi.x - r, _chance(l, 32 + i * 4)) + l.v * lerpf(l.hi.y * 0.3, l.hi.y - r, _chance(l, 33 + i * 4))
		_heap(y, l, p, r, r * (0.48 + 0.18 * h), 0.1 if h < 0.45 else (0.7 if h < 0.85 else 0.5))
	if _chance(l, 50) < 0.6: _machine(y, l, "site_dumpster", 2.6, 6.2, 51)
	if _chance(l, 66) < 0.5: _machine(y, l, "site_beams", 2.0, 7.0, 67)
	if _chance(l, 70) < 0.6: _machine(y, l, "site_pallets", 4.1, 1.2, 71, false)
	for i in int(3.0 * _chance(l, 74)): _machine(y, l, "site_lumber", 1.3, 5.1, 75 + i * 4)
	if _chance(l, 54) < 0.35: _machine(y, l, "site_toilet", 1.3, 1.3, 55)
	if l.area > 450.0 and _chance(l, 58) < 0.3: _machine(y, l, "site_trailer", 3.9, 9.9, 59)
	# (cones a metre high on either side of the way in, and a barrier across half of it)
	for i in 4 + int(4.0 * _chance(l, 90)):
		var p: Vector2 = l.o + l.t * (l.gate + (3.1 if i % 2 == 0 else -3.1) + _chance(l, 91 + i) - 0.5) + l.v * (0.9 + 1.5 * i + _chance(l, 101 + i))
		if _room(l, S._rect(p - l.t * 0.25 - l.v * 0.25, l.t, 0.5, 0.5)): y.items.append(["cone", _at(p, TAU * _chance(l, 111 + i)).scaled_local(Vector3(1.25, 2.1, 1.25)), Color.WHITE])
	if _chance(l, 89) < 0.6: y.items.append(["barrier", _at(l.o + l.t * (l.gate + 1.5) + l.v * 0.8, S._yaw_of(l.t)), Color.WHITE])
	for i in 3:
		var b := _berth(l, 2.0, 1.4, 62 + i * 2, 0.3)
		if not b.is_empty(): y.items.append(["rubble", Transform3D(Basis(Vector3.UP, S._yaw_of(b[1])).scaled(Vector3.ONE * (0.9 + 0.5 * l.more)), S.g3((b[0] + b[1] + b[2] * 0.7).x, (b[0] + b[1] + b[2] * 0.7).y, S.KERB_H)), Color.WHITE])
	_weeds(y, l, 0.05)


# the floor of a shop or a garage that is gone, a low wall of it standing here and there
func _floor(y: Dictionary, l: Dictionary) -> void:
	_keep_way(l, 4.0, 6.0)
	_mesh(y, l, 4.5, 0.04)
	var n: int = l.ring.size()
	for i in n:
		if i in l.streets: continue
		var a: Vector2 = l.ring[i]; var b: Vector2 = l.ring[(i + 1) % n]
		var long := a.distance_to(b)
		if long < 6.0 or S.hsh(a.x, a.y, 551) < 0.35: continue
		var t := (b - a) / long
		var s: float = 1.0 + 3.0 * S.hsh(a.y, a.x, 552)
		while s < long - 2.0:
			var k: float = S.hsh(a.x + s, a.y, 553)
			var w := minf(1.5 + 4.0 * k, long - s - 0.3)
			if k > 0.3: _box(y, a + t * s + Vector2(-t.y, t.x) * 0.1, t, w, 0.3, 0.0, 0.35 + 1.5 * fposmod(k * 7.0, 1.0), Color(0.44, 0.28, 0.21) * (0.9 + 0.3 * k))
			s += w + 0.02 + 1.5 * fposmod(k * 13.0, 1.0)
	if _chance(l, 40) < 0.4: _machine(y, l, "site_dumpster", 2.6, 6.2, 41)
	for i in int(4.0 * _chance(l, 44)):
		var b := _berth(l, 2.6, 5.4, 45 + i * 3, 0.5)
		if b.is_empty(): continue
		var mid: Vector2 = b[0] + b[1] * 1.3 + b[2] * 2.7
		var kind: String = S.CARS[int(S.hsh(mid.x, mid.y, 554) * S.CARS.size())]
		y.items.append([kind, _at(mid, S._yaw_of(b[2]) + PI * 0.5), _paint(mid, kind)])
	_weeds(y, l, 0.35)


func _wild(y: Dictionary, l: Dictionary) -> void:
	_mesh(y, l, 2.0, 0.12)
	_weeds(y, l, 0.0, true)
	var n := int(clampf(l.area / 160.0, 1.0, 9.0) * (0.3 + 0.9 * l.more))
	for i in n:
		var p: Vector2 = l.o + l.t * lerpf(l.lo.x + 1.5, l.hi.x - 1.5, _chance(l, 20 + i * 2)) + l.v * lerpf(l.hi.y * 0.25, l.hi.y - 1.2, sqrt(_chance(l, 21 + i * 2)))
		if not Geometry2D.is_point_in_polygon(p, l.ring): continue
		var room: float = S._edge_dist(p, l.ring)
		if room > 1.0: _tree(y, p, 0.45 + 0.5 * S.hsh(p.x, p.y, 531), room)
	for i in 2:
		var b := _berth(l, 2.0, 1.4, 62 + i * 2, 0.3)
		if b.is_empty(): continue
		var h := _chance(l, 64 + i)
		y.items.append([["rubble", "tyrepile", "pallet", "mattress"][int(h * 3.99)], Transform3D(Basis(Vector3.UP, S._yaw_of(b[1]) + h), S.g3((b[0] + b[1] + b[2] * 0.7).x, (b[0] + b[1] + b[2] * 0.7).y, S.KERB_H)), Color.WHITE])


# a garden of the neighbours': boxes of earth in rows with a path between each two, a shed, a tree or two
func _garden(y: Dictionary, l: Dictionary) -> void:
	_mesh(y, l, 1.6)
	var b := _berth(l, 3.2, 2.4, 10, 0.7)
	if not b.is_empty():
		var col: Color = [Color(0.52, 0.36, 0.24), Color(0.30, 0.42, 0.36), Color(0.60, 0.57, 0.50)][int(_chance(l, 12) * 2.99)]
		_box(y, b[0], b[1], 3.0, 2.2, 0.0, 2.1, col)
		_box(y, b[0] - b[1] * 0.15 - b[2] * 0.15, b[1], 3.3, 2.5, 2.1, 0.10, Color(0.30, 0.30, 0.31))
		_box(y, b[0] + b[1] * 3.05 + b[2] * 0.3, b[1], 0.6, 0.6, 0.0, 0.95, Color(0.14, 0.30, 0.48))
	_keep_way(l, 1.5, l.hi.y * 0.5)
	for i in 2:
		var p: Vector2 = l.o + l.t * lerpf(l.lo.x + 2.0, l.hi.x - 2.0, _chance(l, 14 + i)) + l.v * lerpf(l.hi.y * 0.45, l.hi.y - 1.6, _chance(l, 16 + i))
		if _room(l, S._rect(p - l.t * 1.1 - l.v * 1.1, l.t, 2.2, 2.2)): _tree(y, p, 0.55 + 0.35 * _chance(l, 18 + i), S._edge_dist(p, l.ring))
	var long := 2.4 + 1.3 * _chance(l, 19)
	var d: float = l.lo.y + 1.5
	var row := 0
	while d + long < l.hi.y - 0.8:
		var x: float = l.lo.x + 1.2 + 0.3 * (row % 2)
		while x + 1.2 < l.hi.x - 0.8:
			var p: Vector2 = l.o + l.t * x + l.v * d
			var h: float = S.hsh(p.x, p.y, 561)
			if h > 0.12 and _room(l, S._rect(p, l.t, 1.2, long)):
				_box(y, p, l.t, 1.2, long, 0.0, 0.34, Color(0.50, 0.40, 0.28) * (0.8 + 0.4 * h))
				y.heaps.append([p, l.t, 1.2, long, h])
			x += 1.95
		d += long + 0.9
		row += 1
	_weeds(y, l, 0.12)


# ------------------------------------------------------------------ the yards of the built lots

# The ground round a building, in `y` as streets.gd has it for the building's use (a shop's car park, a loading yard, a front walk).
# No pavers and no lawn run round a loft in New York: behind it lies concrete or asphalt, fenced off from the next, with what the
# house keeps there. `grounds`: the lot inside its block; `feet`: what is built on it
func yard(y: Dictionary, grounds: Array, feet: Array, cls: String) -> void:
	for k in ["solids", "machines", "grounds", "heaps"]: y[k] = []
	var taken: Array = y.parts.filter(func(p): return p[2] * p[3] > 4.0).map(func(p): return S._rect(p[0], p[1], p[2], p[3]))
	for it in y.items:
		if not it[0].begins_with("car_"): continue
		var way := Vector2(it[1].basis.z.x, -it[1].basis.z.z).normalized()
		taken.append(S._rect(Vector2(it[1].origin.x, -it[1].origin.z) - way * 2.7 - Vector2(way.y, -way.x) * 1.2, way, 5.4, 2.4))
	if cls == "industrial" and feet.size() == 1 and not grounds.is_empty(): taken.append_array(_docks(S.W._ccw(feet[0]), S.W._ccw(grounds[0])))
	for ground: PackedVector2Array in grounds:
		var free := [ground]
		var round_it := false
		for f in feet:
			var wide := Geometry2D.offset_polygon(S.W._ccw(f), 0.35)
			if wide.is_empty(): continue
			var left := []
			for p in free:
				for q in Geometry2D.clip_polygons(p, wide[0]):
					if Geometry2D.is_polygon_clockwise(q): round_it = true
					else: left.append(q)
			free = left
		free = free.filter(func(q): return absf(S.W._area(q)) > 6.0)
		if free.is_empty(): continue
		var l := _lot(ground)
		if l.is_empty(): continue
		if cls == "industrial" and l.more < 0.55 and l.worn < 0.7: l.more = 0.56 + 0.4 * l.more      # (asphalt, most of them)
		y.grounds.append([ground, YARD, l, 0.0])
		_lines(y, l, feet, cls)
		for q: PackedVector2Array in free:
			if absf(S.W._area(q)) < 17.0: continue
			var b := _lot(q)
			if b.is_empty(): continue
			b.yard = true
			b.used.append_array(taken)
			if round_it: b.used.append_array(feet)
			_keeps(y, b, cls)


# the ground before the doors where trucks load stays free, a truck's length of it
func _docks(ring: PackedVector2Array, lot: PackedVector2Array) -> Array:
	var open := []
	open.resize(ring.size())
	open.fill(true)
	var docks: Dictionary = S.W._loading_faces(ring, lot, open, true)
	var out := []
	for i: int in docks:
		if docks[i] < 6.0: continue
		var t := ring[i].direction_to(ring[(i + 1) % ring.size()])
		out.append(S._rect(ring[(i + 1) % ring.size()] - t * 1.5, -t, ring[i].distance_to(ring[(i + 1) % ring.size()]) - 3.0, minf(docks[i], 12.0)))
	return out


# the stretches of a side with nothing built on it or by it
func _bare(a: Vector2, b: Vector2, feet: Array) -> Array:
	var runs := [PackedVector2Array([a, b])]
	var near := feet.duplicate()
	var r := Rect2(a, Vector2.ZERO).expand(b).grow(0.7)
	var seen := {}
	for x in range(floori(r.position.x / 30.0), floori(r.end.x / 30.0) + 1):
		for z in range(floori(r.position.y / 30.0), floori(r.end.y / 30.0) + 1):
			for it in S.W.bidx.get(Vector2i(x, z), []):
				if it[1] >= 1.0 or seen.has(it[5]) or not r.intersects(it[4]): continue
				seen[it[5]] = true
				var m: Dictionary = S.stood.get(it[3], {})
				if m.is_empty(): near.append(it[0])
				else:
					for part in S.W.mason.parts(m): near.append(part[0])
	for f in near:
		var wide := Geometry2D.offset_polygon(S.W._ccw(f), 0.6)
		if wide.is_empty(): continue
		var left := []
		for run in runs: left.append_array(Geometry2D.clip_polyline_with_polygon(run, wide[0]))
		runs = left
	return runs.filter(func(run): return run.size() == 2 and run[0].distance_to(run[1]) > 1.0)


# what stands on the lines: a fence or a wall to the neighbours, a gate across a passage from the street
func _lines(y: Dictionary, l: Dictionary, feet: Array, cls: String) -> void:
	var n: int = l.ring.size()
	for i in n:
		var a: Vector2 = l.ring[i]; var b: Vector2 = l.ring[(i + 1) % n]
		var long := a.distance_to(b)
		if long < 2.0: continue
		var t := (b - a) / long
		var v := Vector2(-t.y, t.x)
		var on: bool = i in l.streets
		if not on and t.x + 0.001 * t.y < 0.0: continue      # (the neighbour's to put up)
		var h: float = S.hsh(a.x + b.x, a.y + b.y, 581)
		for run in _bare(a, b, feet):
			var p: Vector2 = run[0]
			if (run[1] - p).dot(t) < 0.0: p = run[1]
			var w: float = run[0].distance_to(run[1])
			if S.on_footway(p + t * w * 0.5 + v * 0.1): continue
			if on:
				# (between two walls, not the whole front of a house that stands back)
				if w > 6.5 or w > long * 0.6 or h > 0.7 or S.near_door(p + t * w * 0.5, 2.0): continue
				if h < 0.35: _links(y, p + v * 0.25, t, w)
				else: _box(y, p + v * 0.25, t, w, 0.06, 0.05, 2.15, Color(0.24, 0.26, 0.26) if h < 0.55 else BOARDS[1])
			elif cls == "industrial" and h < 0.55 or h < 0.2: _links(y, p + v * 0.15, t, w)
			elif h < (0.62 if cls == "industrial" else 0.68):
				_box(y, p + v * 0.10, t, w, 0.05, 0.0, 1.83, BOARDS[int(h * 97.0) % 3])
			elif h < 0.94:
				var col: Color = WALLS[int(h * 97.0) % 3]
				_box(y, p + v * 0.05, t, w, 0.20, 0.0, 1.6 + 0.9 * fposmod(h * 31.0, 1.0), col)


func _links(y: Dictionary, p: Vector2, t: Vector2, long: float) -> void:
	var k := maxi(1, roundi(long / 2.5))
	for j in k:
		var q := p + t * (long * (j + 0.5) / k)
		y.items.append(["chainlink", Transform3D(Basis(Vector3.UP, S._yaw_of(t)) * Basis.from_scale(Vector3(long / k / 2.5, 1.0, 1.0)), S.g3(q.x, q.y, S.KERB_H)), Color.WHITE])


# What a house keeps in its yard, one free piece of it after another: cars down the drive, a skip, a shed, stock under film, a tree
func _keeps(y: Dictionary, l: Dictionary, cls: String) -> void:
	var b := []
	if cls == "multifamily":
		if _chance(l, 1) < 0.45:
			b = _berth(l, 2.7, 2.1, 2, 0.3)
			if not b.is_empty():
				var col: Color = BOARDS[int(_chance(l, 4) * 2.99)]
				_box(y, b[0], b[1], 2.5, 1.9, 0.0, 2.0, col)
				_box(y, b[0] - b[1] * 0.12 - b[2] * 0.12, b[1], 2.74, 2.14, 2.0, 0.09, Color(0.30, 0.30, 0.31))
		for i in 1 + int(l.area / 60.0):
			if i > 3 or _chance(l, 10 + i) > 0.7: continue
			var long := 2.2 + 3.6 * _chance(l, 14 + i)
			b = _berth(l, long, 1.0, 20 + i * 2, 0.25)
			if b.is_empty(): break
			_box(y, b[0], b[1], long, 1.0, 0.0, 0.34, Color(0.40, 0.37, 0.33))
			y.heaps.append([b[0] + b[1] * long, b[2], 1.0, long, _chance(l, 24 + i)])
	else:
		if cls == "industrial" and l.area > 60.0:
			for i in mini(3, int(l.area / 90.0) + 1):
				var h := _chance(l, 30 + i * 5)
				if h < 0.4:
					b = _berth(l, 6.06, 2.44, 31 + i * 5, 0.3)
					if b.is_empty(): break
					_container(y, b[0] + b[1] * 6.06, b[2], 6.06, 0.0, BOXES[int(fposmod(h * 31.0, 1.0) * BOXES.size())])
				elif h < 0.6: _machine(y, l, "car_truck", 2.9, 7.8, 31 + i * 5)
				elif h < 0.85:
					b = _berth(l, 2.6, 4.4, 31 + i * 5, 0.4)
					if b.is_empty(): break
					S._skids(y.solids, y.items, b[0], b[1], l.own + i, 3)
		if l.area > 35.0 and _chance(l, 50) < 0.45: _machine(y, l, "site_dumpster", 2.6, 6.2, 51)
		if _chance(l, 54) < 0.3:
			b = _berth(l, 2.9, 1.5, 55, 0.3)
			if not b.is_empty():
				var mid: Vector2 = b[0] + b[1] * 1.45 + b[2] * 0.7
				y.items.append(["genset" if _chance(l, 57) < 0.5 else "receiver", _at(mid, S._yaw_of(b[1]), -0.01), Color.WHITE])
	# (cars along the side, one behind the other)
	for i in int(0.4 + _chance(l, 60) * minf(l.area / 45.0, 4.0)):
		b = _berth(l, 5.3, 2.2, 61 + i * 2, 0.35)
		if b.is_empty(): break
		var mid: Vector2 = b[0] + b[1] * 2.65 + b[2] * 1.1
		var kind: String = S.CARS[int(S.hsh(mid.x, mid.y, 582) * S.CARS.size()) % S.CARS.size()]
		y.items.append([kind, _at(mid, S._yaw_of(b[1]) - PI * 0.5 + (PI if S.hsh(mid.y, mid.x, 583) < 0.5 else 0.0)), _paint(mid, kind)])
	for i in int(0.35 + minf(l.area / (75.0 if cls == "multifamily" else 190.0), 3.0)):
		for k in 3:
			var p: Vector2 = l.o + l.t * lerpf(l.lo.x, l.hi.x, _chance(l, 70 + i * 6 + k)) + l.v * lerpf(l.lo.y, l.hi.y, _chance(l, 73 + i * 6 + k))
			if not Geometry2D.is_point_in_polygon(p, l.ring): continue
			var room: float = S._edge_dist(p, l.ring)
			if room < 1.2 or S.near_door(p, 3.0) or not _room(l, S._rect(p - l.t * 0.4 - l.v * 0.4, l.t, 0.8, 0.8)): continue
			_tree(y, p, 0.5 + 0.55 * S.hsh(p.x, p.y, 531), room)
			break


# ------------------------------------------------------------------ into the meshes

func mat() -> ShaderMaterial:
	if _mat == null:
		_mat = S._shader("res://open_lot.gdshader", {"noise": S._noise_tex(0.004, 7)})
		for k in [["asphalt", "asphalt_02_diff"], ["asphalt_nor", "asphalt_02_nor"], ["gravel", "gravel_ground_01_diff"], ["gravel_nor", "gravel_ground_01_nor"], ["concrete", "concrete_floor_02_diff"]]:
			_mat.set_shader_parameter(k[0], load("res://tex/%s.jpg" % k[1]))
	return _mat


# `mb`: what lies on the ground; `sb`: what throws a shadow
func draw(mb, sb, y: Dictionary) -> void:
	for g in y.get("grounds", []): _lie(mb, g)
	for h in y.get("heaps", []): _pile(sb, h)
	for part in y.get("solids", []): S._draw_pad(sb, part)


func _lie(mb, g: Array) -> void:
	var ring: PackedVector2Array = g[0]
	var l: Dictionary = g[2]
	var row: bool = g[1] == STALLS
	var s: Dictionary = mb._s(mat())
	var v: PackedVector3Array = s["v"]; var n: PackedVector3Array = s["n"]
	var uv: PackedVector2Array = s["uv"]; var uv2: PackedVector2Array = s["uv2"]
	var c: PackedColorArray = s["c"]; var idx: PackedInt32Array = s["idx"]
	var c0: PackedFloat32Array = s["c0"]; var c1: PackedFloat32Array = s["c1"]
	var first := v.size()
	var z: float = S.KERB_H + (LAID if row else LIFT)
	var col := Color(g[1] / 15.0, l.own / 255.0, l.worn, l.more)
	var one := [float(g[4]) if row else l.gate, l.hi.y, float(g[3]) if row else 0.0, l.t.angle()]
	for i in ring.size():
		var p := ring[i]
		v.push_back(S.g3(p.x, p.y, z)); n.push_back(Vector3.UP); uv2.push_back(Vector2.ZERO); c.push_back(col)
		if row: uv.push_back(Vector2(0.0 if i in [0, 3] else ring[0].distance_to(ring[1]), 0.0 if i < 2 else DEEP))
		else: uv.push_back(Vector2((p - l.o).dot(l.t), (p - l.o).dot(l.v)))
		for k in 4:
			c0.push_back(absf((p - l.sides[k][0]).dot(l.sides[k][1])) if k < l.sides.size() else 99.0)
			c1.push_back(one[k])
	var tri := Geometry2D.triangulate_polygon(ring)
	for k in range(0, tri.size() - 2, 3):
		var a := ring[tri[k]]; var b := ring[tri[k + 1]]; var d := ring[tri[k + 2]]
		var turned := (b - a).cross(d - a) > 0.0      # (Godot's front faces wind clockwise)
		idx.push_back(first + tri[k])
		idx.push_back(first + tri[k + (2 if turned else 1)])
		idx.push_back(first + tri[k + (1 if turned else 2)])


# a pile, in three rings round its top, or what grows in a garden's box
func _pile(mb, h: Array) -> void:
	var s: Dictionary = mb._s(mat())
	var v: PackedVector3Array = s["v"]; var n: PackedVector3Array = s["n"]
	var uv: PackedVector2Array = s["uv"]; var uv2: PackedVector2Array = s["uv2"]
	var c: PackedColorArray = s["c"]; var idx: PackedInt32Array = s["idx"]
	var c0: PackedFloat32Array = s["c0"]; var c1: PackedFloat32Array = s["c1"]
	var first := v.size()
	var add := func(p: Vector3, up: Vector3, at: Vector2, col: Color) -> void:
		v.push_back(p); n.push_back(up); uv.push_back(at); uv2.push_back(Vector2.ZERO); c.push_back(col)
		for k in 4: c0.push_back(99.0); c1.push_back(0.0)
	if h.size() == 5 and h[1] is Vector2:
		var p: Vector2 = h[0]; var t: Vector2 = h[1]
		var w := Vector2(-t.y, t.x)
		var col := Color(BED / 15.0, h[4], 0.5, 0.5)
		var z: float = S.KERB_H + 0.37
		var q := [p + t * 0.07 + w * 0.07, p + t * (h[2] - 0.07) + w * 0.07, p + t * (h[2] - 0.07) + w * (h[3] - 0.07), p + t * 0.07 + w * (h[3] - 0.07)]
		var at := [Vector2(0, 0), Vector2(0, h[2]), Vector2(h[3], h[2]), Vector2(h[3], 0)]
		for i in 4: add.call(S.g3(q[i].x, q[i].y, z), Vector3.UP, at[i], col)
		idx.append_array([first, first + 2, first + 1, first, first + 3, first + 2])
		return
	var p: Vector2 = h[0]
	var col := Color(HEAP / 15.0, h[4], h[3], h[4])
	const SIDES := 11
	var rings := [[1.0, -0.02], [0.74, 0.34], [0.42, 0.78], [0.14, 0.97]]
	var pts := []
	for r in rings.size():
		for k in SIDES:
			var a := TAU * k / SIDES
			# (longer one way than the other, as a truck tips it)
			var wob: float = 1.0 + 0.14 * sin(a * 2.0 + h[4] * 40.0) + 0.07 * sin(a * 3.0 + h[4] * 90.0) + 0.12 * (S.hsh(p.x + k * 1.7, p.y + r * 2.9, 571) - 0.5)
			pts.append(Vector3(cos(a) * h[1] * rings[r][0] * wob, maxf(rings[r][1] * h[2] * (1.0 + 0.3 * (S.hsh(p.y + k, p.x - r, 572) - 0.5)), -0.02), -sin(a) * h[1] * rings[r][0] * wob))
	pts.append(Vector3(0.0, h[2], 0.0))
	var mid: Vector3 = S.g3(p.x, p.y, S.KERB_H + LIFT)
	for r in rings.size():
		for k in SIDES:
			var q: Vector3 = pts[r * SIDES + k]
			var round_: Vector3 = pts[r * SIDES + (k + 1) % SIDES] - pts[r * SIDES + (k + SIDES - 1) % SIDES]
			var rise: Vector3 = (pts[(r + 1) * SIDES + k] if r + 1 < rings.size() else pts[-1]) - (pts[(r - 1) * SIDES + k] if r > 0 else q * 1.2)
			var up := round_.cross(rise).normalized()
			add.call(mid + q, up if up.y > 0.0 else -up, Vector2(q.x, q.z), col)
	add.call(mid + pts[-1], Vector3.UP, Vector2.ZERO, col)
	for r in rings.size():
		for k in SIDES:
			var a := r * SIDES + k; var b := r * SIDES + (k + 1) % SIDES
			if r + 1 == rings.size():
				idx.append_array([first + a, first + rings.size() * SIDES, first + b])
				continue
			idx.append_array([first + a, first + a + SIDES, first + b, first + b, first + a + SIDES, first + b + SIDES])


# The machines and trailers of the building sites (sites.gd has loaded them), a list a kind and cell.
var _light := {}                 # a heavy thing's simple shape for far off, worked out once: it takes 20 to 30 ms
const LOW := ["site_pallets", "site_lumber", "site_beams", "site_toilet"]      # (a few pixels from 500 m)
func stand(lists: Dictionary) -> Array:
	var out := []
	var parts: Dictionary = S.W.sites.parts if S.W.sites != null else {}
	for k in lists:
		if not parts.has(k): continue
		var mesh: Mesh = parts[k][0]
		var mid := Vector3.ZERO
		for x: Transform3D in lists[k]: mid += x.origin
		mid /= lists[k].size()
		var heavy: bool = S.W._tris(mesh) > 2000
		for far in (2 if heavy else 1):
			var mm := MultiMesh.new()
			mm.transform_format = MultiMesh.TRANSFORM_3D
			if far == 1 and not _light.has(k): _light[k] = S.W._slim(mesh, 500)
			mm.mesh = mesh if far == 0 else _light[k]
			if mm.mesh == null: continue
			mm.instance_count = lists[k].size()
			for i in lists[k].size():
				var x: Transform3D = lists[k][i] * parts[k][1]
				mm.set_instance_transform(i, Transform3D(x.basis, x.origin - mid))
			var mmi := MultiMeshInstance3D.new()
			mmi.multimesh = mm
			mmi.material_override = S.W.sites.paint
			mmi.position = mid
			mmi.gi_mode = GeometryInstance3D.GI_MODE_DISABLED
			mmi.layers = S.Layers.SMALL
			mmi.visibility_range_end = 170.0 if heavy and far == 0 else (500.0 if k in LOW else S.YARD_M)
			if far == 1: mmi.visibility_range_begin = 170.0
			out.append(mmi)
	return out
