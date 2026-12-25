# The honest car counter: does any car appear, vanish or jump on the screen?
#
#   godot --headless --path /tmp/godot-dev --script "$PWD/tools/check-cars.gd" --fixed-fps 30 -- \
#     --cars-city=/absolute/payload.json [--cars-runs=street,play,far] [--cars-moves=still,pan,zoom,orbit,month]
#     [--cars-secs=8] [--cars-at=x,y] [--cars-out=DIR [--cars-every=10]] (pictures, and where each car should be in them: with a display, not --headless)
#     [--cars-max=0] (exit 1 if a run counts more) [--cars-overlap] (and do any two bodies meet?) [--cars-list] (where, and which)
#     [--cars-off-limits] (does any car's body cross a median or a pedestrian plaza, or stand parked on one? exit 1 at more than OFF_LIMITS places:
#     a tight corner is cut by a hand's breadth here and there)
#
# It drives the shell's own map camera and asks life for every car the camera draws, wherever it is
# (life's cars_drawn). A car counts only while it is on the screen in BOTH frames, at least MIN_PX long
# (as drawn, so a car shrunk to less has gone) on a 1920 px wide picture. Buildings in the way are not taken into account, so it counts a car hidden
# behind a tower as in view: too strict, never too kind.
#   appear / vanish   its drawn share crosses half from one frame to the next while on the screen
#   sudden            how many of those went from nothing to (almost) whole, or back, in ONE frame
#   jump              the same car moved further than MAX_MS allows
#   model             the same car became another model
#   in view, inside   how many cars are on the screen, and how many of them are inside another (a frame)
# Always with --fixed-fps.
extends SceneTree

const MIN_PX := 2.0
const MAX_MS := 25.0
const CAR_LEN := 4.6
const OFF_LIMITS := 8
const GRAZE := 0.1          # metres: a body over a median's kerb by less is a mirror's width, not a car on it
const RUNS := {"street": 14.0, "play150": 150.0, "play400": 400.0, "far": 1600.0}

func _initialize() -> void:
	var clock = load("res://city_clock.gd")
	clock.fixed = true
	if not root.has_node("CityClock"):   # (the project's autoload; a second one would run the clock at twice its pace)
		root.add_child(clock.new())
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
	print("CARS %-8s %-6s %6s %7s %7s %7s %7s %6s %8s %8s %7s" % ["height", "move", "seen", "appear", "vanish", "sudden", "jump", "model", "a minute", "in view", "inside"])
	for rn: String in args.get("--cars-runs", "street,play150,play400,far").split(","):
		for mv: String in args.get("--cars-moves", "still,pan,zoom,orbit,month").split(","):
			var d0: float = RUNS[rn]
			var was := {}
			var tot := {"seen": 0, "appear": 0, "vanish": 0, "sudden": 0, "jump": 0, "model": 0, "out": 0, "inside": 0}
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
					var name := "%s/%s_%s_%03d" % [shots, rn, mv, f]
					root.get_texture().get_image().save_png(name + ".png")
					# and where the count has each car in that picture (is the one drawn there?)
					var at2 := []
					for c in now.values():
						if _in_view(c[1], cam.global_transform, cam):
							var px := cam.unproject_position(Vector3(c[1].x, 0.8, -c[1].y))
							at2.append([c[0], c[3], int(px.x), int(px.y), snappedf(cam.global_position.distance_to(Vector3(c[1].x, 0.8, -c[1].y)), 0.1)])
					FileAccess.open(name + ".json", FileAccess.WRITE).store_string(JSON.stringify(at2))
			tot["seen"] = seen_ids.size()
			var bad: int = tot["appear"] + tot["vanish"] + tot["jump"] + tot["model"]
			worst = maxi(worst, bad)
			print("CARS %-8s %-6s %6d %7d %7d %7d %7d %6d %8.0f %8.0f %7.1f" % [rn, mv, tot["seen"], tot["appear"], tot["vanish"], tot["sudden"], tot["jump"], tot["model"], bad * 60.0 / secs, float(tot["out"]) / frames, float(tot["inside"]) / frames])
	if args.has("--cars-overlap"):
		_overlaps(life.flow, life.traffic)
	if args.has("--cars-off-limits") and _off_limits(life.flow, scene.world.streets) > OFF_LIMITS:
		quit(1)
		return
	if args.has("--cars-max") and worst > int(args["--cars-max"]):
		print("CARS FAIL: a run counted %d" % worst)
		quit(1)
		return
	quit()


# Do any two cars' bodies meet, anywhere in the town? The laps repeat with the lamps, so one cycle, half a second
# at a time, is every moment there will ever be.
static func _overlaps(flow, traffic) -> void:
	var half := [2.42, 2.3, 2.5, 2.7, 3.7, 6.0, 3.7, 0.9, 2.05]      # flow.MODELS' half lengths and widths
	var wide := [0.93, 0.93, 0.93, 1.0, 1.2, 1.25, 1.2, 0.3, 0.93]
	var clock = load("res://city_clock.gd")
	var was: float = clock.t
	var secs := 0
	var at := {}                         # 20 m place -> {the two models, whether one stands, and their slots: half seconds}
	for half_s in 120:
		clock.t = half_s * 0.5
		var grid := {}
		for c in flow.total:
			var q: Array = flow.place(c)
			var m: int = flow._kind(c)
			var me := [q[0], q[1], half[m], wide[m], c, q[2]]
			var k := Vector2i(floori(q[0].x / 14.0), floori(q[0].y / 14.0))
			for dx in [-1, 0, 1]:
				for dy in [-1, 0, 1]:
					for b in grid.get(k + Vector2i(dx, dy), []):
						if (b[0] - q[0]).length_squared() < 170.0 and traffic._sat(me, b):
							secs += 1
							var spot := Vector2i(q[0] / 20.0)
							if not at.has(spot):
								at[spot] = {}
							var what := "%s %s %s (slots %d %d)" % [flow.MODELS[m], "stands by" if q[2] < 0.3 or b[5] < 0.3 else "drives by", flow.MODELS[flow._kind(b[4])], flow.car_slot[c], flow.car_slot[b[4]]]
							at[spot][what] = at[spot].get(what, 0) + 1
			if not grid.has(k):
				grid[k] = []
			grid[k].append(me)
	clock.t = was
	print("CARS overlaps: %d cars laid out; %.2f pairs touching at any moment, at %d places in the town" % [flow.total, secs / 120.0, at.size()])
	if OS.get_cmdline_user_args().has("--cars-list"):
		for spot in at:
			print("CARS meet near payload %s: %s" % [spot * 20, at[spot]])


# Every car, driving at each half second of the cycle and parked, against the medians and plazas streets.gd drew.
static func _off_limits(flow, st) -> int:
	var half := [2.42, 2.3, 2.5, 2.7, 3.7, 6.0, 3.7, 0.9, 2.05]
	var wide := [0.93, 0.93, 0.93, 1.0, 1.2, 1.25, 1.2, 0.3, 0.93]
	var by := {}
	for m in st.medians:
		var n := ceili(m[0].distance_to(m[1]) / 15.0) + 1
		for k in n + 1:
			var c := Vector2i((m[0].lerp(m[1], float(k) / n) / 30.0).floor())
			if not by.has(c): by[c] = {}
			by[c][m] = true
	var spots := {}
	var seen := 0
	var test := func(what: String, p: Vector2, d: Vector2, hl: float, hw: float) -> void:
		var bad := ""
		for e: float in [-1.0, -0.5, 0.0, 0.5, 1.0]:
			for s: float in [-1.0, 1.0]:
				var q := p + d * hl * e + d.orthogonal() * (hw - GRAZE) * s
				if st.plan.in_plaza(q): bad = "plaza"
		var c := Vector2i((p / 30.0).floor())
		for x in 3:
			for y in 3:
				for m in by.get(c + Vector2i(x - 1, y - 1), {}):
					var near := Geometry2D.get_closest_points_between_segments(p - d * hl, p + d * hl, m[0], m[1])
					if near[0].distance_to(near[1]) < m[2] + hw - GRAZE: bad = "median"
		if bad != "":
			var k := "%s on a %s near %s" % [what, bad, (p / 10.0).round() * 10.0]
			spots[k] = spots.get(k, 0) + 1
	var clock = load("res://city_clock.gd")
	var was: float = clock.t
	for half_s in 120:
		clock.t = half_s * 0.5
		for c in flow.total:
			var q: Array = flow.place(c)
			var m: int = flow._kind(c)
			seen += 1
			test.call(flow.MODELS[m], q[0], q[1], half[m], wide[m])
	clock.t = was
	for kind in ["car_sedan", "car_suv", "car_van", "car_taxi"]:
		for cell in st.xf.get(kind, {}):
			for it in st.xf[kind][cell]:
				var x: Transform3D = it[0]
				var d := -x.basis.z.normalized()
				test.call("parked " + kind, Vector2(x.origin.x, -x.origin.z), Vector2(d.x, -d.z), 2.4, 0.93)
	print("CARS off limits: %d looks at %d cars, %d medians, %d plazas; %d places" % [seen, flow.total, st.medians.size(), st.plan.plazas.size(), spots.size()])
	for k in spots.keys().slice(0, 40): print("CARS   ", k, " x", spots[k])
	return spots.size()


func _in_view(p: Vector2, xf: Transform3D, cam: Camera3D, share := 1.0) -> bool:
	# (by hand, so the last frame's camera can be asked too; the width is kept, 16:9)
	var q := xf.affine_inverse() * Vector3(p.x, 1.0, -p.y)
	if q.z > -0.5:
		return false
	var hx := tan(deg_to_rad(cam.fov) * 0.5)
	if absf(q.x) > -q.z * hx or absf(q.y) > -q.z * hx * 9.0 / 16.0:
		return false
	return CAR_LEN * share / (2.0 * -q.z * hx) * 1920.0 >= MIN_PX


func _compare(was: Dictionary, now: Dictionary, cam0: Transform3D, cam: Camera3D, tot: Dictionary, ids: Dictionary) -> void:
	var cam1 := cam.global_transform
	# how many are in view, and how many of them stand inside another car (middles under 2 m apart)
	var grid := {}
	for id in now:
		var q: Vector2 = now[id][1]
		if now[id][2] < 0.5 or not _in_view(q, cam1, cam):
			continue
		tot["out"] += 1
		var c := Vector2i(floori(q.x / 2.0), floori(q.y / 2.0))
		for dx in [-1, 0, 1]:
			for dy in [-1, 0, 1]:
				for r: Vector2 in grid.get(c + Vector2i(dx, dy), []):
					if r.distance_to(q) < 2.0:
						tot["inside"] += 1
		if not grid.has(c):
			grid[c] = []
		grid[c].append(q)
	var all := now.duplicate()
	all.merge(was)
	for id in all:
		var p: Vector2 = all[id][1]
		var a: float = was[id][2] if was.has(id) else 0.0
		var b: float = now[id][2] if now.has(id) else 0.0
		if not (_in_view(p, cam0, cam, maxf(a, b)) and _in_view(p, cam1, cam, maxf(a, b))):
			continue
		ids[id] = true
		if a > 0.0 and b > 0.0:
			if was[id][1].distance_to(now[id][1]) > MAX_MS / 30.0:
				tot["jump"] += 1
			if was[id][3] != now[id][3]:
				tot["model"] += 1
		if (a < 0.5) != (b < 0.5):
			tot["appear" if b > a else "vanish"] += 1
			if absf(a - b) > 0.8:
				tot["sudden"] += 1
