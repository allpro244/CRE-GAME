# The honest car counter: does any car appear, vanish or jump on the screen?
#
#   godot --headless --path /tmp/godot-dev --script "$PWD/tools/check-cars.gd" --fixed-fps 30 -- \
#     --cars-city=/absolute/payload.json [--cars-runs=street,play,far] [--cars-moves=still,pan,zoom,orbit,month]
#     [--cars-secs=8] [--cars-at=x,y] [--cars-out=DIR] (pictures: with a display, not --headless)
#     [--cars-max=0] (exit 1 if a run counts more)
#
# It drives the shell's own map camera and asks life for every car the camera draws, wherever it is
# (life's cars_drawn). A car counts only while it is on the screen in BOTH frames, at least MIN_PX long
# on a 1920 px wide picture. Buildings in the way are not taken into account, so it counts a car hidden
# behind a tower as in view: too strict, never too kind.
#   appear / vanish   its drawn share crosses half from one frame to the next while on the screen
#   sudden            how many of those went from nothing to (almost) whole, or back, in ONE frame
#   jump              the same car moved further than MAX_MS allows
#   changed           the same car became another model
extends SceneTree

const MIN_PX := 2.0
const MAX_MS := 25.0
const CAR_LEN := 4.6
const RUNS := {"street": 14.0, "play150": 150.0, "play400": 400.0, "far": 1600.0}

func _initialize() -> void:
	run.call_deferred()


func run() -> void:
	var args := {}
	for a in OS.get_cmdline_user_args():
		var kv := a.split("=", true, 1)
		args[kv[0]] = kv[1] if kv.size() == 2 else ""
	var scene = load("res://shell.tscn").instantiate()
	root.add_child(scene)
	scene.set_process(false)
	scene.status.visible = false
	var payload = JSON.parse_string(FileAccess.get_file_as_string(args["--cars-city"]))
	scene._apply_city(payload)
	if args.has("--graphics"):
		scene.apply_graphics(args["--graphics"])
	for l in scene.district_labels + scene.near_labels + scene.badges + scene.place_labels + scene.civic_labels:
		l.visible = false
	scene.world.rebuild_due_cells(false)
	var life = scene.life
	var cam: Camera3D = scene.cam
	# the middle of the busiest wide street near the town's centre, or where asked
	var at := Vector2.ZERO
	if args.has("--cars-at"):
		var v: PackedStringArray = args["--cars-at"].split(",")
		at = Vector2(float(v[0]), float(v[1]))
	var secs := float(args.get("--cars-secs", "8"))
	var shots: String = args.get("--cars-out", "")
	var every := int(args.get("--cars-every", "10"))
	if shots != "":
		DirAccess.make_dir_recursive_absolute(shots)
	var worst := 0
	var t := 0.0
	print("CARS %-8s %-6s %6s %7s %7s %7s %7s %6s %8s" % ["height", "move", "seen", "appear", "vanish", "sudden", "jump", "model", "a minute"])
	for rn: String in args.get("--cars-runs", "street,play150,play400,far").split(","):
		for mv: String in args.get("--cars-moves", "still,pan,zoom,orbit,month").split(","):
			var d0: float = RUNS[rn]
			var was := {}
			var tot := {"seen": 0, "appear": 0, "vanish": 0, "sudden": 0, "jump": 0, "model": 0}
			life.set_market({"busy": 1.0})
			var frames := int(secs * 30.0)
			var cam0 := Transform3D()
			var seen_ids := {}
			for f in frames + 6:               # (six frames for everything to settle after the jump here)
				var u := maxf(0.0, f - 5.0) / 30.0
				scene.dist = d0
				scene.yaw = 0.6
				scene.focus = Vector3(at.x, 0, -at.y)
				match mv:
					"pan": scene.focus += Vector3(cos(0.5), 0, sin(0.5)) * u * maxf(12.0, d0 * 0.35)
					"zoom": scene.dist = d0 * pow(2.0, sin(u * TAU / secs))
					"orbit": scene.yaw += u * 0.5
					"month":
						if f == 5 + frames / 2: life.set_market({"busy": 0.8})
				scene._place_map_camera()
				await process_frame
				t += 1.0 / 30.0
				var now := {}
				for c in life.cars_drawn(cam, t):
					now[c[0]] = c
				if f > 5:
					_compare(was, now, cam0, cam, tot, seen_ids)
				was = now
				cam0 = cam.global_transform
				if shots != "" and f > 5 and f % every == 0:
					await RenderingServer.frame_post_draw
					root.get_texture().get_image().save_png("%s/%s_%s_%03d.png" % [shots, rn, mv, f])
			tot["seen"] = seen_ids.size()
			var bad: int = tot["appear"] + tot["vanish"] + tot["jump"] + tot["model"]
			worst = maxi(worst, bad)
			print("CARS %-8s %-6s %6d %7d %7d %7d %7d %6d %8.0f" % [rn, mv, tot["seen"], tot["appear"], tot["vanish"], tot["sudden"], tot["jump"], tot["model"], bad * 60.0 / secs])
	if "pops" in life.traffic:
		print("CARS traffic.gd's own count of cars taken off on the screen: %d" % life.traffic.pops)
	if args.has("--cars-max") and worst > int(args["--cars-max"]):
		print("CARS FAIL: a run counted %d" % worst)
		quit(1)
		return
	quit()


func _in_view(p: Vector2, xf: Transform3D, cam: Camera3D) -> bool:
	# (by hand, so the last frame's camera can be asked too; the width is kept, 16:9)
	var q := xf.affine_inverse() * Vector3(p.x, 1.0, -p.y)
	if q.z > -0.5:
		return false
	var hx := tan(deg_to_rad(cam.fov) * 0.5)
	if absf(q.x) > -q.z * hx or absf(q.y) > -q.z * hx * 9.0 / 16.0:
		return false
	return CAR_LEN / (2.0 * -q.z * hx) * 1920.0 >= MIN_PX


func _compare(was: Dictionary, now: Dictionary, cam0: Transform3D, cam: Camera3D, tot: Dictionary, ids: Dictionary) -> void:
	var cam1 := cam.global_transform
	var all := now.duplicate()
	all.merge(was)
	for id in all:
		var p: Vector2 = all[id][1]
		if not (_in_view(p, cam0, cam) and _in_view(p, cam1, cam)):
			continue
		ids[id] = true
		var a: float = was[id][2] if was.has(id) else 0.0
		var b: float = now[id][2] if now.has(id) else 0.0
		if a > 0.0 and b > 0.0:
			if was[id][1].distance_to(now[id][1]) > MAX_MS / 30.0:
				tot["jump"] += 1
			if was[id][3] != now[id][3]:
				tot["model"] += 1
		if (a < 0.5) != (b < 0.5):
			tot["appear" if b > a else "vanish"] += 1
			if absf(a - b) > 0.8:
				tot["sudden"] += 1
