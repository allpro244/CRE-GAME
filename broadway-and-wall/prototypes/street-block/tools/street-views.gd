# Pictures of a town from exact places, many out of one start: the game itself, without its labels.
#   xvfb-run -a godot --path <dev project> --rendering-method forward_plus --resolution 2560x1440 --script "$PWD/tools/street-views.gd" -- --city=PAYLOAD.json --out=DIR
#       --views="NAME:x,y,height,look_x,look_y,look_height;NAME:@cafeset,2,4.5,1.7,30;NAME:=x,y,dist,yaw_deg" [--times=13,18.5,13:rain:10,13:snow:1 (hour:weather:month)] [--graphics=max] [--frames=6] [--month=7]  [--dyn=ITEMS.json]
# @KIND,n,far,height,turn: the n-th of a street prop (streets.gd xf), seen from `far` metres at eye height, `turn` degrees round it. =...: the game's own camera.
extends SceneTree

func _initialize() -> void: run.call_deferred()

func sky(s, weather: String, month: int) -> void:
	var falls := weather in ["rain", "snow"]
	s.atmo.set_sky({"t": "sky", "month": month, "weather": weather, "precipitation": 0.6 if falls else 0.0, "overcast": 0.0 if weather == "clear" else 0.8, "snow": 0.8 if weather == "snow" else 0.0})

func run() -> void:
	var arg := {"times": "13", "graphics": "max", "frames": "6", "out": "."}
	for a in OS.get_cmdline_user_args():
		var kv := a.trim_prefix("--").split("=", true, 1)
		arg[kv[0]] = kv[1] if kv.size() > 1 else "1"
	DirAccess.make_dir_recursive_absolute(arg.out)
	var s = load("res://shell.tscn").instantiate()
	root.add_child(s)
	s.set_process(false)
	s.status.visible = false
	RenderingServer.render_loop_enabled = false
	await s._apply_city(JSON.parse_string(FileAccess.get_file_as_string(arg.city)))
	if arg.has("month"): sky(s, "clear", int(arg.month))
	s.apply_graphics(arg.graphics)
	if arg.has("dyn"): s._on_ipc(JSON.stringify({"t": "dyn", "items": JSON.parse_string(FileAccess.get_file_as_string(arg.dyn))}))
	for l in s.district_labels + s.near_labels + s.badges + s.place_labels + s.civic_labels: l.visible = false
	s.life.signs.work(0)
	s.world.rebuild_due_cells(false)
	while not s.world.streets._vac_queue.is_empty(): s.world.streets._dress_vacant_some()
	for time: String in arg.times.split(","):
		if ":" in time: sky(s, time.get_slice(":", 1), int(time.get_slice(":", 2)))
		s.atmo.set_time_of_day(float(time))
		for v: String in arg.views.split(";"):
			var name := v.get_slice(":", 0)
			var at := v.get_slice(":", 1)
			if at.begins_with("="):
				var n := at.substr(1).split_floats(",")
				s.focus = Vector3(n[0], 0, -n[1]); s.dist = n[2]; s.yaw = deg_to_rad(n[3])
				s._place_map_camera()
			else:
				var eye: Vector3; var to: Vector3
				if at.begins_with("@"):
					var p := at.substr(1).split(",")
					var all := []
					for cell in s.world.streets.xf.get(p[0], {}): all.append_array(s.world.streets.xf[p[0]][cell])
					if all.is_empty():
						print("VIEW %s: no %s here" % [name, p[0]])
						continue
					var x: Transform3D = all[int(p[1]) % all.size()][0]
					to = x.origin + Vector3.UP * 0.9
					eye = x.origin + x.basis.orthonormalized() * Vector3(0, 0, float(p[2])).rotated(Vector3.UP, deg_to_rad(float(p[4]) if p.size() > 4 else 0.0)) + Vector3.UP * float(p[3])
					print("VIEW %s: %s at %.0f, %.0f" % [name, p[0], x.origin.x, -x.origin.z])
				else:
					var n := at.split_floats(",")
					eye = Vector3(n[0], n[2], -n[1]); to = Vector3(n[3], n[5], -n[4])
				s.cam.fov = 60.0
				s.cam.look_at_from_position(eye, to, Vector3.UP)
				s._set_map_lighting_range(eye.distance_to(to))
			s.world.mason.settle(s.cam)
			s.world.streets.settle()
			RenderingServer.render_loop_enabled = false
			for i in 30: await process_frame
			RenderingServer.render_loop_enabled = true
			for i in int(arg.frames): await process_frame
			await RenderingServer.frame_post_draw
			root.get_texture().get_image().save_png("%s/%s_%s.png" % [arg.out, name, time.replace(":", "-")])
			print("SAVED %s_%s at %d s" % [name, time, Time.get_ticks_msec() / 1000])
	quit()
