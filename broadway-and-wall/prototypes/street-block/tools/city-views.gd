# THE SAME VIEWS OF A CITY, AS THE PLAYER HAS THEM: pictures from the release's renderer with every effect on, for before and
# after. The town is built once and each view is given --settle frames, so the bounced light and the temporal picture are in.
#   xvfb-run -a -s '-screen 0 1920x1080x24' godot --path <dev project> --resolution 1600x900 --script <this file> -- \
#       --city=PAYLOAD.json --out=DIR --views='NAME:x,y,dist,yaw_deg,tilt[,hour[,month[,weather]]];...' [--graphics=max] [--settle=40]
#       [--live=DIR]   stay open: look for DIR/go (a list of views on its first line), read the changed shaders and atmosphere.gd again, shoot, take it away
# Payload metres: x east, y north. Traffic and people are laid by the clock; they are left standing where they are.
extends SceneTree

var s
var arg := {}

func _initialize() -> void: run.call_deferred()

func wait(n: int) -> void:
	for i in n: await process_frame

func shoot(views: String) -> void:
	for v in views.split(";", false):
		var name := v.get_slice(":", 0)
		var n := v.get_slice(":", 1).split(",")
		s.fly_t = 1.0      # (the flight a town opens with is over)
		s.focus = Vector3(float(n[0]), 0, -float(n[1]))
		s.dist = float(n[2])
		s.yaw = deg_to_rad(float(n[3]))
		s.pitch_off = float(n[4])
		# (as the page sends a month's weather: most are "clear")
		var sky: String = n[7] if n.size() > 7 else "clear"
		var month := int(n[6]) if n.size() > 6 else 6
		var falls := 0.5 if sky in ["rain", "snow"] else 0.0
		s.atmo.set_sky({"month": month, "weather": sky, "precipitation": falls, "overcast": 0.53 if falls > 0.0 else (0.16 if sky == "overcast" else 0.0), "snow": 0.6 if sky == "snow" else 0.0})
		s.atmo.set_time_of_day(float(n[5]) if n.size() > 5 else 16.5)
		RenderingServer.render_loop_enabled = false
		await wait(6)
		s.world.rebuild_due_cells(false)
		s.world.mason.settle(s.cam)
		s.world.streets.settle()
		await wait(40)
		RenderingServer.render_loop_enabled = true
		var t := Time.get_ticks_msec()
		for i in int(arg.get("settle", 40)):
			# The eye's step is its speed times the frame's own seconds. At the game's speed a frame of 4 s here overshoots, and the
			# exposure jumps from one of its limits to the other each frame. Half the way a frame settles it.
			if s.cam.attributes: s.cam.attributes.auto_exposure_speed = 0.5 / maxf(root.get_process_delta_time(), 0.001)
			await process_frame
		await RenderingServer.frame_post_draw
		s.get_viewport().get_texture().get_image().save_png("%s/%s.png" % [arg.out, name])
		print("VIEW %s: %d calls, %.2fM triangles, video %d MB (textures %d); eye %s; %d s" % [name,
			RenderingServer.get_rendering_info(RenderingServer.RENDERING_INFO_TOTAL_DRAW_CALLS_IN_FRAME),
			RenderingServer.get_rendering_info(RenderingServer.RENDERING_INFO_TOTAL_PRIMITIVES_IN_FRAME) / 1e6,
			RenderingServer.get_rendering_info(RenderingServer.RENDERING_INFO_VIDEO_MEM_USED) >> 20,
			RenderingServer.get_rendering_info(RenderingServer.RENDERING_INFO_TEXTURE_MEM_USED) >> 20, s.cam.global_position, (Time.get_ticks_msec() - t) / 1000])

func run() -> void:
	for a in OS.get_cmdline_user_args():
		var kv := a.split("=", true, 1)
		arg[kv[0].trim_prefix("--")] = kv[1] if kv.size() > 1 else "1"
	s = load("res://shell.tscn").instantiate()
	root.add_child(s)
	await wait(2)
	RenderingServer.render_loop_enabled = false
	await s._apply_city(JSON.parse_string(FileAccess.get_file_as_string(arg.city)))
	s.apply_graphics(arg.get("graphics", "max"))
	s.status.visible = false
	s.names_on = false
	while not s.world.streets._vac_queue.is_empty(): s.world.streets._dress_vacant_some()
	s.world.streets.settle()
	s.life.signs.work(0)
	await wait(3)
	s.life.flow.process_mode = Node.PROCESS_MODE_DISABLED
	s.life.people.process_mode = Node.PROCESS_MODE_DISABLED
	if arg.has("views"): await shoot(arg.views)
	while arg.has("live"):
		OS.delay_msec(200)
		await process_frame
		var go: String = arg.live + "/go"
		if not FileAccess.file_exists(go): continue
		var line := FileAccess.get_file_as_string(go).get_slice("\n", 0)
		DirAccess.remove_absolute(go)
		if line == "quit": break
		if line.contains("|"):      # (30|views: with that many frames)
			arg.settle = line.get_slice("|", 0)
			line = line.get_slice("|", 1)
		for f in DirAccess.get_files_at("res://"):
			if f.ends_with(".gdshader"):
				var sh: Shader = load("res://" + f)
				var code := FileAccess.get_file_as_string("res://" + f)
				if sh.code != code: sh.code = code
		var gd: GDScript = s.atmo.get_script()
		gd.source_code = FileAccess.get_file_as_string("res://atmosphere.gd")
		gd.reload(true)
		s.atmo._grade_key = Vector3(-1, -1, -1)
		s.apply_graphics(arg.get("graphics", "max"))
		await shoot(line)
		FileAccess.open(arg.live + "/done", FileAccess.WRITE).store_string("ok")
	quit()
