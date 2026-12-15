# People on the sidewalks: low-poly figures (blender/life_kit.py "person") walking the
# kerb lines a metre or so in from the kerb, on the lots' side.
#
# A pool near the camera, one MultiMesh, one buffer write a frame. How many are out
# follows the demand of the streets round the camera (the game's own demand score,
# per lot) and the hour (fewer at night). The walk itself (legs and arms swinging)
# is done in the vertex shader (life_person.gdshader) from a phase per figure, so a
# figure costs one transform a frame. Work per frame scales with the pool, never the city.
extends Node3D

const MAX_PEOPLE := 420
const CELL := 80.0

var paths: Array = []               # [PackedVector2Array points, PackedFloat32Array cumulative, side, demand, closed]
var cells: Dictionary = {}          # Vector2i -> [path ids]

var n := 0
var p_path := PackedInt32Array()
var p_seg := PackedInt32Array()
var p_s := PackedFloat32Array()     # metres along the path
var p_dir := PackedFloat32Array()   # +1 / -1
var p_v := PackedFloat32Array()
var p_off := PackedFloat32Array()   # metres in from the kerb
var p_custom: Array = []            # Color: shirt rgb, a = phase (+2 standing)

var mmi: MultiMeshInstance3D
var buf := PackedFloat32Array()
var centre := Vector2.ZERO
var radius := 220.0
var live := 0
var night := 0.0
var active := true
var rng := RandomNumberGenerator.new()
var busy := 1.0                     # the market (life.set_market): share of people at work
var placed_at := Vector2.INF        # where the pool was last dealt out

const SHIRTS := [
	Color(0.08, 0.08, 0.1), Color(0.9, 0.9, 0.88), Color(0.15, 0.2, 0.35), Color(0.45, 0.08, 0.08),
	Color(0.35, 0.36, 0.38), Color(0.55, 0.45, 0.3), Color(0.12, 0.25, 0.18), Color(0.7, 0.55, 0.15),
	Color(0.2, 0.32, 0.55), Color(0.6, 0.3, 0.35), Color(0.05, 0.05, 0.05), Color(0.75, 0.72, 0.65)]


func build(P: Dictionary) -> void:
	rng.seed = int(P["source"].get("seed", 1)) + 17
	# lot centroids and demand on a 50 m grid: which side of a kerb the lots are, and how busy
	var cents := {}
	for p in P["parcels"]:
		var r: Array = p["ring"]
		var c := Vector2.ZERO
		for q in r: c += Vector2(q[0], q[1])
		c /= max(1, r.size())
		var key := Vector2i(floori(c.x / 50.0), floori(c.y / 50.0))
		if not cents.has(key):
			cents[key] = []
		cents[key].append([c, float(p.get("demand", 50))])
	for line in P["lines"].get("curb", []):
		if line.size() < 2:
			continue
		var pts := PackedVector2Array()
		for q in line:
			pts.append(Vector2(q[0], q[1]))
		var cum := PackedFloat32Array([0.0])
		for i in pts.size() - 1:
			cum.append(cum[i] + pts[i].distance_to(pts[i + 1]))
		var L := cum[cum.size() - 1]
		if L < 10.0:
			continue
		var mid_i := pts.size() / 2 - 1 if pts.size() > 2 else 0
		var a := pts[mid_i]; var b := pts[mid_i + 1]
		var m := (a + b) * 0.5
		var t := (b - a).normalized()
		var nrm := Vector2(-t.y, t.x)
		var best = null
		var bd := INF
		var ck := Vector2i(floori(m.x / 50.0), floori(m.y / 50.0))
		for dx in [-1, 0, 1]:
			for dy in [-1, 0, 1]:
				for cd in cents.get(ck + Vector2i(dx, dy), []):
					var d: float = (cd[0] - m).length_squared()
					if d < bd:
						bd = d; best = cd
		var side := 1.0
		var dem := 0.4
		if best != null:
			side = 1.0 if (best[0] - m).dot(nrm) > 0.0 else -1.0
			dem = clampf(best[1] / 100.0, 0.1, 1.0)
		var closed := pts[0].distance_to(pts[pts.size() - 1]) < 0.5
		var id := paths.size()
		paths.append([pts, cum, side, dem, closed])
		for i in pts.size():
			var key := Vector2i(floori(pts[i].x / CELL), floori(pts[i].y / CELL))
			if not cells.has(key):
				cells[key] = []
			if cells[key].is_empty() or cells[key][-1] != id:
				cells[key].append(id)
	if paths.is_empty():
		return
	var mesh := _load_mesh("res://life/person.glb")
	if mesh == null:
		return
	n = MAX_PEOPLE
	for arr in [p_path, p_seg]:
		arr.resize(n)
	for arr in [p_s, p_dir, p_v, p_off]:
		arr.resize(n)
	p_custom.resize(n)
	var mm := MultiMesh.new()
	mm.transform_format = MultiMesh.TRANSFORM_3D
	mm.use_custom_data = true
	# an instance colour too (white): without one the GL compatibility renderer feeds the
	# custom data in as COLOR and the vertex colours' part codes are lost
	mm.use_colors = true
	mm.mesh = mesh
	mm.instance_count = n
	mmi = MultiMeshInstance3D.new()
	mmi.multimesh = mm
	var mat := ShaderMaterial.new()
	mat.shader = load("res://life_person.gdshader")
	mmi.material_override = mat
	mmi.visibility_range_end = 450.0
	mmi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_ON
	add_child(mmi)
	buf.resize(n * 20)
	for i in n:
		_spawn(i)


static func _load_mesh(path: String) -> Mesh:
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


func _spawn(i: int) -> void:
	var k0 := Vector2i(floori((centre.x - radius) / CELL), floori((centre.y - radius) / CELL))
	var k1 := Vector2i(floori((centre.x + radius) / CELL), floori((centre.y + radius) / CELL))
	var lists := []
	for x in range(k0.x, k1.x + 1):
		for y in range(k0.y, k1.y + 1):
			var l = cells.get(Vector2i(x, y))
			if l != null:
				lists.append(l)
	var id := 0
	for attempt in 6:
		if lists.is_empty():
			id = rng.randi() % paths.size()
		else:
			var l: Array = lists[rng.randi() % lists.size()]
			id = l[rng.randi() % l.size()]
		# busier streets keep more of the people sent to them
		if rng.randf() < float(paths[id][3]):
			break
	var cum: PackedFloat32Array = paths[id][1]
	p_path[i] = id
	p_s[i] = rng.randf() * cum[cum.size() - 1]
	p_seg[i] = maxi(0, cum.bsearch(p_s[i]) - 1)
	p_dir[i] = 1.0 if rng.randf() < 0.5 else -1.0
	var standing := rng.randf() < 0.12
	p_v[i] = 0.0 if standing else rng.randf_range(1.05, 1.55)
	p_off[i] = rng.randf_range(0.9, 1.7)
	var c: Color = SHIRTS[rng.randi() % SHIRTS.size()]
	c.a = rng.randf() + (2.0 if standing else 0.0)
	p_custom[i] = c


func set_view(focus_xz: Vector3, cam_h: float) -> void:
	centre = Vector2(focus_xz.x, -focus_xz.z)
	# a jump (a fly-to, the first frame): deal the whole pool out round the new spot
	if placed_at == Vector2.INF or centre.distance_to(placed_at) > radius * 0.8:
		placed_at = centre
		for i in n:
			_spawn(i)
	radius = clampf(cam_h * 1.5 + 140.0, 160.0, 320.0)
	var on := cam_h < 420.0
	if on != active:
		active = on
		if mmi:
			mmi.visible = on
	# how many are out: the busiest lots near the camera, fewer at night
	var dem := _demand_near(centre)
	live = mini(n, int(n * clampf(0.25 + 0.75 * dem, 0.2, 1.0) * lerpf(1.0, 0.3, night) * clampf(busy, 0.5, 1.2)))


func _demand_near(p: Vector2) -> float:
	var l = cells.get(Vector2i(floori(p.x / CELL), floori(p.y / CELL)))
	if l == null or l.is_empty():
		return 0.4
	var s := 0.0
	for id in l:
		s += float(paths[id][3])
	return s / l.size()


func _process(delta: float) -> void:
	if n == 0 or not active:
		return
	var t0 := Time.get_ticks_usec()
	_step(delta)
	var lf := get_parent()
	if lf and lf.prof:
		lf.prof_us[1] += Time.get_ticks_usec() - t0


func _step(delta: float) -> void:
	delta = minf(delta, 0.1)
	var r2 := radius * radius
	var respawns := 0
	for i in live:
		var path: Array = paths[p_path[i]]
		var pts: PackedVector2Array = path[0]
		var cum: PackedFloat32Array = path[1]
		var L := cum[cum.size() - 1]
		var s := p_s[i] + p_dir[i] * p_v[i] * delta
		if s > L or s < 0.0:
			if path[4]:
				s = fposmod(s, L)
				p_seg[i] = maxi(0, cum.bsearch(s) - 1)
			else:
				p_dir[i] = -p_dir[i]
				s = clampf(s, 0.0, L)
		p_s[i] = s
		var g := p_seg[i]
		while g < pts.size() - 2 and s > cum[g + 1]:
			g += 1
		while g > 0 and s < cum[g]:
			g -= 1
		p_seg[i] = g
		var a := pts[g]; var b := pts[g + 1]
		var seg := maxf(0.001, cum[g + 1] - cum[g])
		var t := (b - a) / seg
		var nrm := Vector2(-t.y, t.x) * float(path[2])
		var p := a + t * (s - cum[g]) + nrm * p_off[i]
		if (p - centre).length_squared() > r2 and respawns < 8:
			respawns += 1
			_spawn(i)
			continue
		var d := t * p_dir[i]
		var basis := Basis(Vector3.UP, atan2(d.y, d.x) - PI * 0.5)
		var k := i * 20
		buf[k + 0] = basis.x.x; buf[k + 1] = basis.y.x; buf[k + 2] = basis.z.x; buf[k + 3] = p.x
		buf[k + 4] = basis.x.y; buf[k + 5] = basis.y.y; buf[k + 6] = basis.z.y; buf[k + 7] = 0.15
		buf[k + 8] = basis.x.z; buf[k + 9] = basis.y.z; buf[k + 10] = basis.z.z; buf[k + 11] = -p.y
		var c: Color = p_custom[i]
		buf[k + 12] = 1.0; buf[k + 13] = 1.0; buf[k + 14] = 1.0; buf[k + 15] = 1.0
		buf[k + 16] = c.r; buf[k + 17] = c.g; buf[k + 18] = c.b; buf[k + 19] = c.a
	mmi.multimesh.buffer = buf
	mmi.multimesh.visible_instance_count = live
	mmi.custom_aabb = AABB(Vector3(centre.x - radius - 20.0, -2.0, -centre.y - radius - 20.0), Vector3(2.0 * radius + 40.0, 6.0, 2.0 * radius + 40.0))
