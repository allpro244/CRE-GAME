# Walking on the roofs of a real town (hero.gd, roof_things.gd): is what stands up there solid for the body and the eye,
# and do the feet stand on the roof that is drawn?
#
#   godot --headless --path /tmp/godot-dev --script "$PWD/tools/check-walk-roofs.gd" -- /absolute/payload.json [roofs=24] [seed]
#
# The walker is put down on roofs all over the town and runs about on each for a while, wherever chance takes them. Every
# tenth of a second the body and the way from the head to the eye are held against the faces the roof is drawn with near by.
extends SceneTree

const SECS := 20.0

func _initialize() -> void:
	var clock = load("res://city_clock.gd")
	clock.fixed = true
	if not root.has_node("CityClock"): root.add_child(clock.new())
	run.call_deferred()


func run() -> void:
	var a := OS.get_cmdline_user_args()
	var sc = load("res://shell.tscn").instantiate()
	root.add_child(sc)
	sc.set_process(false)
	sc._apply_city(JSON.parse_string(FileAccess.get_file_as_string(a[0])))
	while sc.life == null: await process_frame
	var want := int(a[1]) if a.size() > 1 else 24
	var rng := RandomNumberGenerator.new()
	rng.seed = int(a[2]) if a.size() > 2 else 5
	sc.set_walking(true)
	var h = sc.hero
	var w = sc.world
	var looks := 0; var inside := 0; var eye_in := 0; var float_m := PackedFloat32Array(); var roofs := 0; var us := 0; var steps := 0; var worst := 0; var stuck := 0
	var bad := {}
	while roofs < want:
		var x: Dictionary = sc.B[rng.randi() % sc.B.size()]
		var bbl := str(x["b"]["bbl"])
		if float(x["y1"]) < 9.0 or x["aabb"].size.x < 9.0 or x["aabb"].size.z < 9.0: continue
		var faces := _faces(w, bbl)
		if faces.is_empty(): continue
		var grid := {}
		for t in range(0, faces.size(), 3):
			var lo: Vector3 = faces[t].min(faces[t + 1]).min(faces[t + 2]); var hi: Vector3 = faces[t].max(faces[t + 1]).max(faces[t + 2])
			for cx in range(floori(lo.x / 2.0), floori(hi.x / 2.0) + 1):
				for cz in range(floori(lo.z / 2.0), floori(hi.z / 2.0) + 1):
					var k := Vector2i(cx, cz)
					if not grid.has(k): grid[k] = PackedInt32Array()
					grid[k].append(t)
		# somewhere on the roof with nothing over it
		var at := Vector3.INF
		for i in 60:
			var q := Vector3(rng.randf_range(x["aabb"].position.x, x["aabb"].end.x), 0, rng.randf_range(x["aabb"].position.z, x["aabb"].end.z))
			if not Geometry2D.is_point_in_polygon(Vector2(q.x, q.z), x["ring"]): continue
			var deck: float = h.roof(x) if h.has_method("roof") else float(x["y1"])
			if _hits(faces, grid, Vector3(q.x, deck + 0.35, q.z), Vector3(q.x, deck + 30.0, q.z), 1.0): continue
			at = Vector3(q.x, deck, q.z)
			break
		if at == Vector3.INF: continue
		roofs += 1
		h.pos = at; h._was = at; h.at = at; h.vel = Vector3.ZERO; h.state = h.GROUND; h.eye.reset()
		if "things" in h: h.things.look(1.0, true)
		sc.yaw = rng.randf_range(-PI, PI); sc.walk_pitch = -0.2
		var came := at
		var here := 0; var here_in := 0
		for f in int(SECS * 60.0):
			if f % 45 == 0:
				sc.yaw = rng.randf_range(-PI, PI) if f % 90 == 0 else sc.yaw + rng.randf_range(-0.6, 0.6)
				h.held = {"W": true}
				if rng.randf() < 0.35: h.held["jump"] = true
			var u := Time.get_ticks_usec()
			h.step(1.0 / 60.0)
			u = Time.get_ticks_usec() - u
			us += u; steps += 1; worst = maxi(worst, u)
			if f % 6 == 0:
				await process_frame
			if f % 6 > 0 or h.pos.y < at.y - 0.6: 
				if h.pos.y < at.y - 3.0:         # (over the edge: back up)
					h.pos = at; h._was = at; h.at = at; h.vel = Vector3.ZERO; h.state = h.GROUND; h.eye.reset()
				continue
			looks += 1; here += 1
			var p: Vector3 = h.pos
			if _hits(faces, grid, p + Vector3(0, 0.75, 0), p + Vector3(0, 1.7, 0), 0.5) or _hits(faces, grid, p + Vector3(-0.12, 0.9, 0), p + Vector3(0.12, 0.9, 0), 0.5) \
					or _hits(faces, grid, p + Vector3(0, 0.9, -0.12), p + Vector3(0, 0.9, 0.12), 0.5):
				inside += 1; here_in += 1
			var head := p + Vector3(0, 1.5, 0)
			if _hits(faces, grid, head, sc.cam.global_position, 0.5): eye_in += 1
			if h.state == h.GROUND:
				var gap := _down(faces, grid, p + Vector3(0, 0.5, 0))
				if gap < 40.0: float_m.append(gap - 0.5)
			came = p
		if here_in > here * 0.05: bad[bbl] = [here_in, here]
	float_m.sort()
	var off := 0
	for g in float_m: off += int(absf(g) > 0.35)
	print("ROOFS %d roofs, %d looks: the body in something %d (%.1f%%), something between the head and the eye %d (%.1f%%)" % [roofs, looks, inside, 100.0 * inside / looks, eye_in, 100.0 * eye_in / looks])
	print("ROOFS feet over the roof drawn: half %.2f m, 90%% %.2f m; more than 0.35 m off in %.1f%% of looks" % [float_m[float_m.size() / 2], float_m[int(float_m.size() * 0.9)], 100.0 * off / float_m.size()])
	print("ROOFS the walker's step %.3f ms a frame, the slowest %.2f ms; the worst roofs %s" % [us / 1000.0 / steps, worst / 1000.0, bad])
	quit()


# the faces a lot's roofs are drawn with close up, over the lowest free roof: the library's and the roof kit's
func _faces(w, bbl: String) -> PackedVector3Array:
	var out := PackedVector3Array()
	var m: Dictionary = w.mason.stands(bbl)
	var list: Array = [m] if not m.is_empty() else w.mason.tops(bbl)
	for s in w.mason.lib.draw(list, 0) if not list.is_empty() else []:
		var v: PackedVector3Array = s["arrays"][Mesh.ARRAY_VERTEX]
		for i in s["arrays"][Mesh.ARRAY_INDEX]: out.append(v[i])
	for k: String in w.prop_cells_of.get(bbl, {}):
		var kind := k.get_slice("|", 0)
		if kind in ["balcony", "balcony_glass", "canopy", "steps", "fire_escape", "fire_escape_low", "entry_garden", "bal_plant", "bal_bike"]: continue
		var own: Array = w.prop_own[kind][k.get_slice("|", 1)]
		for i in own.size():
			if own[i] != bbl: continue
			for part in w.prop_meshes.get(kind, []):
				for v in part[0].get_faces(): out.append(w.prop_xf[kind][k.get_slice("|", 1)][i] * part[1] * v)
	return out


func _hits(faces: PackedVector3Array, grid: Dictionary, a: Vector3, b: Vector3, step: float) -> bool:
	var n := ceili(Vector2(b.x - a.x, b.z - a.z).length() / step) + 1
	var seen := {}
	for i in n + 1:
		var p := a.lerp(b, float(i) / n)
		var k := Vector2i(floori(p.x / 2.0), floori(p.z / 2.0))
		if seen.has(k): continue
		seen[k] = true
		for t in grid.get(k, PackedInt32Array()):
			if Geometry3D.segment_intersects_triangle(a, b, faces[t], faces[t + 1], faces[t + 2]) != null: return true
	return false


func _down(faces: PackedVector3Array, grid: Dictionary, p: Vector3) -> float:
	var best := INF
	for t in grid.get(Vector2i(floori(p.x / 2.0), floori(p.z / 2.0)), PackedInt32Array()):
		var q = Geometry3D.segment_intersects_triangle(p, p + Vector3(0, -40, 0), faces[t], faces[t + 1], faces[t + 2])
		if q != null: best = minf(best, p.y - q.y)
	return best
