# THE FAR SHORE: the low city across the water. New York stands between rivers a kilometre wide, and every photograph of it from
# the air goes on to the horizon in streets and low roofs; the town on its own in an open sea read as a model on a table.
# Across the town's river the far bank is near, at the harbor the land draws back and leaves the way to the sea open
# (the waters' own names, citygen's "water" labels, say which is where). Nobody can go or build there.
#
# One sheet of land, and one box for each row of houses, shed, apartment block and tower, in eight sectors so that what is
# behind the camera is not drawn. High draws those nearest the water (NEAR), and the sheet's own picture of a low city goes on
# behind them; Low and Medium have the sheet alone. Out of the sun's shadow map: far_shore.gdshader works the shade of the
# streets out itself. Made once with the town, on a thread of its own, from the town's seed.
#
# The bank itself changes every few hundred metres as New York's do (STRETCH): a park behind a sea wall, yards with barges at a
# bulkhead, a highway behind broken stone, rail yards, houses on a promenade, trees gone wild over mud. What stands there are the
# same boxes (`_strip`, `_piers`), and the sheet paints the ground between them by the same list.
extends Node3D

const SPOKES := 256
const LAND := [0.0, 14.0, 90.0, 400.0, 1100.0, 2400.0, 4600.0, 8200.0, 10500.0, 12000.0, 14500.0, 18000.0, 21000.0, 24000.0, 30000.0, 37000.0, 43000.0]
# (metres inland from the bank: the rings of the land's sheet. It ends past the last hills that stand out against the sky)
const BUILT := 5200.0          # metres inland that are built up with boxes; the sheet goes on alone
const NEAR := 1350.0           # ... on High
const STRETCH := 120.0         # metres of bank of one kind at least; strip[] says which: 0 park, 1 yards, 2 highway, 3 rails, 4 houses, 5 wild
const STRIP := 46.0            # metres from the water to the first streets
const GONE := 20000.0          # no land on this spoke
const SEEN := 9000.0           # metres from the town's middle: beyond that the sheet's own picture shows a house as well (far_shore.gdshader has it too)
const DRAWS_OFF := 1.05        # radians to either side of the harbor's mouth in which the coast draws back to the open sea
const BLOCK := Vector2(232.0, 84.0)      # a block of row houses with its streets: 70 by 215 m in Brooklyn and Queens

var centre := Vector2.ZERO     # of the town, metres east and north
var bank := PackedFloat32Array()      # where the far bank is on each spoke, metres from the centre
var lean := PackedFloat32Array()      # how squarely the spoke meets it: metres from the water for each metre along the spoke
var run := PackedFloat32Array()       # and how far along the water that is from the first, metres (one more: all the way round)
var strip := PackedFloat32Array()     # what each STRETCH of it is
var stretch := STRETCH         # metres
var middles := []              # where the far side is built up high: [where, how high, how wide]
var mouth := 0.0               # which way the sea lies open, radians from north toward east,
var mouth_wide := 0.0          # and how wide, to each side
var _seed := 1
var _task := -1
var _made := []                # what the thread made: [the land's arrays], or [the boxes of each sector, metres inland they go to]
var land_mat := ShaderMaterial.new()
var box_mat := ShaderMaterial.new()
static var _box: ArrayMesh


static func h(a: float, b: float, c := 0.0) -> float:
	var x := sin(a * 127.1 + b * 311.7 + c * 74.7) * 43758.5453
	return x - floorf(x)


static func _soft(x: float, y: float) -> float:
	var i := Vector2(floorf(x), floorf(y))
	var f := Vector2(x, y) - i
	f = f * f * (Vector2(3, 3) - 2.0 * f)
	return lerpf(lerpf(h(i.x, i.y), h(i.x + 1.0, i.y), f.x), lerpf(h(i.x, i.y + 1.0), h(i.x + 1.0, i.y + 1.0), f.x), f.y)


# `ring` the town's own coast, `waters` [name, where], metres east and north
func begin(ring: PackedVector2Array, waters: Array, p_seed: int) -> void:
	_seed = posmod(p_seed, 9973)      # (small enough for a float's fractions)
	var box := Rect2(ring[0], Vector2.ZERO)
	for p in ring: box = box.expand(p)
	centre = box.get_center()
	box_mat.shader = preload("res://far_shore.gdshader")
	land_mat.shader = Shader.new()
	land_mat.shader.code = box_mat.shader.code.replace("shader_type spatial;", "shader_type spatial;\n#define LAND")
	land_mat.set_shader_parameter("centre", Vector2(centre.x, -centre.y))
	_shape(ring, waters)
	land_mat.set_shader_parameter("strip", strip)
	land_mat.set_shader_parameter("stretch", stretch)
	_task = WorkerThreadPool.add_task(_build_land, false, "the far shore")


func _process(_d: float) -> void:
	if _task < 0 or not WorkerThreadPool.is_task_completed(_task): return
	_stand()


func _exit_tree() -> void:
	if _task >= 0: WorkerThreadPool.wait_for_task_completion(_task)
	_task = -1


# for a picture
func settle() -> void:
	while _task >= 0: _stand()


func _stand() -> void:
	WorkerThreadPool.wait_for_task_completion(_task)
	_task = -1
	if _made.size() == 1:
		var land := ArrayMesh.new()
		land.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, _made[0])
		var mi := MeshInstance3D.new()
		mi.name = "Land"
		mi.mesh = land
		mi.material_override = land_mat
		_plain(mi)
		add_child(mi)
	else:
		_clear_houses()
		_to = _made[1]
		_rich = _made[2]
		for rows in _made[0]:
			if rows.is_empty(): continue
			var mm := MultiMesh.new()
			mm.transform_format = MultiMesh.TRANSFORM_3D
			mm.use_custom_data = true
			load("res://world.gd")._filled(mm, _cube(), rows)      # (once on the card: it never moves)
			var b := MultiMeshInstance3D.new()
			b.multimesh = mm
			b.material_override = box_mat
			_plain(b)
			b.add_to_group("far_houses")
			add_child(b)
	_made = []
	set_tier(_tier)


func _plain(g: GeometryInstance3D) -> void:
	g.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	g.gi_mode = GeometryInstance3D.GI_MODE_DISABLED
	g.layers = preload("res://layers.gd").SMALL      # (left out of the city's reflection)


# the houses only where there is time for them: 0 the land alone, 1 those near the water, 2 all, 3 (Extreme and Ultra) with smaller
# lots and everything on the roofs
var _tier := 2
var _to := 0.0                 # metres inland to which houses stand now,
var _rich := false             # and whether they are the fuller ones
func set_tier(t: int) -> void:
	_tier = t
	var to: float = [0.0, NEAR, BUILT, BUILT][t]
	if (to != _to or (t > 0 and (t == 3) != _rich)) and _task < 0:
		if to > 0.0: _task = WorkerThreadPool.add_task(_build_houses.bind(to, t == 3), false, "the far shore's houses")
		else: _clear_houses()
	land_mat.set_shader_parameter("built", _to)
	set_process(_task >= 0)


func _clear_houses() -> void:
	_to = 0.0
	for c in get_children():
		if c.is_in_group("far_houses"): c.queue_free()


# a box a metre each way without a floor: x along, z across, standing on y 0
static func _cube() -> ArrayMesh:
	if _box: return _box
	var v := PackedVector3Array(); var n := PackedVector3Array(); var ix := PackedInt32Array()
	for f in [[Vector3.UP, Vector3.RIGHT, Vector3.BACK], [Vector3.BACK, Vector3.RIGHT, Vector3.UP], [Vector3.FORWARD, Vector3.LEFT, Vector3.UP],
			[Vector3.RIGHT, Vector3.FORWARD, Vector3.UP], [Vector3.LEFT, Vector3.BACK, Vector3.UP]]:
		var at := v.size()
		var mid: Vector3 = Vector3(0, 0.5, 0) + f[0] * 0.5
		for c in [[-1, -1], [1, -1], [1, 1], [-1, 1]]:
			v.append(mid + f[1] * 0.5 * c[0] + f[2] * 0.5 * c[1])
			n.append(f[0])
		ix.append_array([at, at + 2, at + 1, at, at + 3, at + 2] if f[0] != Vector3.UP else [at, at + 1, at + 2, at, at + 2, at + 3])
	var a := []
	a.resize(Mesh.ARRAY_MAX)
	a[Mesh.ARRAY_VERTEX] = v
	a[Mesh.ARRAY_NORMAL] = n
	a[Mesh.ARRAY_INDEX] = ix
	_box = ArrayMesh.new()
	_box.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, a)
	return _box


static func _toward(az: float) -> Vector2: return Vector2(sin(az), cos(az))
static func _apart(a: float, b: float) -> float: return absf(wrapf(a - b, -PI, PI))


# Where the far bank runs: so far from the town's own coast on each spoke.
func _shape(ring: PackedVector2Array, waters: Array) -> void:
	var near := h(_seed, 1.0) * TAU
	mouth = near + PI
	for w in waters:
		var q: Vector2 = w[1] - centre
		var last: String = String(w[0]).get_slice(" ", String(w[0]).get_slice_count(" ") - 1)
		if last == "River": near = atan2(q.x, q.y)
		elif last in ["Harbor", "Bay", "Roads"]: mouth = atan2(q.x, q.y)
	if _apart(near, mouth) < 1.2: mouth = near + signf(wrapf(mouth - near, -PI, PI) + 1e-4) * 1.2
	mouth_wide = 0.14
	var own := PackedFloat32Array()
	own.resize(SPOKES)
	for k in SPOKES:
		var d := _toward(TAU * k / SPOKES)
		for i in ring.size():
			var a := ring[i] - centre
			var b := ring[(i + 1) % ring.size()] - centre
			var den := d.cross(b - a)
			if absf(den) < 1e-6: continue
			var t := a.cross(b - a) / den
			var s := a.cross(d) / den
			if t > own[k] and s >= 0.0 and s <= 1.0: own[k] = t
	bank.resize(SPOKES)
	for k in SPOKES:
		var az := TAU * k / SPOKES
		var coast := 0.0
		var weight := 0.0
		for j in range(-10, 11):      # (the coast evened out: a far bank does not follow every slip)
			coast += own[(k + j + SPOKES) % SPOKES] * (11.0 - absf(j))
			weight += 11.0 - absf(j)
		coast = maxf(coast / weight, own[k] - 60.0)
		var ring_at := _toward(az) * 2.1
		var wide := lerpf(1150.0, 2100.0, _soft(ring_at.x + _seed * 0.37, ring_at.y + 5.0))
		wide = lerpf(820.0, wide, smoothstep(0.35, 1.3, _apart(az, near)))
		var out := _apart(az, mouth)
		wide = lerpf(3800.0, wide, smoothstep(mouth_wide, mouth_wide + 0.75, out))
		wide += 170.0 * (_soft(ring_at.x * 5.0 + 9.0, ring_at.y * 5.0 + _seed) - 0.5) + 60.0 * (_soft(ring_at.x * 17.0, ring_at.y * 17.0) - 0.5)
		# (toward the open sea the coast draws off in one long slant, as Brooklyn's and Staten Island's do past the Narrows, until the haze
		# has it. It went back within three degrees, and from the air the land was cut off along a ruler)
		var off := clampf(1.0 - (out - mouth_wide) / DRAWS_OFF, 0.0, 1.0)
		var capes := 0.34 * (_soft(ring_at.x * 7.0 + 4.0, ring_at.y * 7.0 + _seed * 0.7) - 0.5) + 0.16 * (_soft(ring_at.x * 23.0 + 8.0, ring_at.y * 23.0) - 0.5)
		bank[k] = (coast + wide) * exp(0.55 * off + 1.7 * pow(off, 5.0)) * (1.0 + capes * smoothstep(0.1, 0.6, off)) + (GONE if out < mouth_wide else 0.0)
	lean.resize(SPOKES)
	for k in SPOKES:
		var grows := minf(bank[(k + 1) % SPOKES], GONE) - minf(bank[(k + SPOKES - 1) % SPOKES], GONE)
		lean[k] = 1.0 / sqrt(1.0 + pow(grows / (2.0 * TAU / SPOKES * bank[k]), 2.0))
	run.resize(SPOKES + 1)
	for k in SPOKES:
		var b := bank[(k + 1) % SPOKES]
		run[k + 1] = run[k] + minf((_toward(TAU * (k + 1) / SPOKES) * b - _toward(TAU * k / SPOKES) * bank[k]).length(), 420.0)
	stretch = maxf(STRETCH, run[SPOKES] / 127.0)
	# the far side has a middle of its own, on the bank nearest the town, and a few rows of newer towers along the water
	middles = [[centre, 1.0, 900.0]]
	var most := INF
	for k in SPOKES:
		if bank[k] < most:
			most = bank[k]
			middles[0][0] = centre + _toward(TAU * k / SPOKES) * (bank[k] + 420.0)
	for i in 7:
		var k := int(SPOKES * (i + 0.8 * h(_seed, i, 21.0)) / 7.0) % SPOKES
		if bank[k] > 8000.0: continue
		middles.append([centre + _toward(TAU * k / SPOKES) * (bank[k] + 190.0), 0.45 + 0.4 * h(_seed, i, 22.0), 330.0 + 260.0 * h(_seed, i, 23.0)])
	while strip.size() < 128:
		var kind: float = [1, 0, 2, 4, 1, 5, 3, 0, 2, 1, 5, 0][int(h(_seed, strip.size(), 31.0) * 11.99)]
		var p := _spot(minf(strip.size() * stretch, run[SPOKES] - 1.0), 60.0)
		for m in middles: if kind in [1.0, 3.0, 5.0] and p.distance_to(m[0]) < m[2] * 0.8: kind = 4.0 if h(_seed, strip.size(), 32.0) < 0.5 else 0.0      # (no yards before the towers)
		for i in 1 + int(h(_seed, strip.size(), 33.0) * 2.6): strip.append(kind)
	strip.resize(128)


# metres inland of something `out` metres past the bank along its spoke: near the water by the shortest way to it
func _off_bank(az: float, out: float) -> float:
	return out * lerpf(lean[int(fposmod(az, TAU) / TAU * SPOKES) % SPOKES], 1.0, smoothstep(0.0, 4500.0, out))


func bank_at(az: float) -> float:
	var x := fposmod(az, TAU) / TAU * SPOKES
	var k := int(x)
	return lerpf(bank[k % SPOKES], bank[(k + 1) % SPOKES], x - k)


# how the land lies: a bulkhead at the water, low ground behind it, hills of 20 to 60 m farther off, and behind those the long
# wooded ridges that close every view west of New York: the Watchungs at 12 and 20 km, 120 to 180 m high, the Highlands at 40, 350 m.
# (`_bend`: the earth falls away by 17 m in 20 km and by 87 in 40, and the sea with it: day_light.gdshaderinc)
func _bend(p: Vector2) -> float: return 6.7e-8 * pow(maxf(p.length() - 4000.0, 0.0), 2.0)


func height(p: Vector2, inland: float) -> float:
	var low := 2.4 + 5.0 * smoothstep(60.0, 900.0, inland) * _soft(p.x / 900.0 + 3.0, p.y / 900.0) - _bend(p)
	# (beside the harbor's mouth it all runs down to the sea: cut off there, the hills stood against the sky like a wall)
	var by_sea := _apart(atan2(p.x - centre.x, p.y - centre.y), mouth) - mouth_wide
	# (and goes under it sooner the farther off: one way round for all of it, and the land ended in an upright step on the horizon)
	var ends := smoothstep(0.02, 0.12, by_sea - 0.36 * smoothstep(0.0, 26000.0, inland) - 0.07 * _soft(inland / 2300.0, _seed * 0.9) * smoothstep(0.0, 2000.0, inland))
	low += 9.0 * smoothstep(1500.0, 5000.0, inland) * smoothstep(0.10, 0.34, by_sea) - 12.0 * (1.0 - ends)
	low += 62.0 * smoothstep(900.0, 5200.0, inland) * pow(_soft(p.x / 2600.0 + _seed * 0.11, p.y / 2600.0 + 7.0), 2.0) * smoothstep(0.05, 0.30, by_sea)
	if inland < 8000.0: return low
	var even := _soft(p.x / 7000.0 + 2.0, p.y / 7000.0 + _seed * 0.13)
	var ridge := (1.0 - smoothstep(0.0, 2600.0, absf(inland - 12000.0))) * lerpf(70.0, 150.0, even)
	ridge = maxf(ridge, (1.0 - smoothstep(0.0, 3200.0, absf(inland - 21000.0))) * lerpf(170.0, 90.0, even))
	ridge = maxf(ridge, smoothstep(26000.0, 37000.0, inland) * lerpf(190.0, 380.0, _soft(p.x / 9000.0 + 5.0, p.y / 9000.0)))
	return low + ridge * smoothstep(0.06, 0.55, by_sea) * ends


func _build_land() -> void:
	var v := PackedVector3Array()
	var uv := PackedVector2Array()      # x metres inland, y metres along the water
	var ix := PackedInt32Array()
	var rings := LAND.size() + 1
	var dry := PackedByteArray()      # 1 where it stands above the sea, or less than two meters under it
	for k in SPOKES + 1:
		var d := _toward(TAU * k / SPOKES)
		for r in rings:
			var inland: float = -3.0 if r == 0 else LAND[r - 1]
			var p := centre + d * (bank[k % SPOKES] + inland / lerpf(lean[k % SPOKES], 1.0, smoothstep(0.0, 2400.0, inland)))
			var z := -4.0 - _bend(p) if r == 0 else height(p, inland)
			v.append(Vector3(p.x, z, -p.y))
			uv.append(Vector2(inland, run[k]))
			dry.append(1 if r > 0 and z + _bend(p) > -2.7 else 0)
	for k in SPOKES:
		if minf(bank[k], bank[(k + 1) % SPOKES]) > 2.2 * GONE: continue      # (by then it lies under the sea: height)
		for r in rings - 1:
			var a := k * rings + r
			var b := a + rings
			if dry[a] + dry[a + 1] + dry[b] + dry[b + 1] == 0: continue
			ix.append_array([a, a + 1, b, b, a + 1, b + 1])
	var land := []
	land.resize(Mesh.ARRAY_MAX)
	land[Mesh.ARRAY_VERTEX] = v
	land[Mesh.ARRAY_TEX_UV] = uv
	land[Mesh.ARRAY_INDEX] = ix
	_made = [land]


var _full := false             # (what the thread works on)
func _build_houses(to: float, rich: bool) -> void:
	_full = rich
	var sectors := []
	for i in 8: sectors.append(PackedFloat32Array())
	_houses(sectors, to)
	_made = [sectors, to, rich]


# kinds of box (far_shore.gdshader): 0 row houses, 1 apartments and offices, 2 sheds, 3 the ground of a block, 4 trees, 5 piers,
# 6 round things (tanks, stacks), 7 things in a row (containers, trailers, rail cars), 8 barges, 9 boats at their docks, 10 old piles,
# 11 plain walls (the houses of lifts on roofs). `across` how far off the next wall stands and `shade` how high it is: its shadow.
func _put(out: Array, p: Vector2, along: Vector2, size: Vector3, z: float, kind: int, tone: float, across := 20.0, shade := -1.0) -> void:
	var s := Vector3(along.x, 0.0, -along.y) * size.x           # along the block
	var t := Vector3(along.y, 0.0, along.x) * size.z            # across it
	var az := atan2(p.x - centre.x, p.y - centre.y)
	out[int(fposmod(az, TAU) / TAU * 8.0) % 8].append_array([s.x, 0.0, t.x, p.x, 0.0, size.y, 0.0, z, s.z, 0.0, t.z, -p.y,
		float(kind), tone, across, minf(size.y, 60.0) * 0.95 if shade < 0.0 else shade])


# The built-up land as far as `to`: quarters of a kilometre or so, each with its own turn of the street grid and its own kind of
# building.
func _houses(out: Array, to: float) -> void:
	var quarters := []
	var step := 980.0
	var far := 0.0
	for b in bank: if b < 9000.0: far = maxf(far, b)
	far += to
	var n := int(ceilf(far / step))
	var base := h(_seed, 4.0) * PI
	for i in range(-n, n + 1):
		for j in range(-n, n + 1):
			var p := centre + (Vector2(i, j) + Vector2(h(i, j, 1.0), h(i, j, 2.0)) * 0.7 - Vector2(0.35, 0.35)) * step
			var inland := _inland(p)
			if inland < -900.0 or inland > to + 900.0: continue
			quarters.append([p, base + (h(i, j, 3.0) - 0.5) * 1.7, h(i, j, 5.0)])
	var taken := {}      # (by cells of 130 m: the blocks near the water, for what stands between them and it)
	for q in quarters:
		var along := Vector2.from_angle(q[1])
		var aside := along.orthogonal()
		var near := quarters.filter(func(o): return o[0] != q[0] and q[0].distance_squared_to(o[0]) < 9.0e6)
		for i in range(-4, 5):
			for j in range(-11, 12):
				var p: Vector2 = q[0] + along * i * BLOCK.x + aside * j * BLOCK.y
				var inland := _inland(p)
				if inland < 20.0: continue
				# (toward the last ones fewer and fewer stand, and the sheet's own picture shows between them)
				var deep := maxf(inland, p.distance_to(centre) - SEEN + to) / to
				if deep > 1.0 or h(p.x * 0.031, p.y * 0.027, 6.0) < smoothstep(0.72, 1.0, deep): continue
				var mine := p.distance_squared_to(q[0])
				var other := false
				for o in near:
					if p.distance_squared_to(o[0]) < mine:
						other = true
						break
				if other: continue
				var half := 107.0
				if inland < 190.0:      # (as much of the block as the land behind the strip has room for)
					var most := 0
					var first := 0
					var long := 0
					for k in range(-8, 9):
						var c := p + along * k * 13.4
						long = long + 1 if minf(_inland(c + aside * 35.0), _inland(c - aside * 35.0)) > STRIP else 0
						if long > most:
							most = long
							first = k - long + 1
					if most < 4: continue
					half = (most - 1) * 6.7
					p += along * (first + (most - 1) * 0.5) * 13.4
					inland = _inland(p)
				if inland < 300.0:
					var cell := Vector2i((p / 130.0).round())
					if not taken.has(cell): taken[cell] = []
					taken[cell].append([p, along, half])
				var middle := 0.0
				for m in middles: middle = maxf(middle, m[1] * (1.0 - smoothstep(m[2] * 0.3, m[2], p.distance_to(m[0]))))
				_block(out, p, along, aside, half, inland, q[2], middle)
	_by_water(out, taken)
	_piers(out)


func _inland(p: Vector2) -> float:
	var az := atan2(p.x - centre.x, p.y - centre.y)
	return _off_bank(az, p.distance_to(centre) - bank_at(az))


func _block(out: Array, p: Vector2, along: Vector2, aside: Vector2, half: float, inland: float, quarter: float, middle: float) -> void:
	var a := h(p.x * 0.013, p.y * 0.017, _seed)
	var b := h(p.x * 0.019, p.y * 0.011, _seed + 3.0)
	var z := height(p, inland)
	var far := inland > 3200.0      # (from there on whole rows, no gardens' trees)
	var all := 2.0 * half - 8.0     # metres its rows are long
	var works := inland < 420.0 and quarter < 0.5
	var woods := _soft(p.x / 1300.0 + _seed * 0.31, p.y / 1300.0 + 3.0)
	var park := a < 0.065 or (woods > 0.80 and inland > 300.0)
	if inland < (2400.0 if _full else 450.0): _put(out, p, along, Vector3(2.0 * half, 0.5, 66.0), z, 3, 0.9 if park else 0.1 if works else 0.3 + 0.3 * b, 0.0)
	if park:
		for k in 9: _put(out, p + along * (h(k, a) - 0.5) * (all - 16.0) + aside * (h(k, b, 2.0) - 0.5) * 52.0, along.rotated(k), Vector3(22.0 + 12.0 * h(k, a, 4.0), 13.0 + 5.0 * b, 16.0), z, 4, h(k, a, 7.0))
		return
	if middle > 0.0 and a < 0.45 + 0.6 * middle:
		_lots(out, p, along, aside, half - 3.0, z, middle, a, b)
		return
	if works:
		_works(out, p, along, aside, half - 3.0, z, a, b)
		return
	if _soft(p.x / 420.0 + 17.0, p.y / 420.0 + _seed * 0.17) > 0.79 and half > 60.0:      # brick flats in the form of a cross among lawns and trees
		var tall := 18.0 + 36.0 * _soft(p.x / 500.0, p.y / 500.0 + 9.0)
		for k in 1 + int(b * 3.0):
			var at := p + along * ((k - 1) * 74.0 + 44.0 * (h(k, a) - 0.5)) * half / 107.0 + aside * 30.0 * (h(k, b) - 0.5)
			var way := along.rotated(0.9 * (h(b, k) - 0.5) + (0.0 if k % 2 == 0 else PI * 0.25))
			# (each of its own brick and height: all alike they stood in one red brown wall)
			var high := tall * (0.55 + 0.75 * h(a, k, 8.0))
			var brick: float = [0.05, 0.10, 0.17, 0.30, 0.38, 0.80][int(h(b, k, 9.0) * 5.99)]
			_put(out, at, way, Vector3(44.0, high, 14.0), z, 1, brick, 60.0, 9.0)
			_put(out, at, way.orthogonal(), Vector3(38.0, high + 0.4, 13.0), z, 1, brick, 60.0, 9.0)
			if _full and not far: _put(out, at, way, Vector3(9.0, 4.6, 8.0), z + high, 11, brick, 90.0, 0.0)
		for k in 6: _put(out, p + along * ((k - 2.5) * 36.0 + 14.0 * (h(k, b, 5.0) - 0.5)) * half / 107.0 + aside * 26.0 * signf(h(k, a, 3.0) - 0.5), along, Vector3(25.0, 12.0 + 4.0 * b, 13.0), z, 4, h(k, a, 7.0))
		return
	# No two blocks of a kind side by side. All of them two whole rows of one height with one line of trees between, the land across
	# the river was ruled like corduroy.
	along = along.rotated(0.07 * (b - 0.5))
	aside = along.orthogonal()
	var made := h(p.x * 0.023, p.y * 0.029, _seed + 5.0)
	if made < 0.13:      # rows that front the avenues, across the block
		for k in 2 + int(1.99 * b) if half > 60.0 else 1:
			var s := h(k, made, a)
			_put(out, p + along * ((k + 0.5) / (2.0 + int(1.99 * b)) - 0.5) * all * 0.94, aside * (1.0 if s < 0.5 else -1.0), Vector3(40.0 + 24.0 * s, 8.0 + 9.0 * h(s, k), 13.0 + 7.0 * h(k, s)), z, 0 if s < 0.6 else 1, h(s, a), 50.0)
		_put(out, p + along * all * 0.3 * (b - 0.5), aside, Vector3(50.0, 9.0 + 5.0 * b, 18.0), z, 4, h(a, b, 7.0))
		return
	if made < 0.30:      # flats of four to nine floors, each by itself
		var n := 2 + int(2.99 * a) if half > 60.0 else 2
		for k in n:
			var s := h(k, made, b)
			_put(out, p + along * ((k + 0.3 + 0.4 * h(k, a, 3.0)) / n - 0.5) * all * 0.9 + aside * 17.0 * (1.0 if k % 2 == 0 else -1.0), along, Vector3(26.0 + 30.0 * s, 14.0 + 15.0 * h(s, k), 17.0 + 7.0 * h(k, s)), z, 1, h(s, b) * 0.84, 34.0, 11.0)
		_put(out, p + along * half * (b - 0.5), along, Vector3(all * (0.3 + 0.3 * b), 10.0 + 4.0 * a, 12.0), z, 4, h(a, b, 7.0))
		return
	if made < 0.42:      # one large low roof, a school's or a garage's, and its yard
		var l := minf(46.0 + 64.0 * a, all * 0.72)
		var to := signf(b - 0.5)
		_put(out, p + along * (all - l) * 0.5 * to, along, Vector3(l, 6.5 + 7.5 * b, 34.0 + 22.0 * h(a, made)), z, 2 if a < 0.6 else 1, h(b, made), 44.0, 9.0)
		if all - l > 20.0: _put(out, p - along * (l * 0.5 + 2.0) * to + aside * 23.0 * (1.0 if a < 0.5 else -1.0), along, Vector3(all - l - 9.0, 9.0 + 6.0 * a, 13.5), z, 0, h(made, a), 50.0)
		if b < 0.7: _put(out, p - along * (l * 0.5 + 6.0) * to - aside * 20.0 * (1.0 if a < 0.5 else -1.0), along, Vector3((all - l) * 0.7, 9.0 + 4.0 * b, 14.0), z, 4, h(a, b, 7.0))
		return
	for side: float in [-1.0, 1.0]:
		var s := h(a, side, b)
		var r := h(b, side, 5.0)
		var tall := 7.5 + 5.5 * h(quarter, side, a) + (6.0 if s > 0.84 else 0.0)
		# two lengths of houses with a gap between them, now and then a block of flats for one of them or a yard at a corner
		var gap := 5.0 + (minf(26.0, all * 0.25) * h(r, s) if r > 0.62 else 0.0)
		var l := (all - gap) * (0.28 + 0.44 * r)
		var flats := h(b, side, 6.0) < 0.27
		var back := 2.5 * (r - 0.5)
		_put(out, p + aside * side * (23.5 + back) - along * (all - l) * 0.5, along, Vector3(l, 14.0 + 12.0 * s if flats else tall, 17.0 if flats else 13.5), z, 1 if flats else 0, s * 0.8 if flats else s, 30.0 if side > 0.0 or far else 18.0)
		if h(s, r, 8.0) > 0.11: _put(out, p + aside * side * (23.5 - back) + along * (l + gap) * 0.5, along, Vector3(all - gap - l, tall * (0.72 + 0.66 * h(a, side, 2.0)), 13.5), z, 0, h(s, a), 30.0)
		if not far and s > 0.70: _put(out, p + aside * side * 21.0 + along * (l - all * 0.5), along, Vector3(24.0, 15.0 + 13.0 * b, 19.0), z, 1, h(s, b) * 0.8, 30.0, 11.0)
	var of := 0.34 + 0.56 * h(a, b, 3.0)      # (and the trees in the gardens stand in groups)
	if far or (not _full and inland > 600.0):
		if b < 0.84: _put(out, p + along * all * (0.5 - 0.5 * of) * (2.0 * h(b, a, 4.0) - 1.0), along, Vector3(all * of, 8.5 + 6.0 * a, 15.0), z, 4, h(a, b, 7.0))
	else:
		_put(out, p + along * all * (0.5 - 0.5 * of) * (2.0 * h(b, a, 4.0) - 1.0), along, Vector3(all * of, 9.0 + 6.0 * b, 10.0), z, 4, h(a, b, 7.0))
		of = 1.15 - of
		if a < 0.80: _put(out, p + aside * (BLOCK.y * 0.5 - 4.5) + along * all * (0.5 - 0.5 * of) * (2.0 * h(a, b, 6.0) - 1.0), along, Vector3(all * of, 9.0 + 5.0 * a, 8.0), z, 4, h(b, a, 7.0))      # and the street's


# A block where the far side is built up high: two rows of lots from ten to fifty metres wide, each built in its own time. Most carry
# four to fourteen floors, one in so many a tower, and some are a yard with trees or parked cars.
func _lots(out: Array, p: Vector2, along: Vector2, aside: Vector2, half: float, z: float, middle: float, a: float, b: float) -> void:
	for side: float in [-1.0, 1.0]:
		var x := -half
		var i := 0
		while x < half - 9.0:
			i += 1
			var r := h(a * 91.0 + i, side, b)
			var q := h(b * 77.0 + i, side, a)
			var w := minf((12.0 if _full else 17.0) + 44.0 * r * r + 10.0 * q, half - x)
			if half - x - w < 11.0: w = half - x
			var deep := 22.0 + 9.0 * q
			var at := p + along * (x + w * 0.5) + aside * side * (33.0 - deep * 0.5 - 1.0)
			var way := along * side
			var t := h(q, r, 3.0)
			var use := h(r, q, 5.0)
			x += w
			if use < 0.13:      # nothing built: cars and trees
				if use < 0.05: _put(out, at, along, Vector3(w - 4.0, 2.0, 11.0), z + 0.5, 7, 0.5 + 0.4 * t, 60.0, 0.0)
				_put(out, at, along, Vector3(maxf(w - 3.0, 9.0), 9.0 + 5.0 * t, 9.0), z, 4, t)
			elif use > 0.94 - 0.30 * middle and w > 15.0:
				_tower(out, at, way, w - 1.0, 42.0 + 105.0 * middle * (0.25 + 0.75 * t * t), deep, z, h(t, a, 9.0), h(t, b, 2.0))
			else:
				var tall := 11.0 + (9.0 + 34.0 * middle) * h(use, t) + (8.0 * middle if w > 30.0 else 0.0)
				var tone := h(t, use, 4.0) * 0.86
				_put(out, at, way, Vector3(w - 0.4, tall, deep), z, 1, tone, 24.0, 8.0 + 26.0 * middle * h(t, a))
				if w > (14.0 if _full else 40.0): _put(out, at + along * (t - 0.5) * (w - 9.0), way, Vector3(4.0 + 5.0 * r, 3.0 + 2.0 * q, 4.5 + 3.0 * t), z + tall, 11, tone, 90.0, 0.0)
				if _full and tall > 20.0 and t > 0.72: _put(out, at + along * (0.4 - t) * (w - 8.0) * 0.8, way, Vector3(4.0, 6.5, 4.0), z + tall, 6, 0.1, 90.0, 0.0)      # (the tank)
	_put(out, p + aside * (BLOCK.y * 0.5 - 5.0), along, Vector3(2.0 * half - 4.0, 9.0 + 4.0 * a, 8.0), z, 4, h(b, a, 7.0))      # the street's trees


# One of the far side's tall buildings, as New York has them: a slab of brick flats; a tower of flats, its corners cut; an old one that
# steps back toward the top; glass over a low base. Their parts all stand on the ground one in another, so a floor is a floor in each.
func _tower(out: Array, p: Vector2, along: Vector2, w: float, tall: float, deep: float, z: float, tone: float, shape: float) -> void:
	var off := along * (shape - 0.5) * 6.0
	if w > 36.0 and shape < 0.6:      # the slab, one or two wings off its back
		tall = minf(tall, 74.0)
		tone = tone * 0.8
		_put(out, p, along, Vector3(w, tall, 16.5), z, 1, tone, 40.0, 13.0)
		_put(out, p - along * w * (0.2 + 0.1 * shape), along, Vector3(15.0, tall + 0.3, deep), z, 1, tone, 40.0, 13.0)
		if w > 46.0: _put(out, p + along * w * (0.28 - 0.1 * shape), along, Vector3(15.0, tall + 0.3, deep), z, 1, tone, 40.0, 13.0)
		_put(out, p + off, along, Vector3(9.0, 5.2, 8.0), z + tall, 11, tone, 90.0, 0.0)
		if _full: _put(out, p - along * w * 0.26, along, Vector3(6.0, 4.0, 7.0), z + tall, 11, tone, 90.0, 0.0)
		return
	w = minf(w, 30.0)
	if shape < 0.36:      # flats, the corners cut: two boxes crossed
		tone = tone * 0.86
		_put(out, p, along, Vector3(w, tall, deep * 0.66), z, 1, tone, 40.0, 15.0)
		_put(out, p, along, Vector3(w * 0.68, tall + 0.3, deep * 1.04), z, 1, tone, 40.0, 15.0)
		_put(out, p + off * 0.5, along, Vector3(w * 0.42, 6.0, deep * 0.4), z + tall, 11, tone, 90.0, 0.0)
	elif shape < 0.7:      # steps back
		tone = tone * 0.66
		_put(out, p, along, Vector3(w + 3.0, tall * (0.38 + 0.2 * tone), deep + 1.0), z, 1, tone, 30.0, 15.0)
		_put(out, p + off * 0.3, along, Vector3(w * 0.80, tall * 0.78, deep * 0.80), z, 1, tone, 40.0, 15.0)
		_put(out, p + off * 0.3, along, Vector3(w * 0.58, tall, deep * 0.60), z, 1, tone, 40.0, 15.0)
		_put(out, p + off * 0.3, along, Vector3(w * 0.26, 7.0, deep * 0.28), z + tall, 11, tone, 90.0, 0.0)
	else:      # the last forty years: half of them glass
		tone = 0.70 + 0.30 * tone if shape > 0.84 else tone * 0.8
		_put(out, p, along, Vector3(w + 2.0, 9.0 + 9.0 * shape, deep + 2.0), z, 1, fposmod(tone * 3.0, 1.0) * 0.8, 24.0, 12.0)
		_put(out, p + off * 0.4, along, Vector3(w * 0.72, tall, deep * 0.9), z, 1, tone, 40.0, 15.0)
		_put(out, p - off * 0.4, along, Vector3(w * 0.9, tall * (0.80 + 0.12 * shape), deep * 0.66), z, 1, tone, 40.0, 15.0)
		_put(out, p + off * 0.4, along, Vector3(w * 0.4, 5.5, deep * 0.5), z + tall, 11, tone, 90.0, 0.0)


# A block of works: sheds and brick shops of every size, and the yards between them with trailers, cars, tanks and weeds
func _works(out: Array, p: Vector2, along: Vector2, aside: Vector2, half: float, z: float, a: float, b: float) -> void:
	var x := -half
	var i := 0
	while x < half - 16.0:
		i += 1
		var r := h(a * 83.0 + i, b)
		var q := h(b * 59.0 + i, a)
		var t := h(r, q, 3.0)
		var w := minf(22.0 + 62.0 * r * r, half - x)
		if half - x - w < 16.0: w = half - x
		var at := p + along * (x + w * 0.5)
		x += w + 3.0 + 7.0 * q
		if q < 0.26:      # a yard
			for k in 2: if h(t, k, 2.0) < 0.75: _put(out, at + aside * (k * 30.0 - 15.0 + 6.0 * t), along, Vector3(w - 6.0, 3.9, 12.0), z + 0.5, 7, 0.45 * h(t, k), 60.0, 0.0)
			if t < 0.4: _put(out, at + aside * 28.0, along, Vector3(w - 4.0, 9.0 + 5.0 * r, 8.5), z, 4, r)
			elif t > 0.8: for k in 3: _put(out, at + along * (k - 1) * minf(w * 0.3, 19.0), along, Vector3(13.0 + 4.0 * r, 9.0 + 5.0 * q, 13.0 + 4.0 * r), z, 6, 0.5 + 0.4 * r, 60.0, 0.0)
		elif w < 34.0 and t < 0.6:      # brick shops, three to six floors
			for side: float in [-1.0, 1.0]:
				var tall := 9.0 + 13.0 * h(side, t)
				_put(out, at + aside * side * 18.0, along * side, Vector3(w, tall, 24.0 + 6.0 * q), z, 1, 0.7 * h(t, side), 22.0, 11.0)
				if _full: _put(out, at + aside * side * 16.0 + along * (r - 0.3) * 8.0, along, Vector3(5.0, 3.2, 5.0), z + tall, 11, 0.7 * h(t, side), 90.0, 0.0)
		else:
			var deep := 34.0 + 28.0 * t
			var tall := 5.5 + 7.5 * h(t, q)
			_put(out, at + aside * (62.0 - deep) * (r - 0.5), along, Vector3(w, tall, deep), z, 2, h(r, t), 24.0, 9.0)
			if t > 0.55: _put(out, at + aside * (62.0 - deep) * (r - 0.5) + along * w * 0.2, along, Vector3(w * 0.34, 2.6, deep * 0.3), z + tall, 11, 0.6 + 0.2 * q, 90.0, 0.0)
	_put(out, p + aside * (BLOCK.y * 0.5 - 5.0), along, Vector3(half * (0.7 + 0.6 * a), 8.0 + 4.0 * a, 7.5), z, 4, h(b, a, 7.0))


# so far along the bank and so far inland
func _spot(s: float, u: float) -> Vector2:
	var k := clampi(run.bsearch(s, false) - 1, 0, SPOKES - 1)
	var az := TAU * (k + (s - run[k]) / maxf(run[k + 1] - run[k], 0.01)) / SPOKES
	return centre + _toward(az) * (bank_at(az) + u / lean[k])


# (false where the bank runs out to sea at the harbor's mouth)
func _stands(s: float) -> bool:
	var k := clampi(run.bsearch(s, false) - 1, 0, SPOKES - 1)
	return maxf(bank[k], bank[(k + 1) % SPOKES]) < 6500.0 and absf(bank[k] - bank[(k + 1) % SPOKES]) < 330.0


# WHAT STANDS ALONG THE WATER, by the kind of each stretch of it, and behind that trees and small houses wherever the first blocks
# leave room. Between 3 and 14 boxes for every 50 m of the bank. Crowns hang out over the water here and there: the bank has no clean line.
func _by_water(out: Array, taken: Dictionary) -> void:
	var s := 0.0
	var i := 0
	while s < run[SPOKES] - 40.0:
		i += 1
		var long := 32.0 + 26.0 * h(i, _seed, 41.0)
		var at := s + long * 0.5
		s += long
		if not _stands(at): continue
		var t := (_spot(at + 12.0, 20.0) - _spot(at - 12.0, 20.0)).normalized()
		var d := Vector2(-t.y, t.x)
		if d.dot(_spot(at, 30.0) - _spot(at, 0.0)) < 0.0: d = -d
		var a := h(i, _seed, 42.0)
		var b := h(i, _seed, 43.0)
		var c := h(i, _seed, 44.0)
		var z := 2.3
		match int(strip[int(at / stretch) % strip.size()]):
			0:      # a park: trees in loose rows over lawn
				if a < 0.78: _put(out, _spot(at, (11.0 if c < 0.60 else 2.0) + 3.0 * b), t, Vector3(long * (0.55 + 0.45 * c), 11.0 + 4.0 * b, 8.5), z, 4, b)
				if c < 0.72: _put(out, _spot(at + 6.0 * (a - 0.5), 30.0 + 5.0 * a), t, Vector3(long * (0.6 + 0.4 * b), 12.0 + 5.0 * a, 17.0), z, 4, c)
			1:      # yards: containers, trailers, a shed, tanks; barges at the bulkhead
				if a < 0.30: _put(out, _spot(at, 17.0 + 6.0 * b), t, Vector3(long - 7.0, 2.6 * (1.0 + int(3.2 * c)), 12.2), z, 7, 0.90 + 0.09 * c, 60.0, 0.0)
				elif a < 0.52: _put(out, _spot(at, 14.0 + 9.0 * b), t, Vector3(long - 9.0, 3.9, 12.5), z, 7, 0.45 * c, 60.0, 0.0)
				elif a < 0.76: _put(out, _spot(at, 21.0 + 5.0 * b), t, Vector3(long - 6.0, 6.0 + 5.0 * c, 20.0 + 8.0 * b), z, 2, c, 40.0, 0.0)
				elif a < 0.84: for k in 2: _put(out, _spot(at + (k - 0.5) * 23.0, 23.0), t, Vector3(19.0, 8.0 + 7.0 * b, 19.0), z, 6, 0.5 + 0.4 * c, 60.0, 0.0)
				if b < 0.45: _put(out, _spot(at + 8.0 * (a - 0.5), 2.0 + 2.5 * a), t, Vector3(long * (0.3 + 0.5 * c), 5.0 + 4.0 * c, 7.0), z, 4, a)
				if c < 0.40: _put(out, _spot(at, 39.0), t, Vector3(long * 0.8, 9.0 + 4.0 * b, 8.5), z, 4, b)
				if b > 0.62: _put(out, _spot(at, -8.5), t, Vector3(minf(long - 3.0, 52.0), 3.2, 10.6), -0.9, 8, a, 60.0, 0.0)
			2:      # a highway behind broken stone, a line of trees on both sides
				if a < 0.62: _put(out, _spot(at, 8.5 if c < 0.45 else 2.5), t, Vector3(long * (0.45 + 0.55 * b), 8.0 + 5.0 * c if c < 0.45 else 4.0 + 4.0 * c, 8.0), z if c < 0.45 else 1.0, 4, b)
				if b < 0.70: _put(out, _spot(at, 42.5), t, Vector3(long * (0.5 + 0.5 * a), 10.0 + 4.0 * a, 8.5), z, 4, c)
			3:      # rails: trains stand on some of the tracks
				for k in 6: if h(i, k, 45.0 + _seed) < 0.30: _put(out, _spot(at + 20.0 * (a - 0.5), 9.6 + 4.6 * k), t, Vector3(minf(long * 1.25, 62.0), 3.9, 3.0), z + 0.4, 7, 0.452 + 0.44 * h(i, k, 46.0), 60.0, 0.0)
				if b < 0.35: _put(out, _spot(at, 41.0), t, Vector3(long * 0.9, 8.0 + 4.0 * c, 8.0), z, 4, a)
				elif b > 0.55 and _full: _put(out, _spot(at, 2.2), t, Vector3(long * (0.3 + 0.6 * c), 3.5 + 3.5 * a, 6.5), 1.0, 4, c)
			4:      # houses on a promenade
				if a < 0.80: _put(out, _spot(at, 27.0), t, Vector3(long - 7.0, 10.0 + 9.0 * b, 15.0), z, 0 if c < 0.45 else 1, 0.08 + 0.72 * b, 60.0, 0.0)
				_put(out, _spot(at, 12.5 if b < 0.62 else 2.8), t, Vector3(long * (0.5 + 0.5 * c), 7.0 + 3.0 * c, 7.5), z, 4, c)
				if b < 0.6: _put(out, _spot(at, 41.0), t, Vector3(long * 0.9, 9.0 + 4.0 * a, 8.5), z, 4, a)
			_:      # trees gone wild down to the water
				_put(out, _spot(at + 5.0 * (b - 0.5), 2.0 + 5.0 * c), t, Vector3(long * (0.75 + 0.3 * a), 6.5 + 4.0 * b, 10.0), 1.0, 4, a)
				if b < 0.85: _put(out, _spot(at, 20.0), t, Vector3(long, 10.0 + 5.0 * c, 17.0), z, 4, b)
				if c < 0.75: _put(out, _spot(at, 37.0), t, Vector3(long, 10.0 + 6.0 * a, 16.0), z, 4, c)
		if _full:      # bushes that grow out of the bank itself
			for k in 3: if h(i, k, 51.0 + _seed) < 0.45: _put(out, _spot(at + long * (h(i, k, 52.0) - 0.5), 2.0 * h(i, k, 53.0)), t, Vector3(6.0 + 14.0 * h(i, k, 54.0), 4.5 + 4.0 * h(i, k, 55.0), 8.0), 0.3, 4, h(i, k, 56.0))
		# and behind, up to the first streets
		for row in 4:
			var q := _spot(at + 18.0 * (h(i, row, 47.0) - 0.5), STRIP + 11.0 + 21.0 * row)
			var size := Vector3(20.0 + 12.0 * h(i, row, 48.0), 10.0 + 5.0 * h(i, row, 49.0), 16.0)
			if not _free(taken, q, t, size): continue
			var r := h(i, row, 50.0 + _seed)
			if r < 0.58: _put(out, q, t, size, z, 4, a)
			elif r < 0.72: _put(out, q, t, Vector3(size.x - 6.0, 6.0 + 8.0 * b, 13.0), z, 1, 0.8 * c, 40.0, 0.0)
			elif r < 0.84: _put(out, q, t, Vector3(size.x, 2.0, 11.0), z, 7, 0.55 + 0.3 * b, 60.0, 0.0)


# nothing of the blocks near the water under that
func _free(taken: Dictionary, p: Vector2, t: Vector2, size: Vector3) -> bool:
	var cell := Vector2i((p / 130.0).round())
	var aside := t.orthogonal()
	for i in [-1, 0, 1]:
		for j in [-1, 0, 1]:
			for b in taken.get(cell + Vector2i(i, j), []):
				var along: Vector2 = b[1]
				for x in [-0.5, 0.0, 0.5]:
					for y in [-0.5, 0.5]:
						var q: Vector2 = p + t * size.x * x + aside * size.z * y - b[0]
						if absf(q.dot(along)) < b[2] + 2.0 and absf(q.dot(along.orthogonal())) < 36.0: return false
	return true


# No two alike, as each was built for one trade: off the yards long decks with a shed or trailers on them, barges beside; off the
# promenades boats at floating docks; off the parks a deck with lawn and trees; and the piles of those that rotted away.
func _piers(out: Array) -> void:
	for j in strip.size():
		var kind := int(strip[j])
		var r := h(j, _seed, 6.0)
		var n: int = [1 if r < 0.66 else 0, 2 if r < 0.34 else 1 if r < 0.78 else 0, 1 if r < 0.3 else 0, 1 if r < 0.24 else 0, 1 if r < 0.6 else 0, 1 if r < 0.55 else 0][kind]
		if kind < 5 and h(j, _seed, 12.0) < 0.5 and _stands(stretch * (j + 0.5)) and stretch * (j + 1.0) < run[SPOKES] - 60.0:      # a wharf along the bank, which so does not run on in one line
			var s := stretch * (j + 0.3 + 0.4 * h(j, _seed, 13.0))
			var t := (_spot(s + 15.0, 0.0) - _spot(s - 15.0, 0.0)).normalized()
			var deep := 11.0 + 17.0 * h(j, _seed, 14.0)
			_put(out, _spot(s, 3.0 - deep * 0.5), t, Vector3(30.0 + 52.0 * h(j, _seed, 15.0), 2.9, deep), 0.0, 5, 0.1 if kind in [0, 4] else 0.25 + 0.7 * r, 60.0, 0.0)
		for i in n:
			var s := stretch * (j + (0.25 + 0.5 * i if n > 1 else 0.3 + 0.4 * h(j, i, 7.0)))
			if s > run[SPOKES] - 60.0 or not _stands(s): continue
			var t := (_spot(s + 15.0, 0.0) - _spot(s - 15.0, 0.0)).normalized()
			var out_to := Vector2(t.y, -t.x)
			if out_to.dot(centre - _spot(s, 0.0)) < 0.0: out_to = -out_to
			out_to = out_to.rotated(0.34 * (h(j, _seed, 8.0) - 0.5))      # (a slant of their own, the same for neighbours)
			var aside := out_to.orthogonal()
			var a := h(s, _seed, 9.0)
			var b := h(s, _seed, 10.0)
			var c := h(s, _seed, 11.0)
			var root := _spot(s, 4.0)
			if kind == 5 or (kind in [0, 2] and a < 0.3) or (kind == 1 and a < 0.16):      # piles: rows of them, some longer than others
				for k in 3 + int(3.0 * b):
					var long := (34.0 + 62.0 * b) * (0.45 + 0.55 * h(k, a))
					_put(out, root + out_to * (8.0 + long * 0.5 + 9.0 * h(k, b)) + aside * (k - 2) * (3.4 + 1.6 * c), out_to, Vector3(long, 2.0 + 0.5 * h(k, c), 0.5), -0.9, 10, h(k, a, 2.0), 60.0, 0.0)
				continue
			if kind == 4 and a < 0.6:      # boats
				_put(out, root + out_to * (10.0 + 18.0 + 14.0 * b), out_to, Vector3(36.0 + 28.0 * b, 1.5, 34.0), -0.9, 9, c, 60.0, 0.0)
				continue
			var long := 60.0 + 125.0 * b * (1.0 if kind == 1 else 0.55)
			var wide := 13.0 + 24.0 * c * c + (6.0 if kind == 1 else 0.0)
			var p := root + out_to * long * 0.5
			_put(out, p, out_to, Vector3(long, 2.7, wide), 0.0, 5, 0.1 if kind == 0 else a, 60.0, 0.0)
			if kind == 0 and a > 0.55:
				if c < 0.7: _put(out, p + out_to * long * 0.08, out_to, Vector3(long * 0.6, 7.0 + 3.0 * b, minf(wide * 0.6, 9.0)), 2.6, 4, c)
				continue
			if a < 0.66:      # a shed over most of it, its roof in one or two lengths
				var part := 0.55 + 0.38 * c
				var tall := 6.0 + 5.0 * b
				_put(out, p - out_to * long * (0.5 - part * 0.5 - 0.02), out_to, Vector3(long * part, tall, wide * 0.82), 2.6, 2, h(a, b), 60.0, 0.0)
				if c > 0.5: _put(out, p - out_to * long * 0.34, out_to, Vector3(long * 0.24, tall + 3.5, wide * 0.86), 2.6, 2, h(a, c), 60.0, 0.0)
			else:
				_put(out, p + out_to * long * 0.1, out_to, Vector3(long * 0.55, 3.9, minf(12.5, wide * 0.6)), 2.6, 7, 0.45 * c, 60.0, 0.0)
			if c > 0.35: _put(out, p + out_to * long * (0.3 * a - 0.1) + aside * (wide * 0.5 + 6.5) * signf(b - 0.5), out_to, Vector3(36.0 + 22.0 * c, 3.0, 10.4), -0.9, 8, b, 60.0, 0.0)
