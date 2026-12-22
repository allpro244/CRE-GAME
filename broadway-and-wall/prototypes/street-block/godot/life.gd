# Life (step 5 of GODOT_CITY_PLAN.md): traffic, people and signs (no sale or lease banners: owner, 2026-12-15).
# shell.gd adds one of these under the world after it is built, and hands it the
# page's {t:"signs"} messages. Everything here follows the camera:
# the point it looks at on the ground and its height decide what is out.
extends Node3D

var traffic: Node3D
var flow: Node3D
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
	var t0 := Time.get_ticks_msec()
	var tl := []
	for p in P["parcels"]:
		var r: Array = p["ring"]
		var c := Vector2.ZERO
		for q in r: c += Vector2(q[0], q[1])
		lot_c[str(p["bbl"])] = c / maxf(1.0, r.size())
	flow = preload("res://flow.gd").new()
	add_child(flow)
	tl.append("lots %d" % (Time.get_ticks_msec() - t0)); t0 = Time.get_ticks_msec()
	flow.build(P)
	tl.append("flow %d" % (Time.get_ticks_msec() - t0)); t0 = Time.get_ticks_msec()
	if OS.get_environment("LIFE_OFF") != "":
		visible = false   # debugging: the city without its life
		process_mode = Node.PROCESS_MODE_DISABLED
	traffic = preload("res://traffic.gd").new()
	add_child(traffic)
	traffic.build(P)
	tl.append("traffic %d" % (Time.get_ticks_msec() - t0)); t0 = Time.get_ticks_msec()
	people = preload("res://people.gd").new()
	add_child(people)
	people.build(P)
	# benches and bus shelters to sit and wait at (streets.gd's furniture, if it is built)
	var w = get_parent()
	if w != null and "streets" in w and w.streets != null and "xf" in w.streets:
		people.set_seats(w.streets.xf)
		people.set_obstacles(w.streets)
	tl.append("people %d" % (Time.get_ticks_msec() - t0)); t0 = Time.get_ticks_msec()
	signs = preload("res://signs.gd").new()
	add_child(signs)
	signs.build(P)
	tl.append("signs %d" % (Time.get_ticks_msec() - t0))
	# measuring: LIFE_HIDE=people,traffic,flow hides those
	for part in OS.get_environment("LIFE_HIDE").split(",", false):
		var nd = {"people": people, "traffic": traffic, "flow": flow, "signs": signs}.get(part)
		if nd:
			nd.visible = false
			nd.process_mode = Node.PROCESS_MODE_DISABLED
	print("LIFE built (ms): ", ", ".join(tl))


var doors_last: Array = []
func set_signs(items: Array, changed = null) -> void:
	var t0 := Time.get_ticks_msec()
	signs.set_signs(items, changed)
	var t1 := Time.get_ticks_msec()
	# the doors follow the signs: walked again only when they moved (on the Great City this took
	# ~285 ms every month, for doors that had not changed; PC benchmark 2026-12-17)
	var pts: Array = signs.door_points()
	if pts != doors_last:
		doors_last = pts
		people.set_doors(pts)
	print("LIFE signs set in %d ms, doors in %d ms" % [t1 - t0, Time.get_ticks_msec() - t1])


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
	traffic.density = d
	flow.set_density(d)


# lifeItems.ts marketItem: busy = share of the labour force at work against the norm
func set_market(m: Dictionary) -> void:
	busy = clampf(float(m.get("busy", 1.0)), 0.5, 1.2)
	traffic.busy = busy
	people.busy = busy
	_density()


# every car the camera draws now, whichever system drives it (tools/check-cars.gd)
func cars_drawn(cam: Camera3D, t: float) -> Array:
	return traffic.cars_drawn(cam, t) + flow.cars_drawn(cam, t)


var prof := OS.get_environment("LIFE_PROF") != ""
var warp := float(OS.get_environment("LIFE_WARP")) if OS.get_environment("LIFE_WARP") != "" else 0.0
var prof_us := [0, 0, 0]
var prof_n := 0


func _process(delta: float) -> void:
	if prof:
		prof_n += 1
		print("LIFE_FRAME %d %d ms" % [prof_n, int(delta * 1000.0)])
		if prof_n % 30 == 0:
			print("LIFE_CROWD live %d, buckets %s, radius %d" % [people.live, str(people.cnt), people.radius])
			print("LIFE_PROF traffic %d us, people %d us, life %d us a frame (cars %d, people %d, flow %d)" % [prof_us[0] / 30, prof_us[1] / 30, prof_us[2] / 30, traffic.n, people.live, flow.total])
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
	traffic.eye = o
	traffic.set_view(focus.lerp(Vector3(o.x, 0, o.z), 0.3), h)
	flow.set_eye(o)
	if OS.get_environment("LIFE_FLOW_ONLY") != "":
		traffic.visible = false   # debugging: the GPU flow alone
		flow.set_hole(Vector2.ZERO, 0.0)
	else:
		flow.set_hole(traffic.centre, traffic.radius * 0.9 if traffic.active else 0.0)
	people.eye = o
	traffic.eye = o
	# at street level the crowd's circle sits ahead of the walker, where they look
	var pc := focus.lerp(Vector3(o.x, 0, o.z), 0.4)
	var fwd := Vector3(d.x, 0, d.z)
	if h < 40.0 and fwd.length() > 0.1:
		pc = Vector3(o.x, 0, o.z) + fwd.normalized() * 35.0
	people.set_view(pc, h)
	if OS.get_environment("LIFE_SIGDBG") != "":
		var w = get_parent()
		var sx: Dictionary = w.streets.xf.get("signal", {})
		for k in sx:
			for it in sx[k]:
				print("SIGNAL ", it[0].origin.x, " ", -it[0].origin.z)
		print("SIGNALS cells ", sx.size(), " kinds ", w.streets.xf.keys())
		get_tree().quit()
	if warp > 0.0:
		# pictures: run the street on for a while before the first frame (LIFE_WARP=seconds),
		# so queues form at the red lights; the lights hold their state meanwhile
		var check := OS.get_environment("LIFE_OVERLAP") != ""
		var seen := 0
		var shown := 0
		var pairs := {}
		var pin := 0
		var pst := {}
		var pus := 0
		var ppair := 0
		var pn := 0
		var npk := 0
		var tus := 0
		for k in int(warp / 0.1):
			var tq := Time.get_ticks_usec()
			traffic._step(0.1)
			tus += Time.get_ticks_usec() - tq
			if check:
				if k % 10 == 0 or OS.get_environment("LIFE_OVERLAP") == "2":
					# the overlap check (traffic.gd): every simulated second, every pair
					var ov: Array = traffic.overlaps()
					seen += ov.size()
					for ovp in ov:
						var pk := str(ovp[0]).get_slice(" ", 0) + "|" + (str(ovp[1]).get_slice(" ", 0) if not str(ovp[1]).begins_with("parked") else str(ovp[1]).get_slice(")", 0))
						if not pairs.has(pk):
							pairs[pk] = true
							if str(ovp[1]).begins_with("parked"):
								npk += 1
							print("LIFE_OVERLAP_NEW t=%.1f s %s x %s" % [k * 0.1, ovp[0], ovp[1]])
							for tg in [str(ovp[0]), str(ovp[1])]:
								if tg.contains("#"):
									var ci := int(tg.get_slice("#", 1).get_slice(" ", 0))
									print("   car %d stuck %.1f spawned %s v %.2f next %d prev %d box %d" % [ci, traffic.c_stuck[ci], traffic.spawned_now.has(ci), traffic.c_v[ci], traffic.c_next[ci], traffic.c_prev[ci], traffic.c_box[ci]])
						if shown < 12:
							shown += 1
							print("LIFE_OVERLAP t=%.0f s %s x %s at %s" % [k * 0.1, ovp[0], ovp[1], ovp[2]])
			else:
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
		if check:
			print("LIFE_OVERLAP incidents %d (pairs), %d of them with a parked car" % [pairs.size(), npk])
			print("TRAFFIC dead-end turns %d, cars taken off touching %d (unseen), steps touching in sight %d, popped in sight %d" % [traffic.wrong_way, traffic.cleared, traffic.seen_touch, traffic.pops])
			print("LIFE_OVERLAP total %d over %.0f simulated s (traffic step %.2f ms, of it separating %.2f ms)" % [seen, warp, tus / 1000.0 / maxf(1.0, warp / 0.1), traffic.sep_us / 1000.0 / maxf(1.0, warp / 0.1)])
			get_tree().quit()
		warp = 0.0
	signs.update_view(o, delta)
	if prof:
		prof_us[2] += Time.get_ticks_usec() - t0
