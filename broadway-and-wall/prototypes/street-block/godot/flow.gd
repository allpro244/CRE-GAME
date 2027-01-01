# Flow: the town's cars, all of them, at every height of the camera: one set, so a car on the
# screen stays that car.
#
# loops.gd lays out where each drives (closed loops of lanes, laps timed to the lamps) and
# life_flow.gdshader puts it there: where a car is depends on the clock alone, so nothing has
# to be dealt out, moved or taken away as the camera moves, and the CPU has next to nothing to do.
#
# What is drawn how: past LIGHT_M from the camera every car is an instance of a chunk's MultiMesh in a
# simplified model (far_mesh), coarser again past FLOW_MID. Nearer, the same car is drawn from a small
# pool in its light model (blender/car_body.py *_lo), and within DETAIL_M in the full one. The shader
# decides by the car's distance, the same sum on both sides, so a car always is in exactly
# one of them; the pools here only have to hold every car that might be (_pool).
#
# How many are out: the market (life.set_market: share of the labour force at work), each car at its
# own share of it. A car goes out or comes home only while the camera cannot see it (_settle).
# Concrete mixers: as many trucks as the job sites need are mixers (set_sites).
#
# Frame: payload metres (x east, y north); Godot (x, up, -y).
extends Node3D
const LM := preload("res://life_meshes.gd")   # cars.bin (a const, not a class_name)
const World = preload("res://world.gd")
const LOOPS := preload("res://loops.gd")
const CLOCK := preload("res://city_clock.gd")
const Live := preload("res://flow_live.gd")

const TEX_W := 4096
const FADE := 1900.0               # metres: past here a car shrinks away, to nothing at FAR (2 to 3 pixels long: life_flow.gdshader)
const FAR := 2600.0
const COARSE_CELL := 0.7            # metres: the corners merged for chunks past FLOW_MID
const FLOW_MID := 700.0             # metres to a 300 m chunk's centre: its cars drawn coarse beyond (so whole to >= 490 m)
const FAR_CELL := 0.22              # metres: far cars' corners merged on this grid (far_mesh)
const FLOOR := 0x00010100           # the color of the dark floor under a car (blender/car_body.py C_GROUND), as a mesh keeps it
const DETAIL_M := 45.0              # metres from the camera: nearer cars wear the full model and cast shadows
const LIGHT_M := 180.0              # and nearer than this the light one
const MARGIN := 24.0                # the pools hold the cars this much further out than they draw
const OUT := 2.2                    # cars laid out for each one life.CARS asks for: it set the share of two systems that drove some streets twice over; this keeps as many in view as they had
const SHADOW_M := 650.0             # metres to a chunk's centre: its cars cast the sun's shadow this far
const SHADE_TRIS := 700             # triangles of the car that throws a car's shadow nearer than that, the nearest one's too (shade_mesh)
const SHADE_MID := 380.0            # and past this one (no car nearer than 170 m) from the coarse mesh: a sixth of the triangles, drawn again in each shadow layer
const UNDER_M := 1300.0             # and are dark underneath this far
const CHUNK := 300.0                # cars are drawn in chunks of the town this size: the engine culls the chunks out of view
const NEAR_CELL := 100.0
const CYCLE := 60
const MODELS := ["car_sedan", "car_suv", "car_taxi", "car_van", "car_truck", "car_bus", "car_mixer", "car_bike", "car_hatch"]
const AXLE := [1.4, 1.4, 1.45, 1.6, 2.2, 3.2, 2.2, 0.5, 1.25]    # half a wheelbase
const LEFT := [0.0, 0.0, 0.0, 0.05, 0.25, 0.1, 0.25, -0.6, 0.0]   # metres: the wide ones keep this much towards the middle of the road, a cyclist towards the kerb
const HALF := [2.42, 2.3, 2.5, 2.7, 3.7, 6.0, 3.7, 0.9, 2.05]    # half their lengths and widths, metres
const WIDE := [0.93, 0.93, 0.93, 1.0, 1.2, 1.25, 1.2, 0.3, 0.93]
const TRUCK_PAINTS := [Color(0.92, 0.92, 0.9), Color(0.75, 0.1, 0.08), Color(0.1, 0.25, 0.55), Color(0.12, 0.42, 0.2), Color(0.9, 0.55, 0.1)]

var traffic: Node3D
var density := 1.0
var full := 0.3                      # the density of an ordinary market (life.CARS): every car laid out is out
var sites := 0
var eye := Vector3.ZERO
var total := 0                       # cars laid out; those out just now: count_out()
var spent_us := 0                    # this frame's work, for life's LIFE_PROF

var _plan: RefCounted                # while the threads work it out
var _task := -1
var _group := -1
var _settled := false
var _dem := PackedFloat32Array()
var _seed := 1

var route := PackedFloat32Array()    # as in the shader's textures
var drive := PackedFloat32Array()
var slots: Array = []
var limit := PackedFloat32Array()    # what a car off the clock goes by (loops.gd)
var lamps := {}
var live := Live.new()               # the cars that react to the player, off the clock
var car_slot := PackedInt32Array()   # per car: its slot, its place in the slot
var car_i := PackedInt32Array()
var car_rank := PackedFloat32Array() # out while this is under the density
var car_kind := [PackedInt32Array(), PackedInt32Array()]   # its two models
var car_row := [PackedInt32Array(), PackedInt32Array()]    # its own row in inst_tex as either
var car_state := PackedInt32Array()  # 0 not out, 1 or 2: out, as that model
var car_paint: Array = []
var trucks := PackedInt32Array()
var _todo := PackedInt32Array()      # cars whose state is not what it should be
var _car_img: Image
var _car_tex: ImageTexture
var near_rows := {}                  # NEAR_CELL cell -> [slot, minute, slot, minute...] that pass through it
var meshes: Array = []               # a model: [full, light, far, coarse]
var _square: PlaneMesh
var mats: Array = []                 # a material a model, then the same again for the dark under it
var _ranges := {}                    # "model|from|to" -> its material for cars that far from the camera
var _tex := {}                       # the shaders' textures (_lay_out)
var pool: Array = []                 # per model its full and its light one: {mi: MultiMeshInstance3D or null, cars: who is in it, most}
var in_pool := {}                    # car -> metres from the camera, when last looked at
var _repaint := false                # a car has changed its model: every row is written again


func build(P: Dictionary, tr: Node3D, cars: float) -> void:
	traffic = tr
	full = cars
	# while the city is paused too: the lamps and the cars run on the shaders' clock, which does not stop
	process_mode = Node.PROCESS_MODE_ALWAYS
	_seed = int(P["source"].get("seed", 1)) + 31
	_demand(P)
	for m in MODELS.size():
		var full := _load_mesh("res://life/%s.glb" % MODELS[m])
		var light := _load_mesh("res://life/%s_lo.glb" % MODELS[m])
		if light == null:
			light = full
		meshes.append([full, light, far_mesh(light, FAR_CELL, true) if light else null, far_mesh(light, COARSE_CELL, true) if light else null, shade_mesh(light, SHADE_TRIS) if light else null])
		var mat := ShaderMaterial.new()
		mat.shader = load("res://life_flow.gdshader")
		mat.set_shader_parameter("axle", AXLE[m])
		mat.set_shader_parameter("left", LEFT[m])
		mats.append(mat)
	for m in MODELS.size():
		var mat := ShaderMaterial.new()
		mat.shader = load("res://life_under.gdshader")
		mat.set_shader_parameter("axle", AXLE[m])
		mat.set_shader_parameter("left", LEFT[m])
		if meshes[m][0] != null:
			var b: AABB = meshes[m][0].get_aabb()
			mat.set_shader_parameter("under_m", Vector2(minf(b.size.x, 2.5) - 0.15, b.size.z))
		mats.append(mat)
	_square = PlaneMesh.new()
	_square.size = Vector2.ONE
	_plan = LOOPS.new()
	_plan.share = OUT * cars
	_plan.body = _bodies()
	var town = traffic.get_parent().get_parent() if traffic.get_parent() else null
	var st = town.streets if town != null and "streets" in town else null
	var stops: bool = traffic.bus_places_soon(st)
	_task = WorkerThreadPool.add_task(_lay_loops.bind(st if stops else null), true, "the cars' loops")


# on a worker thread
func _lay_loops(st) -> void:
	if st != null: traffic.bus_places(st)
	_plan.plan(traffic, _dem, _seed)


static func _bodies() -> Dictionary:
	var out := {}
	for m in MODELS.size():
		out[MODELS[m]] = [HALF[m], WIDE[m], AXLE[m], LEFT[m]]
	return out


# the game's own demand score, from the lots round each street's middle
func _demand(P: Dictionary) -> void:
	var dem := {}
	for p in P["parcels"]:
		var r: Array = p["ring"]
		if r.is_empty():
			continue
		var key := Vector2i(floori(float(r[0][0]) / 50.0), floori(float(r[0][1]) / 50.0))
		var d: Array = dem.get(key, [0.0, 0])
		d[0] += float(p.get("demand", 50)) / 100.0; d[1] += 1
		dem[key] = d
	for e in traffic.e_a.size():
		var mid: Vector2 = (traffic.node_pos[traffic.e_a[e]] + traffic.node_pos[traffic.e_b[e]]) * 0.5
		var dk := Vector2i(floori(mid.x / 50.0), floori(mid.y / 50.0))
		var dv := 0.0; var dn := 0
		for dx in [-1, 0, 1]:
			for dy in [-1, 0, 1]:
				var d = dem.get(dk + Vector2i(dx, dy))
				if d != null:
					dv += d[0]; dn += d[1]
		_dem.append(dv / dn if dn > 0 else 0.4)


# the threads' work, step by step (wait: now, for tools and pictures)
func _work(wait := false) -> void:
	if _task >= 0:
		if not wait and not WorkerThreadPool.is_task_completed(_task):
			return
		WorkerThreadPool.wait_for_task_completion(_task)
		_task = -1
		if not _settled and not _plan.loops.is_empty():
			# one thread: a line of GDScript run for the first time by two threads at once can fail in one of them (a loop
			# of cars then went missing, about one start in twenty)
			_group = WorkerThreadPool.add_group_task(_plan.drive_loop, _plan.loops.size(), 1, true, "the cars' laps")
	if _group >= 0:
		if not wait and not WorkerThreadPool.is_group_task_completed(_group):
			return
		WorkerThreadPool.wait_for_group_task_completion(_group)
		_group = -1
		# (then all of them together: does any body touch another?)
		_task = WorkerThreadPool.add_task(_plan.settle, true, "the cars' distances")
		_settled = true
		_work(wait)
		return
	if _plan != null:
		var t0 := Time.get_ticks_msec()
		_plan.gather()
		_lay_out()
		_put_stops(_plan.waits)
		print("FLOW %d cars on %d loops, %.0f of %.0f km of lanes; laid out in %d ms %s" % [total, _plan.stats.get("loops", 0), _plan.stats.get("used_km", 0.0), _plan.stats.get("lane_km", 0.0), Time.get_ticks_msec() - t0, _plan.stats])
		_plan = null


# a shelter or a pole wherever a bus waits, and people to wait there
func _put_stops(stops: Array) -> void:
	var life := get_parent()
	var w = life.get_parent() if life else null
	if w == null or not "streets" in w or w.streets == null or not w.streets.has_method("put_stops"):
		return
	var items := stops.map(func(s): return [s[1], s[2], s[3]])
	w.streets.put_stops(items)
	if life.get("people") != null:
		life.people.add_stops(items)


func _exit_tree() -> void:
	if _task >= 0:
		WorkerThreadPool.wait_for_task_completion(_task)
		_task = -1
	if _group >= 0:
		WorkerThreadPool.wait_for_group_task_completion(_group)
		_group = -1


static func _texture(a: PackedFloat32Array, per: int) -> ImageTexture:
	var rows := int(ceil(float(a.size()) / per / TEX_W))
	a.resize(TEX_W * maxi(1, rows) * per)
	return ImageTexture.create_from_image(Image.create_from_data(TEX_W, maxi(1, rows), false, Image.FORMAT_RGF if per == 2 else Image.FORMAT_RGBAF, a.to_byte_array()))


func _lay_out() -> void:
	route = _plan.route
	drive = _plan.drive
	slots = _plan.slots
	limit = _plan.limit
	lamps = _plan.lamps
	var rng := RandomNumberGenerator.new()
	rng.seed = _seed
	# the cars: each its paint and its share of the market
	for si in slots.size():
		var s: Dictionary = slots[si]
		s["car"] = car_slot.size()
		var ka := MODELS.find(s["a"]); var kb := MODELS.find(s["b"])
		for i in s["n"]:
			var c := car_slot.size()
			car_slot.append(si)
			car_i.append(i)
			car_rank.append(s["rank"] + rng.randf() / s["of"])
			car_kind[0].append(ka); car_kind[1].append(kb)
			if MODELS[ka] == "car_truck":
				trucks.append(c)
			var pick := 1 if ka == kb or MODELS[kb] == "car_mixer" or rng.randf() < 0.5 else 2
			car_state.append(pick)           # (which it is; who is out is settled below)
			car_paint.append(_paint(rng, MODELS[ka if pick == 1 else kb]))
	total = car_slot.size()
	# who is out from the start, before anyone looks
	for c in total:
		if not _wants(c) or live.taken.has(c):
			car_state[c] = -car_state[c]
	# the rows: a minute of each lap, by the chunk it passes through and the model
	var per := {}                        # Vector3i(chunk x, y, model) -> [rows]
	var box := {}
	for si in slots.size():
		var s: Dictionary = slots[si]
		var kinds := [MODELS.find(s["a"])]
		if s["b"] != s["a"]:
			kinds.append(MODELS.find(s["b"]))
		for w in s["n"]:
			var b := AABB()
			var s0 := drive[(s["drive"] + w * CYCLE) * 2]
			var s1 := drive[(s["drive"] + (w + 1) * CYCLE) * 2]
			var nq := int((s1 - s0) / 25.0) + 2
			var cellset := {}
			for q in nq + 1:
				var p := _path(s, lerpf(s0, s1, float(q) / nq))
				var g := Vector3(p.x, 0.0, -p.y)
				b = AABB(g, Vector3.ZERO) if q == 0 else b.expand(g)
				cellset[Vector2i(floori(p.x / NEAR_CELL), floori(p.y / NEAR_CELL))] = true
			for c in cellset:
				if not near_rows.has(c):
					near_rows[c] = PackedInt32Array()
				near_rows[c].append(si); near_rows[c].append(w)
			var mid := b.get_center()
			for v in kinds.size():
				var key := Vector3i(floori(mid.x / CHUNK), floori(mid.z / CHUNK), kinds[v])
				if not per.has(key):
					per[key] = []
					box[key] = b
				per[key].append([si, w, v])
				box[key] = (box[key] as AABB).merge(b)
	var inst := PackedFloat32Array()
	for key in per:
		var base := inst.size() / 8
		for r in per[key]:
			_row(inst, r[0], r[1], r[2])
		_chunk(key.z, base, per[key].size(), box[key])
	# and one row for each car as either model, for the pools
	for v in 2:
		for c in total:
			car_row[v].append(inst.size() / 8)
			_row(inst, car_slot[c], -1 - car_i[c], v)
	var cars := PackedFloat32Array()
	for c in total:
		var col: Color = car_paint[c]
		cars.append_array([col.r, col.g, col.b, maxi(0, car_state[c])])
	cars.resize(TEX_W * (total / TEX_W + 1) * 4)
	_car_img = Image.create_from_data(TEX_W, total / TEX_W + 1, false, Image.FORMAT_RGBAF, cars.to_byte_array())
	_car_tex = ImageTexture.create_from_image(_car_img)
	_tex = {"route_tex": _texture(route.duplicate(), 2), "drive_tex": _texture(drive.duplicate(), 2), "inst_tex": _texture(inst, 4), "car_tex": _car_tex}
	live.begin(self)
	for m in mats:
		for k in _tex:
			m.set_shader_parameter(k, _tex[k])
	_pools()
	live.lists()


func _row(inst: PackedFloat32Array, si: int, w: int, v: int) -> void:
	var s: Dictionary = slots[si]
	inst.append_array([float(s["drive"]), float(s["route"]), s["len"], float(s["n"]), float(s["car"]), float(w), s["t0"], float(v)])


# the material of model m for its cars from_m to to_m metres from the camera
func _mat(m: int, from_m: float, to_m: float) -> ShaderMaterial:
	var key := "%d|%f|%f" % [m, from_m, to_m]
	if not _ranges.has(key):
		var mat: ShaderMaterial = mats[m].duplicate()
		mat.set_shader_parameter("from_m", from_m)
		mat.set_shader_parameter("to_m", to_m)
		for k in _tex:
			mat.set_shader_parameter(k, _tex[k])
		_ranges[key] = mat
		mats.append(mat)
	return _ranges[key]


func _instance(mm: MultiMesh, m: int, bounds: AABB, from_m: float, to_m: float) -> MultiMeshInstance3D:
	var mi := MultiMeshInstance3D.new()
	mi.multimesh = mm
	mi.layers = Layers.SMALL
	mi.material_override = _mat(m, from_m, to_m)
	var c := bounds.get_center()
	mi.position = c
	mi.custom_aabb = AABB(bounds.position - c - Vector3(9, 2, 9), bounds.size + Vector3(18, 8, 18))
	mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	# moving: never part of the global illumination's static scene (SDFGI, max quality and up, re-scans static
	# geometry round the camera as it moves; 14,304 shader-driven cars cost ~27 ms a frame at ultra on the PC
	# benchmark, 2026-12-17). They are still lit by it.
	mi.gi_mode = GeometryInstance3D.GI_MODE_DISABLED
	add_child(mi)
	return mi


# a chunk's cars of one model, placed by the shader from rows base..base+n
func _chunk(m: int, base: int, n: int, bounds: AABB) -> void:
	if meshes[m][2] == null:
		return
	for far in 2:
		var mm := MultiMesh.new()
		mm.transform_format = MultiMesh.TRANSFORM_3D
		mm.use_colors = true             # (white: see _pools)
		mm.use_custom_data = true
		World._lean(mm, n)
		mm.mesh = meshes[m][2 + far]
		# every instance sits at the origin; the shader places it by its row
		var buf := PackedFloat32Array()
		buf.resize(n * 20)
		for i in n:
			var o := i * 20
			buf[o] = 1.0; buf[o + 5] = 1.0; buf[o + 10] = 1.0
			buf[o + 12] = 1.0; buf[o + 13] = 1.0; buf[o + 14] = 1.0; buf[o + 15] = 1.0
			buf[o + 16] = (base + i) / 1024; buf[o + 17] = (base + i) % 1024; buf[o + 18] = 1.0
		mm.buffer = buf
		var mi := _instance(mm, m, bounds, LIGHT_M, 1.0e9)
		# past FLOW_MID the chunk's cars are the coarse mesh (the same instances, shader and data)
		if far == 0:
			mi.visibility_range_end = FLOW_MID
		else:
			mi.visibility_range_begin = FLOW_MID
			mi.visibility_range_end = FAR + bounds.size.length() * 0.5
			var far_sh := _instance(mm, m, bounds, DETAIL_M, 1.0e9)
			far_sh.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_SHADOWS_ONLY
			far_sh.visibility_range_begin = SHADE_MID
			far_sh.visibility_range_end = SHADOW_M
			_far_shades.append(far_sh)
			continue
		# the sun's shadow of every car, the nearest too, from a copy made for it
		var sm: MultiMesh = World._twin(mm, meshes[m][4] if meshes[m][4] != null else meshes[m][2], buf)
		_shade_mms.append([sm, meshes[m][4], meshes[m][2]])
		var sh := _instance(sm, m, bounds, 0.0, 1.0e9)
		sh.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_SHADOWS_ONLY
		sh.visibility_range_end = SHADE_MID
		_shades.append(sh)
		# and the dark under them
		var um := World._twin(mm, _square, buf)
		var ui := _instance(um, m + MODELS.size(), bounds, 0.0, 1.0e9)
		ui.visibility_range_end = UNDER_M


# The benchmark's switch: false casts every car's shadow from the far mesh (the nearest's too, which threw their own before).
var _shades := []
var _far_shades := []
var _shade_mms := []                 # [the instances that cast near by, the mesh made for it, the far mesh]
var shade_cut := true
func set_shade_cut(on: bool) -> void:
	shade_cut = on
	for n in _shades: n.visibility_range_end = SHADE_MID if on else SHADOW_M
	for n in _far_shades: n.visible = on
	for s in _shade_mms: s[0].mesh = s[1] if on and s[1] != null else s[2]


func _paint(rng: RandomNumberGenerator, model: String) -> Color:
	match model:
		"car_taxi": return Color(0.95, 0.72, 0.06)
		"car_bus": return Color(0.1, 0.3, 0.62) if rng.randf() < 0.6 else Color(0.85, 0.85, 0.82)
		"car_truck": return TRUCK_PAINTS[rng.randi() % TRUCK_PAINTS.size()]
		"car_mixer": return Color(0.95, 0.55, 0.08) if rng.randf() < 0.5 else Color(0.85, 0.85, 0.82)
	return traffic.fleet_paint(rng)


# ------------------------------------------------------------------ where a car is (as the shader has it)
func _path(s: Dictionary, at: float) -> Vector2:
	var f := fposmod(at, s["len"]) * 0.5
	var i := int(f)
	var b: int = (s["route"] + i) * 2
	return Vector2(route[b], route[b + 1]).lerp(Vector2(route[b + 2], route[b + 3]), f - i)


# [place (payload), the way it faces, m/s]
func place(c: int) -> Array:
	return place_at(c, CLOCK.now())


func place_at(c: int, when: float) -> Array:
	if not live.on.is_empty() and live.on.has(c): return live.place_at(c, when)
	var s: Dictionary = slots[car_slot[c]]
	var t: float = when - s["t0"]
	var cyc := floori(t / CYCLE)
	var ph := t - cyc * CYCLE
	var k: int = (s["drive"] + posmod(car_i[c] + cyc, s["n"]) * CYCLE + int(ph)) * 2
	var at := cubic_interpolate_hermite(drive[k], drive[k + 1], drive[k + 2], drive[k + 3], ph - int(ph))
	var q := place_on(s, _kind(c), at)
	return [q[0], q[1], lerpf(drive[k + 1], drive[k + 3], ph - int(ph))]


# [place, the way it faces] of a car of model m, `at` metres along lap s
func place_on(s: Dictionary, m: int, at: float) -> Array:
	var x: float = AXLE[m]
	var q1 := _path(s, at + x); var q0 := _path(s, at - x)
	var d := (q1 - q0).normalized()
	return [(q0 + q1) * 0.5 - Vector2(d.y, -d.x) * LEFT[m], d]


static func cubic_interpolate_hermite(x0: float, v0: float, x1: float, v1: float, u: float) -> float:
	var u2 := u * u; var u3 := u2 * u
	return x0 * (2.0 * u3 - 3.0 * u2 + 1.0) + v0 * (u3 - 2.0 * u2 + u) + x1 * (3.0 * u2 - 2.0 * u3) + v1 * (u3 - u2)


func _kind(c: int) -> int:
	return car_kind[absi(car_state[c]) - 1][c]


# may someone on foot set off now from a to b (payload) at v m/s, and be met by no car on the way?
func clear_to_cross(a: Vector2, b: Vector2, v: float) -> bool:
	# (every lap that passes within 45 m, whichever cells of the town that takes in)
	var rows := PackedInt32Array()
	var mid := (a + b) * 0.5
	var c0 := Vector2i(((mid - Vector2(45, 45)) / NEAR_CELL).floor())
	var c1 := Vector2i(((mid + Vector2(45, 45)) / NEAR_CELL).floor())
	for x in range(c0.x, c1.x + 1):
		for y in range(c0.y, c1.y + 1):
			rows.append_array(near_rows.get(Vector2i(x, y), PackedInt32Array()))
	var long := a.distance_to(b)
	var t0 := CLOCK.now()
	for k in rows.size() / 2:
		var s: Dictionary = slots[rows[k * 2]]
		for h in int(long / v / 0.5) + 2:
			var t := t0 + h * 0.5
			var c: int = s["car"] + posmod(rows[k * 2 + 1] - floori((t - s["t0"]) / CYCLE), s["n"])
			if car_state[c] <= 0:
				continue
			var q := place_at(c, t)
			var d: Vector2 = a.lerp(b, minf(1.0, h * 0.5 * v / long)) - q[0]
			var far := d.length()
			if far > 14.0 * (long / v - h * 0.5) + 12.0:
				break                    # (too far off to get here before he is over)
			var m := _kind(c)
			if absf(d.dot(q[1])) < HALF[m] + 0.9 and absf(d.cross(q[1])) < WIDE[m] + 0.6:
				return false
	for c in live.on:                        # (off its lap's place, so maybe in none of those rows)
		for h in int(long / v / 0.5) + 2:
			var q := place_at(c, t0 + h * 0.5)
			var d: Vector2 = a.lerp(b, minf(1.0, h * 0.5 * v / long)) - q[0]
			if absf(d.dot(q[1])) < HALF[_kind(c)] + 0.9 and absf(d.cross(q[1])) < WIDE[_kind(c)] + 0.6: return false
	return true


# the near cars: is one within r metres of p (Godot frame)? (hero.gd)
func car_near(p: Vector3, r: float) -> bool:
	# (how far each was from the camera is at most some twenty frames old: those well past p need not be placed)
	var far := p.distance_to(eye) + 45.0
	for c in in_pool:
		if in_pool[c] < far and car_state[c] > 0:
			var q := place(c)
			var d := Vector2(p.x, -p.z) - (q[0] as Vector2)
			if d.length_squared() > 64.0: continue
			var k := _kind(c)
			if absf(d.dot(q[1])) < HALF[k] + r and absf(d.cross(q[1])) < WIDE[k] + absf(LEFT[k]) + r: return true
	return false


# Places on the lanes within r of p (payload), the nearest first: [the place, the way its cars go]. drive.gd sets a
# car down on one.
func lanes_near(p: Vector2, r: float) -> Array:
	var out := []
	var seen := {}
	for x in range(floori((p.x - r) / NEAR_CELL), floori((p.x + r) / NEAR_CELL) + 1):
		for y in range(floori((p.y - r) / NEAR_CELL), floori((p.y + r) / NEAR_CELL) + 1):
			var rows: PackedInt32Array = near_rows.get(Vector2i(x, y), PackedInt32Array())
			for k in rows.size() / 2:
				var key := Vector2i(rows[k * 2], rows[k * 2 + 1])
				if seen.has(key): continue
				seen[key] = true
				var s: Dictionary = slots[key.x]
				var a: float = drive[(s["drive"] + key.y * CYCLE) * 2]
				var b: float = drive[(s["drive"] + (key.y + 1) * CYCLE) * 2]
				for i in int((b - a) / 5.0) + 1:
					var q := _path(s, a + i * 5.0)
					if q.distance_squared_to(p) > r * r: continue
					var spot := Vector2i((q / 2.5).round())
					if seen.has(spot): continue
					seen[spot] = true
					out.append([q, (_path(s, a + i * 5.0 + 2.0) - _path(s, a + i * 5.0 - 2.0)).normalized()])
	out.sort_custom(func(a, b): return a[0].distance_squared_to(p) < b[0].distance_squared_to(p))
	return out


# every car drawn now, for tools/check-cars.gd, by the same rules as the shader:
# [id, place (payload), how much of it shows 0-1, model]
func cars_drawn(cam: Camera3D, _t: float) -> Array:
	_work(true)
	var out := []
	if not is_visible_in_tree():
		return out
	for c in total:
		if car_state[c] <= 0:
			continue
		var p: Vector2 = place(c)[0]
		var away := Vector3(p.x, 0.0, -p.y).distance_to(eye)
		if away >= FAR or (away < LIGHT_M and not in_pool.has(c)):
			continue
		out.append(["car%d" % c, p, 1.0 - smoothstep(FADE, FAR, away), MODELS[_kind(c)]])
	return out


# ------------------------------------------------------------------ the pools of near cars
# One pool a model for the full mesh (0) and one for the light (1): MultiMeshes that hold just the cars
# that may be that near, packed at the front, so nothing is worked out for a car that is not there.
func _pools() -> void:
	for m in MODELS.size():
		var most := 0
		for c in total:
			if car_kind[0][c] == m or car_kind[1][c] == m:
				most += 1
		for k in 2:
			var pl := {"cars": PackedInt32Array(), "mi": null, "most": mini(most, 64 if k == 0 else 200)}
			pool.append(pl)
			if most == 0 or meshes[m][k] == null:
				continue
			var mm := MultiMesh.new()
			mm.transform_format = MultiMesh.TRANSFORM_3D
			mm.use_custom_data = true
			# an instance colour too (white): without one the GL compatibility renderer feeds the
			# custom data in as COLOR and the vertex colours' part codes are lost
			mm.use_colors = true
			mm.mesh = meshes[m][k]
			mm.instance_count = pl["most"]
			mm.visible_instance_count = 0
			var mi := _instance(mm, m, AABB(Vector3(-1e4, -5, -1e4), Vector3(2e4, 30, 2e4)), 0.0 if k == 0 else DETAIL_M, DETAIL_M if k == 0 else LIGHT_M)
			mi.position = Vector3.ZERO
			mi.visible = false
			pl["mi"] = mi


var _look := PackedInt32Array()      # the rows still to be looked at in this round, as [slot, minute]
var _look_at := 0
var _found := {}                     # car -> metres from the camera
var _round_eye := Vector3.INF

# Which cars are near enough for the pools: every row that passes near the camera is asked where its car
# is, a few a frame (a round takes about six), and all at once if the camera has moved far.
func _pool() -> void:
	if eye.y > LIGHT_M + MARGIN:
		live.rest()
		if not in_pool.is_empty():
			_found = {}
			_swap()
		_round_eye = Vector3.INF
		return
	var jump := _round_eye.distance_to(eye) > MARGIN * 0.5
	if jump or _look_at >= _look.size():
		_look = PackedInt32Array()
		_look_at = 0
		_found = {}
		_round_eye = eye
		var r := LIGHT_M + MARGIN
		for x in range(floori((eye.x - r) / NEAR_CELL), floori((eye.x + r) / NEAR_CELL) + 1):
			for y in range(floori((-eye.z - r) / NEAR_CELL), floori((-eye.z + r) / NEAR_CELL) + 1):
				var l = near_rows.get(Vector2i(x, y))
				if l != null:
					_look.append_array(l)
	var stop := _look.size() if jump else mini(_look.size(), _look_at + maxi(80, _look.size() / 6))
	var t := CLOCK.now()
	while _look_at < stop:
		var s: Dictionary = slots[_look[_look_at]]
		var c: int = s["car"] + posmod(_look[_look_at + 1] - floori((t - s["t0"]) / CYCLE), s["n"])
		_look_at += 2
		if _found.has(c) or car_state[c] <= 0:
			continue
		var p: Vector2 = place(c)[0]
		var away := Vector3(p.x, 0.0, -p.y).distance_to(eye)
		if away < LIGHT_M + MARGIN:
			_found[c] = away
	if _look_at >= _look.size():
		for c in live.on:
			var away := Vector3(live.on[c].thing.p.x, 0.0, -live.on[c].thing.p.y).distance_to(eye)
			if away < LIGHT_M + MARGIN: _found[c] = away
		_swap()


# the pools hold just the cars in _found, each in the full one, the light one, or near the change-over both
func _swap() -> void:
	var want := []
	for i in pool.size():
		want.append(PackedInt32Array())
	in_pool = {}
	for c in _found:
		var m := _kind(c)
		if _found[c] < DETAIL_M + MARGIN:
			want[m * 2].append(c)
		if _found[c] > DETAIL_M - MARGIN:
			want[m * 2 + 1].append(c)
		in_pool[c] = _found[c]
	for i in pool.size():
		var pl: Dictionary = pool[i]
		if pl["mi"] == null:
			continue
		var w: PackedInt32Array = want[i]
		w.sort()
		if w.size() > pl["most"]:
			w.resize(pl["most"])
		if w == pl["cars"] and not _repaint:
			continue
		var mm: MultiMesh = pl["mi"].multimesh
		for k in w.size():
			if k >= pl["cars"].size() or pl["cars"][k] != w[k] or _repaint:
				var row: int = car_row[car_state[w[k]] - 1][w[k]]
				# (the place and the white too, each time: what is written while a MultiMesh shows none of its instances
				# never reaches the graphics card, and cars of a model that was not near at the start stayed invisible)
				mm.set_instance_transform(k, Transform3D())
				mm.set_instance_color(k, Color.WHITE)
				mm.set_instance_custom_data(k, Color(row / 1024, row % 1024, 1.0, 0.0))
		mm.visible_instance_count = w.size()
		pl["mi"].visible = not w.is_empty()
		pl["cars"] = w
	_repaint = false


# ------------------------------------------------------------------ who is out
func _wants(c: int) -> bool:
	return car_rank[c] * full <= density


func set_density(v: float) -> void:
	density = v
	_recheck()


# job sites at work: as many mixers on the road as they need, two each
func set_sites(centres: Array) -> void:
	sites = centres.size()
	_recheck()


func _recheck() -> void:
	_todo = PackedInt32Array()
	for c in car_state.size():
		if car_state[c] != _should(c):
			_todo.append(c)


# the state car c should be in: out or not (the sign), and as which of its two models
func _should(c: int) -> int:
	var v := absi(car_state[c])
	if not trucks.is_empty() and MODELS[car_kind[0][c]] == "car_truck":
		var i := trucks.bsearch(c)
		v = 2 if fposmod(i * 0.618034, 1.0) * trucks.size() < minf(sites * 2.0, trucks.size() * 0.6) else 1
	return v if _wants(c) and not live.taken.has(c) else -v


# the cars whose state is to change, a few a frame, each only while the camera cannot see it
func _settle() -> void:
	if _todo.is_empty():
		return
	var cam := get_viewport().get_camera_3d()
	var changed := false
	for k in mini(24, _todo.size()):
		var c := _todo[_todo.size() - 1]
		_todo.remove_at(_todo.size() - 1)
		var p: Vector2 = place(c)[0]
		var g := Vector3(p.x, 1.0, -p.y)
		if g.distance_to(eye) < FAR and (g.distance_to(eye) < 20.0 or cam == null or _on_screen(cam, g)):
			_todo.insert(0, c)           # (in view: it is asked again later)
			continue
		var to := _should(c)
		live.off(c)
		if absi(to) != absi(car_state[c]):
			var rng := RandomNumberGenerator.new()
			rng.seed = _seed + c
			car_paint[c] = _paint(rng, MODELS[car_kind[absi(to) - 1][c]])
		car_state[c] = to
		var col: Color = car_paint[c]
		_car_img.set_pixel(c % TEX_W, c / TEX_W, Color(col.r, col.g, col.b, live.alpha(c)))
		changed = true
	if changed:
		_car_tex.update(_car_img)
		_round_eye = Vector3.INF          # (the pools look again at once)
		_repaint = true


# on the screen, or within a car's length and its shadow of its edge
static func _on_screen(cam: Camera3D, g: Vector3) -> bool:
	if cam.is_position_in_frustum(g):
		return true
	for d in [Vector3(14, 0, 0), Vector3(-14, 0, 0), Vector3(0, 0, 14), Vector3(0, 0, -14), Vector3(0, 14, 0)]:
		if cam.is_position_in_frustum(g + d):
			return true
	return false


const LongFrames := preload("res://long_frames.gd")
const Layers := preload("res://layers.gd")

func _process(delta: float) -> void:
	var t := Time.get_ticks_usec()
	_frame_work(delta)
	LongFrames.add("cars", t)


func _frame_work(_delta: float) -> void:
	if _plan != null:
		_work()
		if _plan != null:
			return
	if not is_visible_in_tree():
		return
	var t0 := Time.get_ticks_usec()
	live.step()
	_follow_camera()
	_settle()
	spent_us += Time.get_ticks_usec() - t0


func _follow_camera() -> void:
	var cam := get_viewport().get_camera_3d()
	if cam == null:
		return
	eye = cam.global_position
	for m in mats:
		m.set_shader_parameter("eye", eye)
		m.set_shader_parameter("clock", CLOCK.now())
		if live.busy(): m.set_shader_parameter("beat", fposmod(CLOCK.now(), CYCLE))
	_pool()


# The car that throws a car's shadow: its outline to a centimetre or two in `budget` triangles. A shadow layer draws every car again, and
# drew the nearest with their 10,000; corners merged on a grid (far_mesh) make a lumpier outline out of four times as many.
static func shade_mesh(src: Mesh, budget: int) -> Mesh:
	var pos := PackedVector3Array()
	var nor := PackedVector3Array()
	var ix := PackedInt32Array()
	var at := {}
	for si in src.get_surface_count():
		var a: Array = src.surface_get_arrays(si)
		var v: PackedVector3Array = a[Mesh.ARRAY_VERTEX]; var n: PackedVector3Array = a[Mesh.ARRAY_NORMAL]
		var map := PackedInt32Array()
		map.resize(v.size())
		for i in v.size():
			var k := Vector3i((v[i] * 100.0).round())
			if not at.has(k):
				at[k] = pos.size()
				pos.append(v[i]); nor.append(Vector3.ZERO)
			map[i] = at[k]
			nor[map[i]] += n[i]
		if a[Mesh.ARRAY_INDEX] != null: for i in a[Mesh.ARRAY_INDEX]: ix.append(map[i])
		else: ix.append_array(map)
	for i in nor.size(): nor[i] = nor[i].normalized() if nor[i].length_squared() > 1e-8 else Vector3.UP
	var arr := []
	arr.resize(Mesh.ARRAY_MAX)
	arr[Mesh.ARRAY_VERTEX] = pos; arr[Mesh.ARRAY_NORMAL] = nor; arr[Mesh.ARRAY_INDEX] = ix
	var im := ImporterMesh.new()
	im.add_surface(Mesh.PRIMITIVE_TRIANGLES, arr)
	im.generate_lods(180.0, 0.0, [])
	for l in im.get_surface_lod_count(0):
		if ix.size() <= budget * 3: break
		ix = im.get_surface_lod_indices(0, l)
	arr[Mesh.ARRAY_INDEX] = ix
	var out := ArrayMesh.new()
	out.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, arr)
	return out


# A far car is a few pixels, yet the light models are ~4,700 vertices (trucks and mixers, which have no
# light model, ~13,000), and the shader places every vertex of 14,304 cars each frame: ~10 ms a frame
# at ultra on the PC benchmark (2026-12-17, fly-low 28.9 -> 40.7 fps with them off). The corners within
# `cell` metres of each other and of the same colour are merged (vertex clustering), so the paint, the
# glass, the lights and the wheels keep their colours and places; triangles that collapse are dropped.
# `car`: two colours that met on one spot still meet on one, or the paint and the glass part and the street shows
# through the roof; and on a grid past half a metre the dark floor is left out, as it would stand out round the body.
static func far_mesh(src: Mesh, cell: float, car := false) -> Mesh:
	var out := ArrayMesh.new()
	var before := 0
	var after := 0
	for si in src.get_surface_count():
		var a: Array = src.surface_get_arrays(si)
		var vx: PackedVector3Array = a[Mesh.ARRAY_VERTEX]
		var nx: PackedVector3Array = a[Mesh.ARRAY_NORMAL] if a[Mesh.ARRAY_NORMAL] != null else PackedVector3Array()
		var cx: PackedColorArray = a[Mesh.ARRAY_COLOR] if a[Mesh.ARRAY_COLOR] != null else PackedColorArray()
		var ux: PackedVector2Array = a[Mesh.ARRAY_TEX_UV] if a[Mesh.ARRAY_TEX_UV] != null else PackedVector2Array()
		var ix: PackedInt32Array = a[Mesh.ARRAY_INDEX] if a[Mesh.ARRAY_INDEX] != null else PackedInt32Array()
		if ix.is_empty():
			ix.resize(vx.size())
			for i in vx.size():
				ix[i] = i
		before += vx.size()
		var key_of := {}
		var remap := PackedInt32Array()
		remap.resize(vx.size())
		var pos := PackedVector3Array()
		var nor := PackedVector3Array()
		var col := PackedColorArray()
		var uv := PackedVector2Array()
		var cnt := PackedFloat32Array()
		var with := PackedInt32Array()      # (car) a merged corner -> another one that it stands on one spot with, or itself
		var here := {}
		for i in vx.size():
			var q := Vector3i((vx[i] / cell).floor())
			var c: Color = cx[i] if not cx.is_empty() else Color.WHITE
			var k := [q, c.to_rgba32()]
			var j: int = key_of.get(k, -1)
			if j < 0:
				j = pos.size()
				key_of[k] = j
				pos.append(Vector3.ZERO)
				nor.append(Vector3.ZERO)
				col.append(c)
				uv.append(ux[i] if not ux.is_empty() else Vector2.ZERO)
				cnt.append(0.0)
				with.append(j)
			if car:
				var j0: int = here.get_or_add(vx[i], j)
				if j0 != j: with[_root(with, j)] = _root(with, j0)
			pos[j] += vx[i]
			cnt[j] += 1.0
			if not nx.is_empty():
				nor[j] += nx[i]
			remap[i] = j
		for j in pos.size():
			var r := _root(with, j)
			if r == j: continue
			pos[r] += pos[j]
			cnt[r] += cnt[j]
		for j in pos.size():
			pos[j] = pos[_root(with, j)]
			cnt[j] = cnt[_root(with, j)]
		for j in pos.size():
			pos[j] /= cnt[j]
			nor[j] = nor[j].normalized() if nor[j].length_squared() > 1e-8 else Vector3.UP
		var idx := PackedInt32Array()
		var seen := {}
		for t in range(0, ix.size() - 2, 3):
			var i0 := remap[ix[t]]
			var i1 := remap[ix[t + 1]]
			var i2 := remap[ix[t + 2]]
			if i0 == i1 or i1 == i2 or i0 == i2:
				continue
			if car and cell > 0.5 and col[i0].to_rgba32() == FLOOR: continue
			var tk := Vector3i(i0, i1, i2)
			if seen.has(tk):
				continue
			seen[tk] = true
			idx.append_array([i0, i1, i2])
		after += pos.size()
		var na := []
		na.resize(Mesh.ARRAY_MAX)
		na[Mesh.ARRAY_VERTEX] = pos
		na[Mesh.ARRAY_NORMAL] = nor
		na[Mesh.ARRAY_INDEX] = idx
		if not cx.is_empty():
			na[Mesh.ARRAY_COLOR] = col
		if not ux.is_empty():
			na[Mesh.ARRAY_TEX_UV] = uv
		out.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, na)
		var m := src.surface_get_material(si)
		if m != null:
			out.surface_set_material(out.get_surface_count() - 1, m)
	print("FLOW far mesh %d -> %d vertices" % [before, after])
	return out


static func _root(of: PackedInt32Array, j: int) -> int:
	while of[j] != j: j = of[j]
	return j


static func _load_mesh(path: String) -> Mesh:
	# cars.bin first (life_meshes.gd: no resource loader), the glb if it is not there
	var bm: Mesh = LM.mesh(path.get_file().get_basename())
	if bm != null:
		return bm
	if LM._file != null:
		return null                     # cars.bin is there and has no such model (no *_lo)
	if not ResourceLoader.exists(path):
		return null
	var scene = load(path)
	if scene == null:
		return null
	var root: Node = scene.instantiate()
	var out: Mesh = null
	for c in root.find_children("*", "MeshInstance3D", true, false):
		out = (c as MeshInstance3D).mesh
		break
	root.free()
	return out
