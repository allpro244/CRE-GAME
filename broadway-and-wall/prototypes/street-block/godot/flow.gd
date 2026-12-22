# Flow: the whole town's traffic, driven entirely on the GPU (life_flow.gdshader).
#
# traffic.gd simulates a few hundred cars round the camera (lights, queues, turns).
# Everywhere else the streets still carry thousands of cars, and those cost the CPU
# nothing per frame: the street centre lines are chained into ROUTES (straight on
# through each junction), each route resampled every STEP metres into a float
# texture; every car is a MultiMesh instance whose route, lane, speed and spacing
# sit in a second texture, and the vertex shader puts it at
#     s = fract((TIME * speed + phase) / L) * L
# along its route. Every car on a lane drives the same speed, so the spacing set
# here holds forever and nobody drives through anybody. Cars fade in and out over
# the last metres of a route (its ends are junctions or dead ends), the ones
# inside traffic.gd's circle are hidden (traffic.gd drives those), and a car past
# FAR metres from the camera collapses to nothing before it is rasterised.
#
# How many are out: the market (life.set_market: share of the labour force at work)
# (the game has no night). Each car has a fixed hash; it shows while its
# hash is under the density, so cars leave and return the same way every time.
#
# Concrete mixers drive the routes that pass job sites (set_sites, from the game's
# dyn items), as many as the sites need. Delivery trucks run everywhere, more on
# the town's busiest streets (the lots' demand).
#
# Frame: payload metres (x east, y north); Godot (x, up, -y).
extends Node3D
const LM := preload("res://life_meshes.gd")   # cars.bin (a const, not a class_name)
const World = preload("res://world.gd")

const STEP := 2.0
const ROUTE_W := 4096
const INST_W := 3072                 # 3 texels a car; a multiple of 3
const FAR := 1600.0
const COARSE_CELL := 0.7            # metres: the corners merged for chunks past FLOW_MID
const FLOW_MID := 700.0             # metres to a 300 m chunk's centre: its cars drawn coarse beyond (so whole to >= 490 m)
const FAR_CELL := 0.22              # metres: far cars' corners merged on this grid (far_mesh)
const TURN_MAX := 0.6                # radians: what still counts as straight on
const MODELS := ["car_sedan", "car_suv", "car_taxi", "car_van", "car_truck", "car_bus", "car_mixer", "car_bike", "car_hatch"]
const PAINTS := [
	Color(0.92, 0.92, 0.9), Color(0.05, 0.05, 0.06), Color(0.55, 0.56, 0.58), Color(0.3, 0.31, 0.33),
	Color(0.08, 0.14, 0.3), Color(0.5, 0.06, 0.05), Color(0.75, 0.74, 0.7), Color(0.12, 0.2, 0.14),
	Color(0.35, 0.25, 0.16), Color(0.92, 0.92, 0.9), Color(0.05, 0.05, 0.06), Color(0.55, 0.56, 0.58)]
# the fleet's colours as they are on the road (paint makers' global popularity surveys,
# e.g. Axalta 2023: white ~25%, black ~22%, grey ~19%, silver ~8%, blue ~9%, red ~8%,
# beige/brown ~4%, green ~2%, others ~3%) -- [colour, share]
const FLEET := [[Color(0.9, 0.9, 0.88), 0.25], [Color(0.035, 0.035, 0.04), 0.22], [Color(0.32, 0.33, 0.35), 0.13], [Color(0.16, 0.165, 0.17), 0.06],
	[Color(0.62, 0.63, 0.65), 0.08], [Color(0.08, 0.13, 0.3), 0.06], [Color(0.25, 0.38, 0.6), 0.03], [Color(0.45, 0.05, 0.04), 0.06],
	[Color(0.62, 0.1, 0.06), 0.02], [Color(0.45, 0.38, 0.28), 0.04], [Color(0.1, 0.22, 0.14), 0.02], [Color(0.55, 0.42, 0.1), 0.03]]
const TRUCK_PAINTS := [Color(0.92, 0.92, 0.9), Color(0.75, 0.1, 0.08), Color(0.1, 0.25, 0.55), Color(0.12, 0.42, 0.2), Color(0.9, 0.55, 0.1)]

# routes: [start texel, length m, lanes each way, demand 0-1, mid point (payload)]
var routes: Array = []
var route_img: Image
var route_tex: ImageTexture
var inst_tex: ImageTexture
var mmi: Array = []                  # every chunk's MultiMeshInstance3Ds (rebuilt by _deal)
var meshes: Array = []               # each model's far mesh
var coarse: Array = []               # each model's mesh past FLOW_MID: a few pixels there, ~100 vertices
const CHUNK := 300.0                 # routes are drawn in chunks of the town this size: the engine culls the chunks out of view
var mats: Array = []
var counts: Array = []
var sites: Array = []                # job sites' centres (payload frame)
var density := 1.0
var total := 0
var bounds := AABB()
var rng := RandomNumberGenerator.new()
var seed0 := 1


func build(P: Dictionary) -> void:
	seed0 = int(P["source"].get("seed", 1)) + 31
	var t0 := Time.get_ticks_msec()
	_routes(P)
	for m in MODELS:
		# the far cars wear the light model where there is one (blender/car_loft.py: *_lo)
		var mesh: Mesh = _load_mesh("res://life/%s_lo.glb" % m)
		if mesh == null:
			mesh = _load_mesh("res://life/%s.glb" % m)
		coarse.append(far_mesh(mesh, COARSE_CELL) if mesh != null else null)
		if mesh != null:
			mesh = far_mesh(mesh, FAR_CELL)
		var mat := ShaderMaterial.new()
		mat.shader = load("res://life_flow.gdshader")
		mat.set_shader_parameter("route_tex", route_tex)
		mat.set_shader_parameter("route_w", ROUTE_W)
		mat.set_shader_parameter("inst_w", INST_W)
		mat.set_shader_parameter("step_m", STEP)
		mat.set_shader_parameter("far", FAR)
		mats.append(mat)
		meshes.append(mesh)
	_deal()
	print("FLOW %d routes, %d cars in %d ms" % [routes.size(), total, Time.get_ticks_msec() - t0])


# ------------------------------------------------------------------ routes
func _routes(P: Dictionary) -> void:
	# the graph: centre-line segments joined at shared ends (1 m snap)
	var idx := {}
	var npos := PackedVector2Array()
	var nedges: Array = []
	var ea := PackedInt32Array(); var eb := PackedInt32Array(); var ecls := PackedInt32Array()
	var lo := Vector2(INF, INF); var hi := Vector2(-INF, -INF)
	var k := 0
	for key in ["centerline0", "centerline1", "centerline2"]:
		for l in P["lines"].get(key, []):
			for i in l.size() - 1:
				var a := Vector2(l[i][0], l[i][1]); var b := Vector2(l[i + 1][0], l[i + 1][1])
				if a.distance_to(b) < 1.0:
					continue
				var ia := _node(idx, npos, nedges, a); var ib := _node(idx, npos, nedges, b)
				if ia == ib:
					continue
				var e := ea.size()
				ea.append(ia); eb.append(ib); ecls.append(k)
				nedges[ia].append(e); nedges[ib].append(e)
				lo = Vector2(minf(lo.x, minf(a.x, b.x)), minf(lo.y, minf(a.y, b.y)))
				hi = Vector2(maxf(hi.x, maxf(a.x, b.x)), maxf(hi.y, maxf(a.y, b.y)))
		k += 1
	bounds = AABB(Vector3(lo.x - 20.0, -2.0, -hi.y - 20.0), Vector3(hi.x - lo.x + 40.0, 12.0, hi.y - lo.y + 40.0))
	# at each node pair the edges that run straight on (best pairs first)
	var cont := {}                       # "node:edge" -> the edge it continues into
	for nd in npos.size():
		var es: Array = nedges[nd]
		if es.size() < 2:
			continue
		var pairs := []
		for x in es.size():
			for y in range(x + 1, es.size()):
				var e1: int = es[x]; var e2: int = es[y]
				if ecls[e1] != ecls[e2]:
					continue
				var h1 := _dir_from(npos, ea, eb, nd, e1); var h2 := _dir_from(npos, ea, eb, nd, e2)
				var turn := PI - absf(wrapf(h1 - h2, -PI, PI))
				if turn < TURN_MAX:
					pairs.append([turn, e1, e2])
		pairs.sort_custom(func(p, q): return p[0] < q[0])
		var used := {}
		for p in pairs:
			if used.has(p[1]) or used.has(p[2]):
				continue
			used[p[1]] = true; used[p[2]] = true
			cont["%d:%d" % [nd, p[1]]] = p[2]
			cont["%d:%d" % [nd, p[2]]] = p[1]
	# demand per 50 m cell, from the lots (the game's own demand score)
	var dem := {}
	for p in P["parcels"]:
		var r: Array = p["ring"]
		if r.is_empty():
			continue
		var key := Vector2i(floori(float(r[0][0]) / 50.0), floori(float(r[0][1]) / 50.0))
		var d: Array = dem.get(key, [0.0, 0])
		d[0] += float(p.get("demand", 50)) / 100.0; d[1] += 1
		dem[key] = d
	# walk the chains: from each unvisited edge, back to the chain's start, then forward
	var seen := PackedByteArray(); seen.resize(ea.size())
	var texels := PackedFloat32Array()
	for e0 in ea.size():
		if seen[e0]:
			continue
		# back up to the start (or round a loop)
		var e := e0
		var at: int = ea[e0]                     # walking backwards, through node `at`
		var guard := 0
		while guard < 10000:
			guard += 1
			var nx = cont.get("%d:%d" % [at, e])
			if nx == null or nx == e0:
				break
			e = nx
			at = eb[e] if ea[e] == at else ea[e]
		# e is the first edge; `at` is the free end it starts from
		var pts := PackedVector2Array([npos[at]])
		var cur := at
		var start_e := e
		while true:
			seen[e] = 1
			var other: int = eb[e] if ea[e] == cur else ea[e]
			pts.append(npos[other])
			cur = other
			var nx = cont.get("%d:%d" % [cur, e])
			if nx == null or seen[nx] or nx == start_e:
				break
			e = nx
		# resample every STEP metres
		var L := 0.0
		for i in pts.size() - 1:
			L += pts[i].distance_to(pts[i + 1])
		if L < 12.0:
			continue
		var base := texels.size() / 2
		var n_t := int(ceil(L / STEP)) + 2
		var seg := 0
		var seg_s := 0.0
		for t in n_t:
			var s := minf(t * STEP, L)
			while seg < pts.size() - 2 and s > seg_s + pts[seg].distance_to(pts[seg + 1]):
				seg_s += pts[seg].distance_to(pts[seg + 1])
				seg += 1
			var sl := pts[seg].distance_to(pts[seg + 1])
			var q := pts[seg].lerp(pts[seg + 1], clampf((s - seg_s) / maxf(sl, 0.001), 0.0, 1.0))
			texels.append(q.x); texels.append(q.y)
		var mid := pts[pts.size() / 2]
		var dk := Vector2i(floori(mid.x / 50.0), floori(mid.y / 50.0))
		var dv := 0.0; var dn := 0
		for dx in [-1, 0, 1]:
			for dy in [-1, 0, 1]:
				var d = dem.get(dk + Vector2i(dx, dy))
				if d != null:
					dv += d[0]; dn += d[1]
		routes.append([base, L, 2 if ecls[start_e] > 0 else 1, dv / dn if dn > 0 else 0.4, mid, pts])
	var rows := int(ceil(float(texels.size() / 2) / ROUTE_W)) + 1
	texels.resize(ROUTE_W * rows * 2)
	route_img = Image.create_from_data(ROUTE_W, rows, false, Image.FORMAT_RGF, texels.to_byte_array())
	route_tex = ImageTexture.create_from_image(route_img)


func _node(idx: Dictionary, npos: PackedVector2Array, nedges: Array, p: Vector2) -> int:
	var k := Vector2i(roundi(p.x), roundi(p.y))
	for dx in [-1, 0, 1]:
		for dy in [-1, 0, 1]:
			var kk := k + Vector2i(dx, dy)
			if idx.has(kk):
				return idx[kk]
	idx[k] = npos.size()
	npos.append(p)
	nedges.append([])
	return npos.size() - 1


func _dir_from(npos: PackedVector2Array, ea: PackedInt32Array, eb: PackedInt32Array, nd: int, e: int) -> float:
	var o: int = eb[e] if ea[e] == nd else ea[e]
	var d := npos[o] - npos[nd]
	return atan2(d.y, d.x)


# ------------------------------------------------------------------ the cars
# Every lane of every route gets cars at a fixed spacing (a car every 17-42 m at full
# density, closer on the busy streets); each car's model, paint and hash are drawn once.
func _deal() -> void:
	rng.seed = seed0
	var per := {}                        # Vector3i(cell x, cell y, model) -> PackedFloat32Array of 12 floats a car
	var cell_box := {}                   # Vector2i -> AABB of its routes (Godot frame)
	# the routes that pass a job site, for the mixers
	var near_site := {}
	for s in sites:
		var best := -1; var bd := INF
		for r in routes.size():
			var d: float = (routes[r][4] as Vector2).distance_to(s)
			if d < bd:
				var pts: PackedVector2Array = routes[r][5]
				for q in pts:
					d = minf(d, q.distance_to(s))
				if d < bd:
					bd = d; best = r
		if best >= 0 and bd < 160.0:
			near_site[best] = int(near_site.get(best, 0)) + 2
	for r in routes.size():
		var R: Array = routes[r]
		var L: float = R[1]
		var mid: Vector2 = R[4]
		var cell := Vector2i(floori(mid.x / CHUNK), floori(mid.y / CHUNK))
		for q in R[5]:
			var g := Vector3(q.x, 0.0, -q.y)
			cell_box[cell] = AABB(g, Vector3.ZERO) if not cell_box.has(cell) else (cell_box[cell] as AABB).expand(g)
		var lanes: int = R[2]
		var dem: float = clampf(R[3], 0.1, 1.0)
		var wide := lanes > 1
		var mixers: int = near_site.get(r, 0)
		for dir in [1.0, -1.0]:
			# cyclists keep to the kerb edge of the outer lane, slower than the cars
			var nb := int(floor(L * dem / 160.0))
			if nb == 0 and rng.randf() < L * dem / 160.0:
				nb = 1
			var bph := rng.randf() * L
			var bv := rng.randf_range(4.2, 5.8)
			for c in nb:
				var col: Color = fleet_paint(rng)
				var bk := Vector3i(cell.x, cell.y, 7)
				if not per.has(bk): per[bk] = PackedFloat32Array()
				var b: PackedFloat32Array = per[bk]
				b.append_array([float(R[0]), L, bv, fposmod(bph + c * L / nb, L), 1.75 + 3.1 * (lanes - 1) + 1.25, dir, rng.randf(), 0.0, col.r, col.g, col.b, 1.0])
			for lane in lanes:
				var gap := lerpf(42.0, 17.0, dem) * rng.randf_range(0.85, 1.2)
				var n := int(floor(L / gap))
				if n == 0:
					n = 1 if rng.randf() < L / gap else 0
				if n == 0:
					continue
				var speed := (12.0 if wide else 9.0) * rng.randf_range(0.88, 1.08) * (0.94 if lane == 1 else 1.0)
				var ph0 := rng.randf() * L
				for c in n:
					var m := _pick(wide, lane, dem)
					if mixers > 0 and c % 2 == 0:
						m = 6; mixers -= 1
					var col: Color = fleet_paint(rng)
					if MODELS[m] == "car_taxi":
						col = Color(0.95, 0.72, 0.06)
					elif MODELS[m] == "car_bus":
						col = Color(0.1, 0.3, 0.62) if rng.randf() < 0.6 else Color(0.85, 0.85, 0.82)
					elif MODELS[m] == "car_truck":
						col = TRUCK_PAINTS[rng.randi() % TRUCK_PAINTS.size()]
					elif MODELS[m] == "car_mixer":
						col = Color(0.95, 0.55, 0.08) if rng.randf() < 0.5 else Color(0.85, 0.85, 0.82)
					var lat := 1.75 + 3.1 * lane
					var ph := fposmod(ph0 + c * L / n + rng.randf_range(-0.2, 0.2) * L / n, L)
					var mk := Vector3i(cell.x, cell.y, m)
					if not per.has(mk): per[mk] = PackedFloat32Array()
					var b: PackedFloat32Array = per[mk]
					b.append_array([float(R[0]), L, speed, ph, lat, dir, rng.randf(), 0.0, col.r, col.g, col.b, 1.0])
	# one texture, each chunk's cars of each model in a run of their own; one MultiMesh a run,
	# placed at its chunk's centre with the chunk's bounds, so the engine culls what is out of view
	for x in mmi:
		if x != null:
			x.queue_free()
	mmi = []
	var all := PackedFloat32Array()
	total = 0
	var runs := []
	for key in per:
		var b: PackedFloat32Array = per[key]
		var cnt := b.size() / 12
		if cnt == 0 or meshes[key.z] == null:
			continue
		runs.append([key, total, cnt])
		total += cnt
		all.append_array(b)
	var texels := total * 3
	var rows := int(ceil(float(texels) / INST_W)) + 1
	all.resize(INST_W * rows * 4)
	var img := Image.create_from_data(INST_W, rows, false, Image.FORMAT_RGBAF, all.to_byte_array())
	if inst_tex == null or inst_tex.get_height() != rows:
		inst_tex = ImageTexture.create_from_image(img)
	else:
		inst_tex.update(img)
	for m in mats:
		m.set_shader_parameter("inst_tex", inst_tex)
	for run in runs:
		var key: Vector3i = run[0]
		var box: AABB = cell_box[Vector2i(key.x, key.y)]
		var c := box.get_center()
		var mm := MultiMesh.new()
		mm.transform_format = MultiMesh.TRANSFORM_3D
		World._lean(mm, run[2])
		mm.mesh = meshes[key.z]
		# every instance sits at the origin; the shader places it
		var buf := PackedFloat32Array()
		buf.resize(run[2] * 12)
		for i in run[2]:
			buf[i * 12 + 0] = 1.0; buf[i * 12 + 5] = 1.0; buf[i * 12 + 10] = 1.0
		mm.buffer = buf
		var mi := MultiMeshInstance3D.new()
		mi.multimesh = mm
		mi.material_override = mats[key.z]
		mi.position = c
		mi.custom_aabb = AABB(box.position - c - Vector3(6, 2, 6), box.size + Vector3(12, 8, 12))
		# far cars cast no shadows: the near traffic (traffic.gd) does
		mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		# moving: never part of the global illumination's static scene (SDFGI, max quality and up, re-scans static
		# geometry round the camera as it moves; 14,304 shader-driven cars cost ~27 ms a frame at ultra on the PC
		# benchmark, 2026-12-17). They are still lit by it.
		mi.gi_mode = GeometryInstance3D.GI_MODE_DISABLED
		mi.set_instance_shader_parameter("inst_base", run[1])
		add_child(mi)
		mmi.append(mi)
		var cm: Mesh = coarse[key.z]
		if cm == null:
			mi.visibility_range_end = FAR + box.size.length() * 0.5
			continue
		# past FLOW_MID the chunk's cars are the coarse mesh (the same instances, shader and data)
		mi.visibility_range_end = FLOW_MID
		var cmm: MultiMesh = World._twin(mm, cm, buf)
		var ci := MultiMeshInstance3D.new()
		ci.multimesh = cmm
		ci.material_override = mi.material_override
		ci.position = c
		ci.custom_aabb = mi.custom_aabb
		ci.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		ci.gi_mode = GeometryInstance3D.GI_MODE_DISABLED
		ci.visibility_range_begin = FLOW_MID
		ci.visibility_range_end = FAR + box.size.length() * 0.5
		ci.set_instance_shader_parameter("inst_base", run[1])
		add_child(ci)
		mmi.append(ci)


func _pick(wide: bool, lane: int, dem: float) -> int:
	# [model, weight]: sedans, hatchbacks, SUVs, cabs (on the busy streets), vans, trucks, buses (wide streets)
	var w := [[0, 0.26], [8, 0.18], [1, 0.2], [2, 0.04 + 0.16 * dem], [3, 0.09], [4, 0.06], [5, (0.05 if wide and lane == 0 else 0.0)]]
	var tot := 0.0
	for x in w: tot += float(x[1])
	var r := rng.randf() * tot
	for x in w:
		r -= float(x[1])
		if r <= 0.0:
			return int(x[0])
	return 0


# A far car is a few pixels, yet the light models are ~4,700 vertices (trucks and mixers, which have no
# light model, ~13,000), and the shader places every vertex of 14,304 cars each frame: ~10 ms a frame
# at ultra on the PC benchmark (2026-12-17, fly-low 28.9 -> 40.7 fps with them off). The corners within
# `cell` metres of each other and of the same colour are merged (vertex clustering), so the paint, the
# glass, the lights and the wheels keep their colours and places; triangles that collapse are dropped.
static func far_mesh(src: Mesh, cell: float) -> Mesh:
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
			pos[j] += vx[i]
			cnt[j] += 1.0
			if not nx.is_empty():
				nor[j] += nx[i]
			remap[i] = j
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


# ------------------------------------------------------------------ the page and the camera
# job sites' centres (payload frame): the mixers are re-dealt to the routes past them
func set_sites(centres: Array) -> void:
	if centres == sites:
		return
	sites = centres
	_deal()


func set_density(v: float) -> void:
	density = v
	for m in mats:
		m.set_shader_parameter("density", v)


func set_eye(o: Vector3) -> void:
	for m in mats:
		m.set_shader_parameter("eye", o)


# every car drawn now, for tools/check-cars.gd: the vertex shader's placing (life_flow.gdshader)
# done again on the CPU: [id, place (payload), how much of it shows 0-1, model]
func cars_drawn(cam: Camera3D, t: float) -> Array:
	var out := []
	if not is_visible_in_tree() or mats.is_empty():
		return out
	var tex := inst_tex.get_image().get_data().to_float32_array()
	var pts := route_img.get_data().to_float32_array()
	var hv = mats[0].get_shader_parameter("hole")
	var hole: Vector3 = hv if hv != null else Vector3.ZERO
	for i in total:
		var k := i * 12
		if tex[k + 6] > density:
			continue
		var L := tex[k + 1]
		var s := fposmod(t * tex[k + 2] + tex[k + 3], L)
		var f := (s if tex[k + 5] > 0.0 else L - s) / STEP
		var b := (int(tex[k]) + int(f)) * 2
		var p := Vector2(pts[b], pts[b + 1]).lerp(Vector2(pts[b + 2], pts[b + 3]), fposmod(f, 1.0))
		var d := (Vector2(pts[b + 2], pts[b + 3]) - Vector2(pts[b], pts[b + 1])).normalized() * tex[k + 5]
		p += Vector2(d.y, -d.x) * tex[k + 4]
		var show := smoothstep(0.0, 6.0, minf(s, L - s))
		if p.distance_to(Vector2(hole.x, hole.y)) < hole.z or Vector3(p.x, 0.0, -p.y).distance_to(cam.global_position) > FAR:
			show = 0.0
		if show > 0.0:
			out.append(["far%d" % i, p, show, ""])
	return out


# the circle traffic.gd drives itself (payload frame), hidden here
func set_hole(c: Vector2, r: float) -> void:
	for m in mats:
		m.set_shader_parameter("hole", Vector3(c.x, c.y, r))

static func fleet_paint(r: RandomNumberGenerator) -> Color:
	var x := r.randf()
	for f in FLEET:
		x -= float(f[1])
		if x <= 0.0:
			return f[0]
	return FLEET[0][0]
