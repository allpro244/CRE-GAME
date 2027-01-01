# Life (step 5 of GODOT_CITY_PLAN.md): traffic, people and signs (no sale or lease banners: owner, 2026-12-15).
# shell.gd adds one of these under the world after it is built, and hands it the
# page's {t:"signs"} messages. Everything here follows the camera:
# the point it looks at on the ground and its height decide what is out.
extends Node3D
const CLOCK := preload("res://city_clock.gd")

var traffic: Node3D               # the street network (traffic.gd)
var flow: Node3D                  # the cars on it (flow.gd)
var lot_c: Dictionary = {}           # bbl -> lot centre (payload frame), for job sites
var people: Node3D
var signs: Node3D
var busy := 1.0


func build(P: Dictionary) -> void:
	# the weather's globals (city_wet, city_snow): atmosphere.gd registers them; the same
	# guard here in case life runs without it. (Never read them back with
	# global_shader_parameter_get*: editor-only, and it stalled software rendering.)
	if not Engine.has_meta("city_globals"):
		Engine.set_meta("city_globals", true)
		for g in ["city_wet", "city_snow", "city_season"]:
			RenderingServer.global_shader_parameter_add(g, RenderingServer.GLOBAL_VAR_TYPE_FLOAT, 0.0)
	if OS.get_environment("LIFE_WET") != "":
		RenderingServer.global_shader_parameter_set("city_wet", float(OS.get_environment("LIFE_WET")))   # pictures of the rain
	var w = get_parent()
	var rest := func(what: String): if w != null and w.has_method("breathe"): await w.breathe(what)
	var t0 := Time.get_ticks_msec()
	var tl := []
	for p in P["parcels"]:
		var r: Array = p["ring"]
		var c := Vector2.ZERO
		for q in r: c += Vector2(q[0], q[1])
		lot_c[str(p["bbl"])] = c / maxf(1.0, r.size())
	if not CLOCK.running:
		add_child(CLOCK.new())   # (a tool's own scene, without the project's autoloads)
	tl.append("lots %d" % (Time.get_ticks_msec() - t0))
	await rest.call("lots"); t0 = Time.get_ticks_msec()
	if OS.get_environment("LIFE_OFF") != "":
		visible = false   # debugging: the city without its life
		process_mode = Node.PROCESS_MODE_DISABLED
	# (the streets were joined up when the ground was laid: street_plan.gd)
	var st = get_parent().streets if get_parent() != null and "streets" in get_parent() else null
	traffic = st.plan.take_network() if st != null and st.plan != null else null
	if traffic == null:
		traffic = preload("res://traffic.gd").new()
	add_child(traffic)
	traffic.build(P)
	tl.append("streets %d" % (Time.get_ticks_msec() - t0))
	await rest.call("traffic"); t0 = Time.get_ticks_msec()
	flow = preload("res://flow.gd").new()
	add_child(flow)
	flow.build(P, traffic, CARS)
	tl.append("flow %d" % (Time.get_ticks_msec() - t0))
	await rest.call("flow"); t0 = Time.get_ticks_msec()
	people = preload("res://people.gd").new()
	add_child(people)
	people.build(P)
	# benches and bus shelters to sit and wait at (streets.gd's furniture, if it is built)
	if w != null and "streets" in w and w.streets != null and "xf" in w.streets:
		people.set_seats(w.streets.xf)
		people.set_obstacles(w.streets)
	tl.append("people %d" % (Time.get_ticks_msec() - t0))
	await rest.call("people"); t0 = Time.get_ticks_msec()
	signs = preload("res://signs.gd").new()
	add_child(signs)
	signs.build(P)
	signs.doors_changed.connect(people.change_doors)
	tl.append("signs %d" % (Time.get_ticks_msec() - t0))
	# measuring: LIFE_HIDE=people,flow hides those (traffic: the cars' old name)
	for part in OS.get_environment("LIFE_HIDE").split(",", false):
		var nd = {"people": people, "traffic": flow, "flow": flow, "signs": signs}.get(part)
		if nd:
			nd.visible = false
			nd.process_mode = Node.PROCESS_MODE_DISABLED
	print("LIFE built (ms): ", ", ".join(tl))


# the whole town's signs at once (a town begins); the doors people go in at follow them (signs.doors_changed)
func set_signs(items: Array) -> void:
	var t0 := Time.get_ticks_msec()
	signs.set_signs(items)
	print("LIFE signs and doors set in %d ms" % [Time.get_ticks_msec() - t0])


# a month's changes: worked through over the next frames (_process)
const SIGNS_US := 2000
func change_signs(items: Array, drop: Array) -> void:
	signs.change_signs(items, drop)


# the game's dyn items (dynItems.ts): job sites still working send mixers down their streets
func set_dyn(items: Array) -> void:
	var cs := []
	for it in items:
		if bool(it.get("cons", false)) and not bool(it.get("stopped", false)) and lot_c.has(str(it["bbl"])):
			cs.append(lot_c[str(it["bbl"])])
	flow.set_sites(cs)


# how many are out: the market (the game has no night: owner, 2026-12-15)
# (CARS: the share of the town's cars out at all, owner 2026-12-16: "way too much", 70% fewer)
const CARS := 0.3
func _density() -> void:
	var d := busy * CARS
	flow.set_density(d)


# lifeItems.ts marketItem: busy = share of the labour force at work against the norm
func set_market(m: Dictionary) -> void:
	busy = clampf(float(m.get("busy", 1.0)), 0.5, 1.2)
	people.busy = busy
	_density()


# every car the camera draws now (tools/check-cars.gd)
func cars_drawn(cam: Camera3D, t: float) -> Array:
	return flow.cars_drawn(cam, t)


var prof := OS.get_environment("LIFE_PROF") != ""
var warp := float(OS.get_environment("LIFE_WARP")) if OS.get_environment("LIFE_WARP") != "" else 0.0
var prof_us := [0, 0, 0]
var prof_n := 0


const LongFrames := preload("res://long_frames.gd")

func _process(delta: float) -> void:
	var t := Time.get_ticks_usec()
	_frame_work(delta)
	LongFrames.add("signs and doors", t)


func _frame_work(delta: float) -> void:
	if prof:
		prof_n += 1
		print("LIFE_FRAME %d %d ms" % [prof_n, int(delta * 1000.0)])
		if prof_n % 30 == 0:
			print("LIFE_CROWD live %d, buckets %s, radius %d" % [people.live, str(people.cnt), people.radius])
			print("LIFE_PROF cars %d us, people %d us, life %d us a frame (cars %d, people %d)" % [prof_us[0] / 30, prof_us[1] / 30, prof_us[2] / 30, flow.total, people.live])
			prof_us = [0, 0, 0]
	var t0 := Time.get_ticks_usec()
	var cam := get_viewport().get_camera_3d()
	if cam == null:
		return
	var o := cam.global_position
	var d := -cam.global_basis.z
	var focus := o
	if d.y < -0.05:
		focus = o + d * minf(o.y / -d.y, 1500.0)
	focus.y = 0.0
	var h := maxf(o.y, 1.0)
	if prof:
		prof_us[0] += flow.spent_us      # (flow follows the camera by itself)
		flow.spent_us = 0
	people.eye = o
	# at street level the crowd's circle sits ahead of the walker, where they look
	var pc := focus.lerp(Vector3(o.x, 0, o.z), 0.4)
	var fwd := Vector3(d.x, 0, d.z)
	if h < 40.0 and fwd.length() > 0.1:
		pc = Vector3(o.x, 0, o.z) + fwd.normalized() * 35.0
	# (somebody drives: round the car and the way it goes, whichever way they look)
	people.set_view(people.ahead if people.wide else pc, h)
	if OS.get_environment("LIFE_SIGDBG") != "":
		var w = get_parent()
		var sx: Dictionary = w.streets.xf.get("signal", {})
		for k in sx:
			for it in sx[k]:
				print("SIGNAL ", it[0].origin.x, " ", -it[0].origin.z)
		print("SIGNALS cells ", sx.size(), " kinds ", w.streets.xf.keys())
		get_tree().quit()
	if warp > 0.0:
		# pictures: run the people on for a while before the first frame (LIFE_WARP=seconds)
		var pin := 0
		var pst := {}
		var pus := 0
		var ppair := 0
		var pn := 0
		for k in int(warp / 0.1):
			var tp := Time.get_ticks_usec()
			people._step(0.1)
			pus += Time.get_ticks_usec() - tp
			if OS.get_environment("LIFE_PCHECK") != "" and k % 10 == 0:
				var r: Array = people.check()
				pin += r[0]; ppair += r[1]; pn += r[2]
				var st: Dictionary = people.stats()
				for kk in st:
					pst[kk] = pst.get(kk, 0) + st[kk]
		if OS.get_environment("LIFE_PCHECK") != "":
			print("LIFE_PCHECK over %.0f s: %d person-seconds inside street furniture, %d pairs of people closer than 0.4 m (but a group's own) (of %d person-seconds); people step %.2f ms" % [warp, pin, ppair, pn, pus / 1000.0 / maxf(1.0, warp / 0.1)])
			print("LIFE_PCHECK near the eye (person-seconds): ", pst)
			get_tree().quit()
		warp = 0.0
	if not LongFrames.landing("signs") and LongFrames.turn(0, not get_parent().cells_due.is_empty()): signs.work(SIGNS_US)
	signs.update_view(o, delta)
	if prof:
		prof_us[2] += Time.get_ticks_usec() - t0
