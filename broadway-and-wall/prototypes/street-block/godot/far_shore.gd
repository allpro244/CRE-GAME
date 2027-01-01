# THE FAR SHORE: the low city across the water. New York stands between rivers a kilometre wide, and every photograph of it from
# the air goes on to the horizon in streets and low roofs; the town on its own in an open sea read as a model on a table.
# Across the town's river the far bank is near, at the harbor the land draws back and leaves the way to the sea open
# (the waters' own names, citygen's "water" labels, say which is where). Nobody can go or build there.
#
# One sheet of land, and one box for each row of houses, shed, apartment block and tower, in eight sectors so that what is
# behind the camera is not drawn. Out of the sun's shadow map: far_shore.gdshader works the shade of the streets out itself.
# Made once with the town, on a thread of its own, from the town's seed.
extends Node3D

const SPOKES := 256
const LAND := [0.0, 14.0, 90.0, 400.0, 1100.0, 2400.0, 4600.0, 8200.0]   # metres inland from the bank: the rings of the land's sheet
const BUILT := 5200.0          # metres inland that are built up with boxes; the sheet goes on alone
const GONE := 20000.0          # no land on this spoke
const BLOCK := Vector2(232.0, 84.0)      # a block of row houses with its streets: 70 by 215 m in Brooklyn and Queens

var centre := Vector2.ZERO     # of the town, metres east and north
var bank := PackedFloat32Array()      # where the far bank is on each spoke, metres from the centre
var mouth := 0.0               # which way the sea lies open, radians from north toward east,
var mouth_wide := 0.0          # and how wide, to each side
var _seed := 1
var _task := -1
var _made := []                # [the land's arrays, [the boxes of a sector]]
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
	land_mat.shader = preload("res://far_shore.gdshader")
	box_mat.shader = land_mat.shader
	land_mat.set_shader_parameter("land", 1.0)
	box_mat.set_shader_parameter("land", 0.0)
	_shape(ring, waters)
	_task = WorkerThreadPool.add_task(_build, false, "the far shore")


func _process(_d: float) -> void:
	if _task < 0 or not WorkerThreadPool.is_task_completed(_task): return
	_stand()


func _exit_tree() -> void:
	if _task >= 0: WorkerThreadPool.wait_for_task_completion(_task)
	_task = -1


# for a picture
func settle() -> void:
	if _task >= 0: _stand()


func _stand() -> void:
	WorkerThreadPool.wait_for_task_completion(_task)
	_task = -1
	set_process(false)
	var land := ArrayMesh.new()
	land.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, _made[0])
	var mi := MeshInstance3D.new()
	mi.name = "Land"
	mi.mesh = land
	mi.material_override = land_mat
	_plain(mi)
	add_child(mi)
	for k in _made[1].size():
		var rows: PackedFloat32Array = _made[1][k]
		if rows.is_empty(): continue
		var mm := MultiMesh.new()
		mm.transform_format = MultiMesh.TRANSFORM_3D
		mm.use_custom_data = true
		mm.mesh = _cube()
		mm.instance_count = rows.size() / 16
		mm.buffer = rows
		var b := MultiMeshInstance3D.new()
		b.name = "Houses%d" % k
		b.multimesh = mm
		b.material_override = box_mat
		_plain(b)
		b.add_to_group("far_houses")
		b.visible = _tier >= 1
		add_child(b)
	_made = []


func _plain(g: GeometryInstance3D) -> void:
	g.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	g.gi_mode = GeometryInstance3D.GI_MODE_DISABLED
	g.layers = preload("res://layers.gd").SMALL      # (left out of the city's reflection)


# the houses only where there is time for them (Low has the land alone)
var _tier := 2
func set_tier(t: int) -> void:
	_tier = t
	for c in get_children():
		if c.is_in_group("far_houses"): c.visible = t >= 1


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
	mouth_wide = 0.42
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
		if out < mouth_wide + 0.12: wide += GONE * (1.0 - smoothstep(mouth_wide, mouth_wide + 0.12, out))
		bank[k] = coast + wide


func bank_at(az: float) -> float:
	var x := fposmod(az, TAU) / TAU * SPOKES
	var k := int(x)
	return lerpf(bank[k % SPOKES], bank[(k + 1) % SPOKES], x - k)


# how the land lies: a bulkhead at the water, low ground behind it, hills of 20 to 60 m farther off
func height(p: Vector2, inland: float) -> float:
	var low := 2.4 + 5.0 * smoothstep(60.0, 900.0, inland) * _soft(p.x / 900.0 + 3.0, p.y / 900.0)
	return low + 62.0 * smoothstep(900.0, 5200.0, inland) * pow(_soft(p.x / 2600.0 + _seed * 0.11, p.y / 2600.0 + 7.0), 2.0)


func _build() -> void:
	var v := PackedVector3Array()
	var uv := PackedVector2Array()      # x metres inland
	var ix := PackedInt32Array()
	var rings := LAND.size() + 1
	for k in SPOKES:
		var d := _toward(TAU * k / SPOKES)
		for r in rings:
			var inland: float = -3.0 if r == 0 else LAND[r - 1]
			var p := centre + d * (bank[k] + inland)
			var z := -4.0 if r == 0 else height(p, inland)
			v.append(Vector3(p.x, z, -p.y))
			uv.append(Vector2(inland, 0.0))
	for k in SPOKES:
		var q := (k + 1) % SPOKES
		if minf(bank[k], bank[q]) > 9500.0: continue
		for r in rings - 1:
			var a := k * rings + r
			var b := q * rings + r
			ix.append_array([a, a + 1, b, b, a + 1, b + 1])
	var land := []
	land.resize(Mesh.ARRAY_MAX)
	land[Mesh.ARRAY_VERTEX] = v
	land[Mesh.ARRAY_TEX_UV] = uv
	land[Mesh.ARRAY_INDEX] = ix
	var sectors := []
	for i in 8: sectors.append(PackedFloat32Array())
	_houses(sectors)
	_made = [land, sectors]


# kinds of box (far_shore.gdshader): 0 row houses, 1 apartments and offices, 2 sheds, 3 the ground of a block, 4 trees, 5 piers
func _put(out: Array, p: Vector2, along: Vector2, size: Vector3, z: float, kind: int, tone: float, across := 20.0) -> void:
	var s := Vector3(along.x, 0.0, -along.y) * size.x           # along the block
	var t := Vector3(along.y, 0.0, along.x) * size.z            # across it
	var az := atan2(p.x - centre.x, p.y - centre.y)
	out[int(fposmod(az, TAU) / TAU * 8.0) % 8].append_array([s.x, 0.0, t.x, p.x, 0.0, size.y, 0.0, z, s.z, 0.0, t.z, -p.y, float(kind), tone, across, 0.0])


# The built-up land: quarters of a kilometre or so, each with its own turn of the street grid and its own kind of building.
func _houses(out: Array) -> void:
	var quarters := []
	var step := 1250.0
	var far := 0.0
	for b in bank: if b < 9000.0: far = maxf(far, b)
	far += BUILT
	var n := int(ceilf(far / step))
	var base := h(_seed, 4.0) * PI
	for i in range(-n, n + 1):
		for j in range(-n, n + 1):
			var p := centre + (Vector2(i, j) + Vector2(h(i, j, 1.0), h(i, j, 2.0)) * 0.7 - Vector2(0.35, 0.35)) * step
			var inland := _inland(p)
			if inland < -900.0 or inland > BUILT + 900.0: continue
			quarters.append([p, base + (h(i, j, 3.0) - 0.5) * 1.3, h(i, j, 5.0)])
	# the far side has a middle of its own, on the bank nearest the town
	var down := centre
	var most := INF
	for k in SPOKES:
		if bank[k] < most:
			most = bank[k]
			down = centre + _toward(TAU * k / SPOKES) * (bank[k] + 420.0)
	for q in quarters:
		var along := Vector2.from_angle(q[1])
		var aside := along.orthogonal()
		for i in range(-5, 6):
			for j in range(-13, 14):
				var p: Vector2 = q[0] + along * i * BLOCK.x + aside * j * BLOCK.y
				var inland := _inland(p)
				if inland < 75.0 or inland > BUILT: continue
				var mine := p.distance_squared_to(q[0])
				var other := false
				for o in quarters:
					if o[0] != q[0] and p.distance_squared_to(o[0]) < mine:
						other = true
						break
				if other: continue
				_block(out, p, along, aside, inland, q[2], p.distance_to(down))
	_piers(out)


func _inland(p: Vector2) -> float:
	return p.distance_to(centre) - bank_at(atan2(p.x - centre.x, p.y - centre.y))


func _block(out: Array, p: Vector2, along: Vector2, aside: Vector2, inland: float, quarter: float, off_middle: float) -> void:
	var a := h(p.x * 0.013, p.y * 0.017, _seed)
	var b := h(p.x * 0.019, p.y * 0.011, _seed + 3.0)
	var z := height(p, inland)
	var far := inland > 3200.0      # (from there on whole rows, no gardens' trees)
	var works := inland < 420.0 and quarter < 0.72
	var park := a < 0.045
	_put(out, p, along, Vector3(214.0, 0.5, 66.0), z, 3, 0.9 if park else 0.1 if works else 0.3 + 0.3 * b, 0.0)
	if park:
		for k in 9: _put(out, p + along * (h(k, a) - 0.5) * 190.0 + aside * (h(k, b, 2.0) - 0.5) * 52.0, along.rotated(k), Vector3(22.0 + 12.0 * h(k, a, 4.0), 10.0 + 4.0 * b, 16.0), z, 4, h(k, a, 7.0))
		return
	var middle := 1.0 - smoothstep(260.0, 900.0, off_middle)
	if middle > 0.0 and a < 0.35 + 0.6 * middle:
		for k in 3:
			var tall := 22.0 + 150.0 * middle * pow(h(p.x, k, a), 2.2) + 16.0 * h(k, b)
			_tower(out, p + along * (k - 1) * 68.0, along, Vector3(36.0 + 24.0 * h(k, a), tall, 30.0 + 24.0 * h(k, b, 3.0)), z, h(k, a, 9.0), h(k, p.y, 2.0))
		return
	if works:
		for k in 2:
			if h(k, a, 5.0) < 0.16: continue
			var deep := 34.0 + 26.0 * h(k, b, 1.0)
			_put(out, p + along * (k - 0.5) * 106.0, along, Vector3(64.0 + 36.0 * h(k, a, 2.0), 7.0 + 9.0 * h(k, b, 8.0), deep), z, 2, h(k, a, 3.0), 24.0)
		return
	if quarter > 0.86 and b > 0.45:      # slabs of flats among lawns
		for k in 3: _put(out, p + along * (k - 1) * 70.0, along.rotated(0.0 if k != 1 else PI * 0.5), Vector3(48.0, 19.0 + 36.0 * h(k, quarter), 14.0), z, 1, 0.08 + 0.1 * a, 60.0)
		for k in 5: _put(out, p + along * (k - 2) * 43.0 + aside * 24.0, along, Vector3(26.0, 11.0, 11.0), z, 4, h(k, a, 7.0))
		return
	for side in [-1.0, 1.0]:
		var s: float = h(a, side, b)
		var tall := 9.0 + 4.5 * h(quarter, side, a) + (6.0 if s > 0.86 else 0.0)
		if s < 0.5 or far:
			_put(out, p + aside * side * 24.0, along, Vector3(206.0, tall, 13.5), z, 0, s * 2.0 if s < 0.5 else s, 30.0 if side > 0.0 else 18.0)
		else:      # two rows and the lane, the yard or the bigger house between
			var cut := (h(a, side, 5.0) - 0.5) * 90.0
			var l := 99.0 + cut
			_put(out, p + aside * side * 24.0 - along * (103.0 - l * 0.5), along, Vector3(l - 5.0, tall, 13.5), z, 0, s, 30.0)
			_put(out, p + aside * side * 24.0 + along * (103.0 - (206.0 - l) * 0.5), along, Vector3(201.0 - l, tall + 2.5 * (h(b, side, 2.0) - 0.4), 14.5), z, 0, h(s, a), 30.0)
			if s > 0.78: _put(out, p + aside * side * 21.0 + along * (cut - 4.0), along, Vector3(24.0, 17.0 + 12.0 * b, 19.0), z, 1, h(s, b), 30.0)
	if not far:
		_put(out, p, along, Vector3(188.0, 7.0 + 3.5 * b, 9.0), z, 4, h(a, b, 7.0))                       # the gardens' trees
		_put(out, p + aside * (BLOCK.y * 0.5 - 4.5), along, Vector3(200.0, 8.0 + 3.0 * a, 6.5), z, 4, h(b, a, 7.0))      # and the street's


# One of the far side's own tall buildings, as New York builds them: the older ones step back above the street's height and again
# near the top, the younger stand straight on a low base, and each carries the house of its lifts and tanks.
func _tower(out: Array, p: Vector2, along: Vector2, size: Vector3, z: float, tone: float, shape: float) -> void:
	var off := Vector2(along.x, along.y) * (shape - 0.5) * 9.0
	if size.y < 42.0:
		_put(out, p, along, size, z, 1, tone, 30.0)
		_put(out, p + off, along, Vector3(size.x * 0.34, 5.0, size.z * 0.36), z + size.y, 1, tone, 90.0)
		return
	var foot := 20.0 + 14.0 * shape
	_put(out, p, along, Vector3(size.x * 1.12, foot, size.z * 1.12), z, 1, tone, 30.0)
	var shaft := Vector3(size.x * (0.60 + 0.22 * tone), size.y - foot, size.z * (0.66 + 0.2 * shape))
	if shape < 0.55:
		_put(out, p + off, along, Vector3(shaft.x, shaft.y * 0.74, shaft.z), z + foot, 1, tone, 70.0)
		_put(out, p + off, along, Vector3(shaft.x * 0.70, shaft.y * 0.2, shaft.z * 0.74), z + foot + shaft.y * 0.74, 1, tone, 90.0)
		_put(out, p + off, along, Vector3(shaft.x * 0.34, shaft.y * 0.06 + 4.0, shaft.z * 0.4), z + foot + shaft.y * 0.94, 1, tone, 90.0)
	else:
		_put(out, p + off, along, shaft, z + foot, 1, tone, 70.0)
		_put(out, p + off, along, Vector3(shaft.x * 0.6, 7.0, shaft.z * 0.55), z + size.y, 1, tone, 90.0)


func _piers(out: Array) -> void:
	for k in range(0, SPOKES, 1):
		var b := bank[k]
		if b > 8500.0 or h(k, _seed, 6.0) > 0.42: continue
		var az := TAU * k / SPOKES
		var d := _toward(az)
		var long := 90.0 + 120.0 * h(k, _seed, 7.0)
		var p := centre + d * (b - long * 0.5 + 12.0)
		var wide := 16.0 + 14.0 * h(k, _seed, 8.0)
		_put(out, p, d, Vector3(long, 2.6, wide), 0.0, 5, h(k, _seed, 9.0), 0.0)
		if h(k, _seed, 10.0) < 0.55: _put(out, p + d * 6.0, d, Vector3(long * 0.72, 7.5, wide * 0.78), 2.4, 2, h(k, _seed, 11.0), 60.0)
