# BOATS ON THE HARBOUR (photographic look; sea_waves.gd puts them there). No photograph of New York's water is without them: a
# ferry, fast commuter boats, a tug with its barge, motor boats, sails, and far out a ship at anchor. Each keeps to a lane around
# the town, clear of the piers on both sides, at the speed such a boat has. What they leave behind is drawn by the water itself
# (sea.gdshader, wakes): it only has to know where the lanes run and where on them each boat is.
# One mesh and one draw call a boat, 110 to 610 triangles, painted by the corners' colours.
extends Node3D

const PhotoLook := preload("res://photo_look.gd")

# What it is, metres long and wide, metres a second, its lane (0 the one nearest the town, 1 the one nearest the far bank), which
# way round, where it starts (turns), and how much white water it makes. The widest first (_rows).
const FLEET := [
	["ferry", 82.0, 20.0, 7.6, 0.36, 1.0, 0.16, 0.85],
	["tow", 104.0, 17.0, 3.9, 0.88, 1.0, 0.70, 0.5],
	["fast", 27.0, 8.6, 12.5, 0.18, -1.0, 0.46, 1.0],
	["fast", 27.0, 8.6, 11.0, 0.70, 1.0, 0.94, 1.0],
	["launch", 11.5, 3.7, 9.5, 0.0, -1.0, 0.74, 0.9],
	["launch", 9.0, 3.1, 8.0, 0.58, -1.0, 0.30, 0.8],
	["sail", 12.0, 3.6, 2.7, 0.48, 1.0, 0.55, 0.0],
	["sail", 10.0, 3.2, 2.4, 0.78, -1.0, 0.05, 0.0],
	["sail", 14.0, 4.0, 3.0, 1.0, 1.0, 0.84, 0.0],
	["tow", 92.0, 15.0, 2.8, 0.30, 1.0, 0.36, 0.0],
	["sail", 11.0, 3.4, 2.6, 0.30, -1.0, 0.62, 0.0],
	["sail", 8.0, 2.7, 2.1, 0.12, 1.0, 0.23, 0.0],
	["sail", 13.0, 3.8, 2.8, 0.92, 1.0, 0.41, 0.0],
	["tow", 78.0, 13.0, 3.1, 0.66, -1.0, 0.86, 0.0],
	# (these share the lanes of others as slow as they are)
	["sail", 12.0, 3.6, 2.7, 0.48, 1.0, 0.71, 0.0],
	["sail", 10.0, 3.2, 2.4, 0.78, -1.0, 0.66, 0.0],
	["sail", 14.0, 4.0, 3.0, 1.0, 1.0, 0.77, 0.0],
	["tow", 92.0, 15.0, 2.8, 0.30, 1.0, 0.82, 0.0],
	["sail", 13.0, 3.8, 2.8, 0.92, 1.0, 0.12, 0.0],
]
const LATER := 9                  # from here on only where the town has its finer shore (Low and Medium keep the first nine)
const WAKES := 6                  # the first so many leave one (sea.gdshader BOATS)
const SLOW := 3.9                 # metres a second: how fast those go that share a lane, at least
const SHIP := [185.0, 29.0, 2300.0]      # the one at anchor: long, wide, and how far off the town
const SEA := -0.7                 # the water's height (streets.gd)
const LANES := 128                # corners of a lane (sea.gdshader)
const BEND := 13.0                # metres a boat with a wake strays to either side of its lane where there is room (sea.gdshader too), on bends this long
const BEND_LONG := 430.0
const OWN := 105.0                # metres the innermost keeps off the town, whose piers reach 58 out,
const FAR := 245.0                # the outermost off the far bank, whose piers reach 200;
const ROOM := 130.0               # how far apart those two are at least,
const OPEN := 1400.0              # and how far off the town the outermost is at most, where the sea lies open

var sea: ShaderMaterial
var _boats: Array = []            # [node, its row in FLEET, where on its lane it is (corners, 0 to LANES), heel]
var _now := PackedVector4Array()
var _time := 0.0
var _middle := Vector2.ZERO       # of the town, metres east and south
# By corner, a 128th of a turn apart, from east toward south: [how far out the innermost lane runs, how much that grows from one
# corner to the next, how far beyond it the outermost runs, and how much that grows], [metres travelled along the innermost up to
# here, what the outermost has more, and both at the next corner]
var _lanes := PackedVector4Array()
var _fits := true                 # is there water for the lanes all the way round? (A town on a river has land at its back)
var _apart := INF                 # metres between the innermost lane and the outermost where they come closest


# `land` the outlines of the town's land, metres east and north; `far` the far bank (far_shore.gd) if there is one
func begin(land: Array, water: ShaderMaterial, far: Node) -> void:
	sea = water
	_survey(land, far)
	var paint := ShaderMaterial.new()
	paint.shader = load("res://boat.gdshader")
	var made := {}
	var what := PackedVector4Array()
	for f in _rows() if _fits else []:
		var key := "%s%d" % [f[0], f[1]]
		if not made.has(key): made[key] = _build(f[0], f[1], f[2])
		_boats.append([_afloat(made[key], paint), f, f[6] * LANES, 0.2 if f[0] == "sail" else 0.0])
		if what.size() < WAKES:
			what.append(Vector4(f[3] * f[5], f[2] * 0.5, f[1] * 0.5, f[7]))
			_now.append(Vector4(f[4], 0.0, _run(LANES, f[4]), 0.0))
	while what.size() < WAKES:
		what.append(Vector4.ZERO)
		_now.append(Vector4(0.0, 0.0, 1.0, 0.0))
	var open := atan2(-cos(far.mouth), sin(far.mouth)) if far else 0.0      # (which way the sea is)
	var ship := _afloat(_build("ship", SHIP[0], SHIP[1]), paint)
	var spot := _middle + Vector2.from_angle(open) * (_out(fposmod(open, TAU) / TAU * LANES).x + SHIP[2])
	ship.transform = Transform3D(Basis(Vector3.UP, 0.7 - open), Vector3(spot.x, SEA, spot.y))
	sea.set_shader_parameter("lanes_mid", _middle)
	sea.set_shader_parameter("lanes", _lanes)
	sea.set_shader_parameter("boat_is", what)
	_process(0.0)


# Round the largest towns two lanes can come so near that one boat would sail through the other. There it takes the other's lane, and
# all in that lane go the same way at the pace of the slowest, so they never meet.
func _rows() -> Array:
	var rows := []
	for row in FLEET:
		var f: Array = row.duplicate()
		var stays := true
		for b in rows:
			var clear := true
			for wide: float in [_apart, maxf(_apart, 300.0)]:      # (where the lanes come closest, and where a boat has room to bend: _process)
				if absf(b[4] - f[4]) * wide < 0.5 * (b[2] + f[2]) + 5.0 + BEND * (b[7] + f[7]) * smoothstep(100.0, 300.0, wide): clear = false
			if clear: continue
			if rows.size() >= LATER and b[3] > SLOW:      # (one of the later ones stays away rather than hold a ferry back)
				stays = false
				break
			var pace := maxf(minf(b[3], f[3]), SLOW)
			f[4] = b[4]
			f[5] = b[5]
			f[3] = pace
			for other in rows:
				if other[4] == f[4]: other[3] = pace
			break
		if stays: rows.append(f)
	return rows


func _afloat(mesh: Mesh, paint: Material) -> MeshInstance3D:
	var n := MeshInstance3D.new()
	n.mesh = mesh
	n.material_override = paint
	add_child(n)
	return n


func _exit_tree() -> void:
	if sea: sea.set_shader_parameter("boat_is", PackedVector4Array([Vector4.ZERO, Vector4.ZERO, Vector4.ZERO, Vector4.ZERO, Vector4.ZERO, Vector4.ZERO]))


func _process(delta: float) -> void:
	var gone := delta if delta < 0.1 else 0.016
	_time += gone
	for i in _boats.size():
		var b: Array = _boats[i]
		var f: Array = b[1]
		var o := _out(b[2])
		var out := Vector2(o.x + f[4] * o.y, o.z + f[4] * o.w)
		b[2] = fposmod(b[2] + f[5] * f[3] * gone / out.length() * LANES / TAU, float(LANES))
		if f[7] > 0.0:      # nobody steers a ruled line: a gentle bend now one way, now the other
			var whole := _run(LANES, f[4])
			var k := TAU * maxf(roundf(whole / BEND_LONG), 1.0) / whole
			var so := k * _run(b[2], f[4]) + 2.1 * i
			out += Vector2(sin(so), k * cos(so) * out.length()) * BEND * f[7] * smoothstep(100.0, 300.0, o.y)
		var from := Vector2.from_angle(b[2] * TAU / LANES)
		var at: Vector2 = _middle + from * out.x
		var ahead: Vector2 = (Vector2(-from.y, from.x) * out.x + from * out.y) * f[5]
		var rock := 0.012 * sin(_time * 1.1 + i * 2.0)
		b[0].transform = Transform3D(Basis(Vector3.UP, atan2(-ahead.y, ahead.x)) * Basis(Vector3.RIGHT, b[3] + rock), Vector3(at.x, SEA, at.y))
		if i < WAKES: _now[i].y = _run(b[2], f[4])
		if i >= LATER and b[0].visible == PhotoLook.lean: b[0].visible = not PhotoLook.lean
	sea.set_shader_parameter("boat_at", _now)


# ------------------------------------------------------------------ the lanes

# The water around the town is between 700 m and 2 km wide, and opens to the sea on one side. So the lanes keep to it: the innermost
# runs as near the town as its piers let it, the outermost as near the far bank, both evened out, and the rest between them.
func _survey(land: Array, far: Node) -> void:
	var box := Rect2(land[0][0], Vector2.ZERO)
	for ring in land: for p in ring: box = box.expand(p)
	var mid := box.get_center()
	_middle = Vector2(mid.x, -mid.y)
	var own := PackedFloat32Array()
	own.resize(LANES)
	for ring: PackedVector2Array in land:
		for i in ring.size():
			var a := ring[i] - mid
			var b := ring[(i + 1) % ring.size()] - mid
			var n := int(a.distance_to(b) / 8.0) + 1
			for j in n:
				var p := a.lerp(b, float(j) / n)
				var k := roundi(fposmod(atan2(-p.y, p.x), TAU) / TAU * LANES) % LANES
				own[k] = maxf(own[k], p.length())
	var bank := PackedFloat32Array()
	for k in LANES:
		var to := TAU * k / LANES
		bank.append(minf(own[k] + OPEN + FAR, far.bank_at(atan2(cos(to), -sin(to))) if far else INF))
	var coast := own.duplicate()
	var shore := bank.duplicate()
	own = _even(own, 1.0)
	bank = _even(bank, -1.0)
	# (where that leaves too little between the two, the innermost moves in, as near as the town's real coast lets it)
	var short := PackedFloat32Array()
	for k in LANES: short.append(maxf(ROOM + FAR + OWN + own[k] - bank[k], 0.0))
	short = _even(short, 1.0)
	var wide := PackedFloat32Array()
	for k in LANES:
		var real := maxf(coast[k], maxf(coast[(k + 1) % LANES], coast[(k + LANES - 1) % LANES]))
		own[k] = maxf(own[k] - short[k], real - 30.0)
		wide.append(maxf(bank[k] - FAR - OWN - own[k], 60.0))
		if own[k] + OWN + wide[k] > shore[k] - 60.0: _fits = false
	_lanes.resize(2 * LANES)
	for k in LANES:
		var next := (k + 1) % LANES
		var last := (k + LANES - 1) % LANES
		_lanes[2 * k] = Vector4(own[k] + OWN, 0.5 * (own[next] - own[last]), wide[k], 0.5 * (wide[next] - wide[last]))
		for lane in [0.0, 0.5, 1.0]:
			var r: float = own[k] + OWN + lane * wide[k]
			var grows: float = (_lanes[2 * k].y + lane * _lanes[2 * k].w) * LANES / TAU
			_apart = minf(_apart, wide[k] * r / Vector2(r, grows).length())
	var run := Vector2.ZERO
	for k in LANES:
		var from := run
		for i in 8:
			var o := _out(k + (i + 0.5) / 8.0)
			var near := Vector2(o.x, o.z).length()
			run += Vector2(near, Vector2(o.x + o.y, o.z + o.w).length() - near) * TAU / LANES / 8.0
		_lanes[2 * k + 1] = Vector4(from.x, from.y, run.x, run.y)


# a list round the town without its corners: never below it (side 1), never above it (-1)
func _even(list: PackedFloat32Array, side: float) -> PackedFloat32Array:
	var most := PackedFloat32Array()
	for k in LANES:
		var m := -INF
		for j in range(-4, 5): m = maxf(m, side * list[(k + j + LANES) % LANES])
		most.append(m * side)
	for pass_ in 2:
		var was := most.duplicate()
		for k in LANES:
			var sum := 0.0
			for j in range(-2, 3): sum += was[(k + j + LANES) % LANES]
			most[k] = sum / 5.0
	return most


# `at` corners round: how far out the innermost lane runs there, how far beyond it the outermost, and how fast both grow (metres a radian)
func _out(at: float) -> Vector4:
	var k := mini(int(at), LANES - 1)
	var t := at - k
	var u := 1.0 - t
	var a := _lanes[2 * k]
	var b := _lanes[2 * ((k + 1) % LANES)]
	var rise := Vector2(b.x - a.x, b.z - a.z)
	var va := Vector2(a.y, a.w)
	var vb := Vector2(b.y, b.w)
	var o := Vector2(a.x, a.z) + rise * t * t * (3.0 - 2.0 * t) + va * t * u * u - vb * t * t * u
	var v := (rise * 6.0 * t * u + va * u * (1.0 - 3.0 * t) + vb * t * (3.0 * t - 2.0)) * LANES / TAU
	return Vector4(o.x, o.y, v.x, v.y)


# and metres travelled along `lane` up to there
func _run(at: float, lane: float) -> float:
	var k := mini(int(at), LANES - 1)
	var s := _lanes[2 * k + 1]
	return lerpf(s.x + lane * s.y, s.z + lane * s.w, at - k)


# ------------------------------------------------------------------ building them: x ahead, y up, z to starboard; 0 is the water

const WHITE := Color(0.72, 0.72, 0.70)
const GLASS := Color(0.025, 0.032, 0.038, 0.0)      # (alpha: 0 glass, a half cloth, 1 paint)
const DECK := Color(0.24, 0.25, 0.25)
const PALE := Color(0.42, 0.42, 0.40)
const BLUE := Color(0.03, 0.055, 0.115)
const ORANGE := Color(0.38, 0.105, 0.036)      # (the city's ferries)
const BLACK := Color(0.03, 0.03, 0.033)
const RED := Color(0.28, 0.045, 0.035)
const BUFF := Color(0.30, 0.22, 0.12)

static func _build(kind: String, long: float, wide: float) -> ArrayMesh:
	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	var h := long * 0.5
	var w := wide * 0.5
	match kind:
		"ferry":      # the same at both ends; cars below, people on two decks above
			_hull(st, -h, h, w, 0.93, -2.0, 1.4, BLACK, DECK, 0.2, 0.2)
			_hull(st, -h, h, w, 1.0, 1.4, 5.6, ORANGE, DECK, 0.17, 0.17)
			_box(st, -h * 0.84, h * 0.84, w * 0.95, 5.6, 9.0, ORANGE, DECK)
			_panes(st, -h * 0.82, h * 0.82, w * 0.95, 6.7, 8.2, 2.3, 1.9)
			_box(st, -h * 0.79, h * 0.79, w * 0.93, 9.0, 12.2, ORANGE, DECK)
			_panes(st, -h * 0.77, h * 0.77, w * 0.93, 9.9, 11.4, 2.3, 1.9)
			_box(st, -h * 0.80, h * 0.80, w * 0.95, 12.2, 12.7, BLUE, PALE)
			_box(st, -h * 0.30, h * 0.30, w * 0.52, 12.7, 15.3, ORANGE, PALE)
			_panes(st, -h * 0.28, h * 0.28, w * 0.52, 13.4, 14.7, 3.4, 1.6)
			_box(st, -7.0, 7.0, 1.8, 15.3, 18.4, BLUE, BLUE)
			for e: float in [-1.0, 1.0]:
				_box(st, e * h * 0.66 - 2.5, e * h * 0.66 + 2.5, 4.4, 12.7, 16.0, WHITE, WHITE)
				_box(st, e * h * 0.66 - 2.9, e * h * 0.66 + 2.9, 4.8, 16.0, 16.3, BLUE, WHITE)
				_panes(st, e * h * 0.66 - 2.3, e * h * 0.66 + 2.3, 4.4, 14.2, 15.5, 1.15, 0.95)
				_ends(st, e * h * 0.66 + e * 2.5, e, 4.1, 14.2, 15.5, GLASS)
				_ends(st, e * h * 0.84, e, w * 0.7, 6.7, 8.2, GLASS)
				_box(st, e * h * 0.60 - 0.25, e * h * 0.60 + 0.25, 0.25, 16.0, 22.5, WHITE, WHITE)
			for x: float in [-22.0, -18.5, 18.5, 22.0]: for z: float in [-w * 0.78, w * 0.78]: _box(st, x - 1.4, x + 1.4, 0.7, 12.7, 13.8, WHITE, WHITE, z)
		"fast":      # a catamaran: two slim hulls, a long cabin, an open deck on top
			for z: float in [-w * 0.66, w * 0.66]: _hull(st, -h, h, w * 0.34, 0.8, -1.0, 1.5, BLUE, DECK, 0.0, 0.3, z)
			_hull(st, -h, h * 0.9, w, 1.0, 1.3, 2.5, WHITE, DECK, 0.0, 0.22)
			_box(st, -h * 0.72, h * 0.62, w * 0.93, 2.5, 5.0, WHITE, DECK)
			_panes(st, -h * 0.66, h * 0.60, w * 0.93, 3.3, 4.5, 1.7, 1.45)
			_ends(st, h * 0.62, 1.0, w * 0.8, 3.3, 4.6, GLASS)
			_box(st, -h * 0.70, h * 0.05, w * 0.88, 5.0, 5.9, BLUE, Color(0.16, 0.2, 0.24))
			_box(st, h * 0.10, h * 0.46, w * 0.62, 5.0, 7.4, WHITE, WHITE)
			_panes(st, h * 0.12, h * 0.45, w * 0.62, 6.1, 7.0, 1.2, 1.05)
			_ends(st, h * 0.46, 1.0, w * 0.55, 6.0, 7.1, GLASS)
			_box(st, -h * 0.02, h * 0.06, w * 0.5, 5.9, 9.2, WHITE, WHITE)
		"tow":      # a tug pushes a barge of gravel
			var back := -h
			var front := -h + 30.0
			_hull(st, front + 0.5, h, w, 1.0, -1.6, 2.3, BLACK, DECK, 0.02, 0.05)
			_box(st, front + 5.0, h - 6.0, w * 0.80, 2.3, 3.3, Color(0.17, 0.10, 0.075), Color(0.2, 0.19, 0.17))
			for i in 5: _heap(st, lerpf(front + 14.0, h - 15.0, i / 4.0), w * 0.70, 3.3, 3.1 + 0.5 * (i % 2), 7.6, Color(0.27, 0.245, 0.205))
			_hull(st, back, front, 4.9, 0.9, -1.6, 1.9, RED, DECK, 0.1, 0.28)
			_box(st, back + 9.0, front - 6.0, 3.3, 1.9, 4.5, WHITE, WHITE)
			_panes(st, back + 10.0, front - 7.0, 3.3, 3.0, 4.0, 2.2, 0.9)
			_box(st, front - 14.0, front - 8.2, 2.7, 4.5, 7.2, WHITE, WHITE)
			_box(st, front - 12.8, front - 8.6, 2.5, 7.2, 10.2, WHITE, RED)
			_panes(st, front - 12.6, front - 8.8, 2.5, 8.5, 9.7, 1.0, 0.88)
			_ends(st, front - 8.6, 1.0, 2.3, 8.5, 9.7, GLASS)
			for z: float in [-1.5, 1.5]: _box(st, back + 10.5, back + 12.3, 0.6, 4.5, 8.6, BUFF, BLACK, z)
		"launch":
			_hull(st, -h, h, w, 0.8, -0.5, 1.15, WHITE, BUFF, 0.0, 0.5)
			_box(st, -h * 0.35, h * 0.34, w * 0.72, 1.15, 2.1, WHITE, WHITE)
			_panes(st, -h * 0.32, h * 0.30, w * 0.72, 1.45, 1.95, 1.3, 1.15)
			_ends(st, h * 0.34, 1.0, w * 0.62, 1.35, 2.05, GLASS)
			_box(st, -h * 0.3, h * 0.06, w * 0.66, 2.75, 2.9, WHITE, WHITE)
			for z: float in [-w * 0.58, w * 0.58]: for x: float in [-h * 0.28, h * 0.02]: _box(st, x - 0.05, x + 0.05, 0.05, 2.1, 2.75, WHITE, WHITE, z)
		"sail":
			_hull(st, -h, h, w, 0.72, -0.4, 1.0, WHITE, BUFF, 0.12, 0.6)
			_box(st, -h * 0.2, h * 0.28, w * 0.5, 1.0, 1.5, WHITE, WHITE)
			var tall := long * 1.28
			_box(st, h * 0.16 - 0.08, h * 0.16 + 0.08, 0.08, 1.0, tall + 1.2, Color(0.4, 0.4, 0.4), DECK)
			var cloth := Color(0.72, 0.71, 0.68, 0.5)
			_sail(st, [Vector3(h * 0.14, 2.1, 0), Vector3(-h * 0.78, 2.0, 0.55), Vector3(h * 0.14, tall + 1.0, 0)], 0.5, cloth)
			_sail(st, [Vector3(h * 0.94, 1.3, 0), Vector3(h * 0.05, 1.8, 0.9), Vector3(h * 0.18, tall * 0.86, 0)], 0.45, cloth)
		"ship":      # a bulk carrier, light
			_hull(st, -h, h, w, 0.96, -3.0, 3.6, RED, DECK, 0.06, 0.1)
			_hull(st, -h, h, w, 1.0, 3.6, 12.5, BLACK, Color(0.12, 0.05, 0.036), 0.05, 0.1)
			for i in 7: _box(st, lerpf(-h * 0.55, h * 0.72, i / 6.0) - 8.0, lerpf(-h * 0.55, h * 0.72, i / 6.0) + 8.0, w * 0.55, 12.5, 14.6, Color(0.17, 0.065, 0.045), Color(0.19, 0.075, 0.05))
			_box(st, -h * 0.92, -h * 0.76, w * 0.86, 12.5, 30.0, WHITE, WHITE)
			_box(st, -h * 0.90, -h * 0.79, w * 1.0, 30.0, 33.0, WHITE, WHITE)
			_ends(st, -h * 0.79, 1.0, w * 0.9, 31.0, 32.4, GLASS)
			for y: float in [15.0, 18.0, 21.0, 24.0, 27.0]: _ends(st, -h * 0.76, 1.0, w * 0.75, y, y + 1.1, GLASS)
			_box(st, -h * 0.98, -h * 0.93, 3.5, 12.5, 36.0, BUFF, BLACK)
	return st.commit()


# four corners, the other way round the clock seen from outside
static func _face(st: SurfaceTool, a: Vector3, b: Vector3, c: Vector3, d: Vector3, tone: Color) -> void:
	var n := (b - a).cross(c - a)
	if n.length_squared() < 1e-9: n = (c - a).cross(d - a)
	st.set_normal(n.normalized())
	st.set_color(tone)
	for p in [a, c, b, a, d, c]: st.add_vertex(p)


static func _box(st: SurfaceTool, x0: float, x1: float, w: float, y0: float, y1: float, side: Color, top: Color, z := 0.0) -> void:
	var p := [Vector2(x0, z + w), Vector2(x1, z + w), Vector2(x1, z - w), Vector2(x0, z - w)]
	for i in 4:
		var a: Vector2 = p[i]
		var b: Vector2 = p[(i + 1) % 4]
		_face(st, Vector3(a.x, y0, a.y), Vector3(b.x, y0, b.y), Vector3(b.x, y1, b.y), Vector3(a.x, y1, a.y), side)
	_face(st, Vector3(x0, y1, z + w), Vector3(x1, y1, z + w), Vector3(x1, y1, z - w), Vector3(x0, y1, z - w), top)


# A hull from x0 to x1: `foot` how much narrower it is at the bottom, `stern` and `bow` the share of its length that tapers.
static func _hull(st: SurfaceTool, x0: float, x1: float, w: float, foot: float, y0: float, y1: float, side: Color, deck: Color, stern: float, bow: float, z := 0.0) -> void:
	var half := []      # [x, half the width] from stern to bow
	if stern > 0.0: for i in 5: half.append([lerpf(x0, x0 + (x1 - x0) * stern, i / 5.0), w * sqrt(maxf(1.0 - pow(1.0 - i / 5.0, 2.0), 0.0))])
	else: half.append([x0, w * 0.94])
	half.append([x0 + (x1 - x0) * stern, w])
	for i in range(1 if bow > 0.0 else 7, 7): half.append([lerpf(x1 - (x1 - x0) * bow, x1, i / 6.0), w * (1.0 - pow(i / 6.0, 1.9 if bow > 0.2 else 2.6))])
	var low := (x1 - x0) * 0.02 * (1.0 if bow > 0.0 else 0.0)
	var mid := (x0 + x1) * 0.5
	for i in half.size() - 1:
		for s: float in [1.0, -1.0]:
			var a: Array = half[i]
			var b: Array = half[i + 1]
			var k := func(q: Array, y: float, m: float): return Vector3(mid + (q[0] - mid) * (1.0 - (1.0 - m) * 0.12) - (low if m < 1.0 else 0.0), y, z + s * q[1] * m)
			var c := [k.call(a, y0, foot), k.call(b, y0, foot), k.call(b, y1, 1.0), k.call(a, y1, 1.0)]
			if s > 0.0: _face(st, c[0], c[1], c[2], c[3], side)
			else: _face(st, c[1], c[0], c[3], c[2], side)
		_face(st, Vector3(half[i][0], y1, z + half[i][1]), Vector3(half[i + 1][0], y1, z + half[i + 1][1]), Vector3(half[i + 1][0], y1, z - half[i + 1][1]), Vector3(half[i][0], y1, z - half[i][1]), deck)
	if stern == 0.0: _face(st, Vector3(x0, y0, z - w * 0.94 * foot), Vector3(x0, y0, z + w * 0.94 * foot), Vector3(x0, y1, z + w * 0.94), Vector3(x0, y1, z - w * 0.94), side)


# a row of windows on both sides, `step` metres from one to the next
static func _panes(st: SurfaceTool, x0: float, x1: float, w: float, y0: float, y1: float, step: float, wide: float) -> void:
	var n := maxi(int((x1 - x0) / step), 1)
	for i in n:
		var x := x0 + (i + 0.5) * (x1 - x0) / n
		_face(st, Vector3(x - wide * 0.5, y0, w + 0.04), Vector3(x + wide * 0.5, y0, w + 0.04), Vector3(x + wide * 0.5, y1, w + 0.04), Vector3(x - wide * 0.5, y1, w + 0.04), GLASS)
		_face(st, Vector3(x + wide * 0.5, y0, -w - 0.04), Vector3(x - wide * 0.5, y0, -w - 0.04), Vector3(x - wide * 0.5, y1, -w - 0.04), Vector3(x + wide * 0.5, y1, -w - 0.04), GLASS)


# a pane across the front (way 1) or the back (-1)
static func _ends(st: SurfaceTool, x: float, way: float, w: float, y0: float, y1: float, tone: Color) -> void:
	var q := x + way * 0.04
	_face(st, Vector3(q, y0, w * way), Vector3(q, y0, -w * way), Vector3(q, y1, -w * way), Vector3(q, y1, w * way), tone)


static func _heap(st: SurfaceTool, x: float, w: float, y: float, high: float, long: float, tone: Color) -> void:
	var top := Vector3(x, y + high, 0)
	for i in 12:
		var a := i * TAU / 12.0
		var b := (i + 1) * TAU / 12.0
		var p := Vector3(x + cos(a) * long, y, sin(a) * w)
		var q := Vector3(x + cos(b) * long, y, sin(b) * w)
		st.set_color(tone)
		st.set_normal((q - top).cross(p - top).normalized())
		for v in [top, p, q]: st.add_vertex(v)


# a triangle of cloth, both sides, bellied by the wind
static func _sail(st: SurfaceTool, c: Array, belly: float, tone: Color) -> void:
	st.set_color(tone)
	var at := func(u: float, v: float):
		var p: Vector3 = c[0] * (1.0 - u - v) + c[1] * u + c[2] * v
		return p + Vector3(0, 0, belly * 27.0 * u * v * (1.0 - u - v) + belly * 2.0 * u * (1.0 - u - v))
	for i in 4:
		for j in 4 - i:
			var tris := [[Vector2(i, j), Vector2(i + 1, j), Vector2(i, j + 1)]]
			if i + j < 3: tris.append([Vector2(i + 1, j), Vector2(i + 1, j + 1), Vector2(i, j + 1)])
			for t in tris:
				var a: Vector3 = at.call(t[0].x / 4.0, t[0].y / 4.0)
				var b: Vector3 = at.call(t[1].x / 4.0, t[1].y / 4.0)
				var d: Vector3 = at.call(t[2].x / 4.0, t[2].y / 4.0)
				var n := (b - a).cross(d - a).normalized()
				st.set_normal(n)
				for v in [a, d, b]: st.add_vertex(v)
				st.set_normal(-n)
				for v in [a, b, d]: st.add_vertex(v)
