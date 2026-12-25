# Every building site's crane, on a real town: 90 jobs of all heights and stages at once, each crane followed through
# five rounds of its work. No mast, arm or counterweight may enter a building, another crane, or its own frame; nothing
# may be longer than its lot needs. Prints what the cranes are and what a job costs to set up.
#   godot --headless --path <dev project> --script <absolute path to this file> -- <payload.json> [seed]
extends SceneTree

var fails := {}
func bad(what: String) -> void: fails[what] = int(fails.get(what, 0)) + 1

func _initialize() -> void: run.call_deferred()

func run() -> void:
	var args := OS.get_cmdline_user_args()
	var P: Dictionary = JSON.parse_string(FileAccess.get_file_as_string(args[0]))
	var rng := RandomNumberGenerator.new()
	rng.seed = int(args[1]) if args.size() > 1 else 7
	var w = preload("res://world.gd").new()
	root.add_child(w)
	var cam := Camera3D.new()
	root.add_child(cam)
	cam.make_current()
	w.streets = null
	w.P = P
	await w._make_materials()
	w.mason.begin(w)
	await w._plan_buildings()
	w._load_sites()
	# neighbours get jobs too: whole runs of lots, so that cranes stand close together
	var lots: Array = P.parcels.map(func(p): return str(p.bbl)).filter(func(b): return w.lot_ring[b].size() >= 3 and w._area(w.lot_ring[b]) > 180.0)
	var items := []
	while items.size() < 90:
		var from := rng.randi_range(0, lots.size() - 8)
		for k in rng.randi_range(1, 5):
			var b: String = lots[from + k]
			if items.any(func(i): return i.bbl == b): continue
			var f := int(pow(rng.randf(), 1.6) * 38.0) + 2
			items.append({"bbl": b, "cls": ["office", "residential"][rng.randi() % 2], "floors": f, "h": f * 3.55, "year": 2027, "cons": true,
				"prog": rng.randf_range(0.02, 0.89), "cov": rng.randf_range(0.5, 0.95)})
	w.set_dyn(items)
	var t0 := Time.get_ticks_usec()
	for it in items: w._build_cell(w.SITE + it.bbl)
	var each := (Time.get_ticks_usec() - t0) / 1000.0 / items.size()
	t0 = Time.get_ticks_usec()
	for bbl in w.sites.jobs:
		var j: Dictionary = w.sites.jobs[bbl]
		if j.has("at"): w.sites._fit(j)
	var fit := (Time.get_ticks_usec() - t0) / 1000.0 / items.size()
	var kinds := {}
	var idle := 0
	var arms := {}                     # bbl -> at each moment, the arm's two ends
	t0 = 0
	for bbl in w.sites.jobs:
		var j: Dictionary = w.sites.jobs[bbl]
		if not j.has("at"):
			if j.prog >= 0.14 and j.prog < 0.9: kinds["none"] = int(kinds.get("none", 0)) + 1
			continue
		kinds[j.kind] = int(kinds.get(j.kind, 0)) + 1
		j.shown = j.mast
		if j.lifts.is_empty():
			idle += 1
			bad("a %s with nowhere to lift from" % j.kind)
		if j.kind != "truck" and not Geometry2D.is_point_in_polygon(j.at, j.lot): bad("mast off its lot")
		if j.long > 56.0: bad("arm too long")
		arms[bbl] = []
		for n in 116:
			w.sites.clock = n * 2.5
			var x := {}
			var c := Time.get_ticks_usec()
			w.sites._put_crane(x, j, n * 2.5)
			t0 += Time.get_ticks_usec() - c
			var ends := _arm(x, j)
			arms[bbl].append(ends)
			var probe := []
			for f in 24: probe.append(ends[0].lerp(ends[1], f / 23.0))
			var tail: float = 3.0 if j.kind == "truck" else (11.0 if j.kind == "flat" else 6.2) * j.scale
			var back := Vector3(ends[0].x - ends[1].x, 0, ends[0].z - ends[1].z).normalized()
			for f in 5: probe.append(Vector3(ends[0].x, j.shown + 0.3, ends[0].z) + back * tail * f / 4.0)
			for p in probe: _hit(w, j, p)
	var ids := arms.keys()
	for a in ids.size():
		for b in range(a + 1, ids.size()):
			if w.sites.jobs[ids[a]].at.distance_to(w.sites.jobs[ids[b]].at) > 110.0: continue
			for n in 116:
				var p: Array = arms[ids[a]][n]
				# (whatever moment the other one is at)
				var q: Array = arms[ids[b]][(n * 7) % 116]
				var c := Geometry3D.get_closest_points_between_segments(p[0], p[1], q[0], q[1])
				if c[0].distance_to(c[1]) < 1.0: bad("two arms meet (%s %s)" % [w.sites.jobs[ids[a]].kind, w.sites.jobs[ids[b]].kind])
	print("SITES %d jobs, cranes %s, %d of them with nowhere to lift from; a site takes %.1f ms, its crane %.2f ms of it, a crane's frame %.3f ms" % [
		items.size(), kinds, idle, each, fit, t0 / 1000.0 / 116.0 / maxf(1.0, arms.size())])
	for f in fails: print("FAIL ", f, ": ", fails[f])
	print("PASS cranes clear of the town and each other" if fails.is_empty() else "failures=%d" % fails.size())
	quit(0 if fails.is_empty() else 1)


func _arm(x: Dictionary, j: Dictionary) -> Array:
	var part: String = {"truck": "truck_boom", "flat": "crane_jib", "luffer": "crane_boom"}[j.kind]
	var a: Transform3D = x[part][0]
	var z: Transform3D = x[part][-1]
	var end: float = 1.0 if j.kind == "truck" else 5.0
	return [a.origin, z.origin - z.basis.z * end]


func _hit(w, j: Dictionary, p: Vector3) -> void:
	var at := Vector2(p.x, -p.z)
	if p.y < j.top and Geometry2D.is_point_in_polygon(at, j.plate): bad("%s in its own frame" % j.kind)
	for v in w.bidx.get(Vector2i(floori(at.x / 30.0), floori(at.y / 30.0)), []):
		if v[3] == j.bbl or w.dyn.has(v[3]) or p.y >= v[2]: continue
		if v[4].has_point(at) and Geometry2D.is_point_in_polygon(at, v[0]): bad("%s in a building" % j.kind)
	for o in w.sites.jobs.values():
		if o.bbl != j.bbl and p.y < o.h and o.lot[0].distance_to(at) < 90.0 and Geometry2D.is_point_in_polygon(at, o.foot): bad("%s in a building going up" % j.kind)
