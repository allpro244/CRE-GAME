extends SceneTree
# leaf_count.gd: what the shrubs' shells (bushes.gd) add to a town: how long a block takes, and in a view the triangles and the calls.
#   godot --headless --path DEV --script leaf_count.gd -- PAYLOAD 'NAME:x,y,dist,yaw,tilt,lens,quality' …
func _initialize() -> void: run.call_deferred()
func run() -> void:
	var Bushes = load("res://bushes.gd")
	var PL = load("res://photo_look.gd")
	PL.on = true
	PL.lean = false
	var a := OS.get_cmdline_user_args()
	var world: Node3D = load("res://world.gd").new()
	root.add_child(world)
	await world.build(JSON.parse_string(FileAccess.get_file_as_string(a[0])))
	var mason: Node3D = world.mason
	mason.set_process(false)
	mason.settle()
	var rows := []
	var near := 0
	var shells := 0
	var spent := 0
	for key in mason.blocks:
		var t0 := Time.get_ticks_usec()
		var got: Array = mason.lib.draw(mason.blocks[key].list, 0)
		var t1 := Time.get_ticks_usec()
		var own := 0
		var us := 0
		var faces := 0
		for s in got:
			faces += s.arrays[Mesh.ARRAY_INDEX].size() / 3
			if s.fam != "": continue
			var m := ArrayMesh.new()
			var t2 := Time.get_ticks_usec()
			Bushes.add(m, s.arrays)
			us += Time.get_ticks_usec() - t2
			if m.get_surface_count() > 0: own += m.surface_get_array_index_len(0) / 3
		near += faces
		shells += own
		spent += us
		rows.append([us, own, faces, t1 - t0, mason.blocks[key].list.size(), key])
	rows.sort_custom(func(p, q): return p[0] > q[0])
	print("COUNT %s: %d blocks, %d of them with shells; near level %.2fM triangles, shells %.2fM; the shells take %.1f ms a block on average" % [a[0].get_file(), rows.size(), rows.filter(func(r): return r[1] > 0).size(), near / 1e6, shells / 1e6, spent / 1000.0 / maxf(1.0, rows.size())])
	for r in rows.slice(0, 6): print("COUNT   the slowest: %.1f ms for %d triangles of shells (the library %.1f ms for %d, %d buildings and roofs)" % [r[0] / 1000.0, r[1], r[3] / 1000.0, r[2], r[4]])
	var cam := Camera3D.new()
	root.add_child(cam)
	cam.current = true
	for v in a.slice(1):
		var n: PackedStringArray = v.get_slice(":", 1).split(",")
		var dist := float(n[2])
		var yaw := deg_to_rad(float(n[3]))
		var s := smoothstep(log(4.0), log(700.0), log(dist))
		var pitch: float = clamp(lerp(deg_to_rad(6.0), deg_to_rad(62.0), s) + float(n[4]), deg_to_rad(2.0), deg_to_rad(88.0))
		var focus := Vector3(float(n[0]), lerpf(1.7, 0.0, s), -float(n[1]))
		cam.fov = float(n[5])
		cam.look_at_from_position(focus + Vector3(sin(yaw) * cos(pitch), sin(pitch), cos(yaw) * cos(pitch)) * dist, focus, Vector3.UP)
		await process_frame
		world.finish_quality = n[6]
		mason.requality()
		mason.settle(cam)
		var planes := cam.get_frustum()
		var tri := 0
		var calls := 0
		var all := 0
		for key in mason.blocks:
			var b: Dictionary = mason.blocks[key]
			if b.fine == null: continue
			if cam.global_position.distance_to(b.box.get_center()) > b.fine.visibility_range_end: continue
			var out := false
			for p in planes:
				if range(8).all(func(i): return p.is_point_over(b.box.get_endpoint(i))): out = true
			if out: continue
			for i in b.fine.mesh.get_surface_count():
				var many: int = b.fine.mesh.surface_get_array_index_len(i) / 3
				all += many
				if b.fine.mesh.surface_get_material(i) == Bushes.paint:
					tri += many
					calls += 1
		print("COUNT view %s at %s, eye %s, lens %.2f, fine to %.0f m: shells %.3fM triangles in %d calls (all fine parts %.3fM)" % [v.get_slice(":", 0), n[6], cam.global_position.round(), mason._lens, mason._reach()[2] * mason._lens, tri / 1e6, calls, all / 1e6])
	quit()
