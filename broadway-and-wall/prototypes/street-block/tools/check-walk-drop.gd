extends SceneTree

# Where the person is put down (walk_drop.gd): always on dry ground, clear of every wall; a building or a lot puts them
# on the pavement in front of it, facing it; water takes nobody. And the way down and up (city.gd flight): from the
# map to the person and back without a turn upside down.
#   godot --headless --path /tmp/godot-dev --script "$PWD/tools/check-walk-drop.gd" [-- --payload-file=<a town>]
class City:
	extends "res://city.gd"
	var marks
	func _ready() -> void: pass
	func _process(_d: float) -> void: pass

var failures := 0

func expect(ok: bool, label: String) -> void:
	if not ok:
		failures += 1
		if failures < 20: push_error(label)

func _initialize() -> void:
	run.call_deferred()

static func box(x0: float, y0: float, x1: float, y1: float) -> Array:
	return [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]

static func flat(x0: float, y0: float, x1: float, y1: float) -> Dictionary:
	return {"r": [[x0, y0, x1, y0, x1, y1, x0, y1]]}

# two blocks either side of a street, a park, a river, and the sea all round
static func hamlet() -> Dictionary:
	var c := {"ground": {"land": [flat(-100, -100, 100, 100)], "pavement": [flat(-100, -7, 100, 7)], "park": [flat(40, 12, 90, 60)],
			"sidewalk": [flat(-100, 7, 40, 11), flat(-100, -11, 100, -7)], "stream": [flat(-100, -80, 100, -70)]},
		"labels": [{"kind": "park", "name": "Elm Green", "at": [60, 30]}], "parcels": [], "buildings": []}
	for i in 6:
		for side in [0, 1]:
			var x := -90.0 + i * 20.0
			var ring := box(x, 11, x + 18, 40) if side == 0 else box(x, -40, x + 18, -11)
			var bbl := "%d%d" % [side, i]
			c.parcels.append({"bbl": bbl, "address": "%d Elm St" % (i * 2 + side + 1), "ring": ring, "district": "", "cls": "office", "landPsf": 1, "demand": 1})
			if i != 3: c.buildings.append({"bbl": bbl, "ring": ring, "base": 0, "height": 30.0, "cls": "office", "floors": 8, "year": 1950})
	return c

func run() -> void:
	var town := hamlet()
	var real := false
	for a in OS.get_cmdline_user_args():
		if a.begins_with("--payload-file="):
			town = JSON.parse_string(FileAccess.get_file_as_string(a.get_slice("=", 1)))
			real = true
	var c := City.new()
	c.C = town
	c._build_pick_data()
	c.marks = load("res://lot_marks.gd").new()
	root.add_child(c.marks)
	c.marks.set_parcels(town.parcels)
	c._build_walk_grid()
	var d: Node3D = load("res://walk_drop.gd").new()
	d.setup(c)

	var good := func(s: Dictionary, what: String) -> void:
		var q: Vector2 = s["at"]
		expect(d.dry(q), "%s: on dry ground at %s" % [what, q])
		expect(d.room(q) >= 0.74, "%s: clear of the walls at %s (%.2f m)" % [what, q, d.room(q)])
	# every lot in the town
	var refused := 0
	var far := 0
	var t0 := Time.get_ticks_usec()
	for p in town.parcels:
		var s: Dictionary = d.front(str(p.bbl))
		if not s.ok: refused += 1; continue
		good.call(s, str(p.address))
		expect(d.on("sidewalk", s.at), "%s: on the pavement" % p.address)
		expect(s.label == str(p.address), "%s: its own address" % p.address)
		# facing it: a few steps ahead is the lot
		var ahead := Vector2(-sin(s.yaw), -cos(s.yaw))
		var ring: PackedVector2Array = c.marks.rings[str(p.bbl)]
		var hit := false
		for m in 60: hit = hit or Geometry2D.is_point_in_polygon(s.at + ahead * m * 0.25, ring)
		if not hit: far += 1
	print("%d lots, %d with nowhere to stand, %d not straight ahead; %.2f ms each" % [town.parcels.size(), refused, far, (Time.get_ticks_usec() - t0) / 1000.0 / town.parcels.size()])
	expect(refused <= town.parcels.size() / 100, "nearly every lot can be stood in front of")
	expect(far <= town.parcels.size() / 20, "and faced")
	# let go of anywhere: a place that is taken is a place to stand, near where it was let go
	var rng := RandomNumberGenerator.new()
	rng.seed = 11
	var e: Array = town.get("source", {}).get("extent", [-140, -140, 140, 140])
	var wet := 0
	for i in 3000:
		var q := Vector2(rng.randf_range(e[0], e[2]), -rng.randf_range(e[1], e[3]))
		var lot: String = c.marks.lot_at(q)
		var s: Dictionary = d.spot(q, lot)
		if not s.ok: wet += 1; continue
		good.call(s, "let go at %s" % q)
		if lot == "" and d.room(q) >= d.ROOM: expect(s.at == q, "exactly where it was let go")
	print("3000 places, %d refused" % wet)
	if not real:
		expect(not d.spot(Vector2(130, 0)).ok, "the sea takes nobody")
		expect(not d.spot(Vector2(0, 75)).ok, "nor the river")
		var s: Dictionary = d.spot(Vector2(0, 2))
		expect(s.ok and s.at == Vector2(0, 2) and s.label.ends_with("Elm St"), "the street, and its name")
		expect(d.spot(Vector2(60, -30)).label == "Elm Green", "a park by its name")
		s = d.spot(Vector2(-81, -30), "00")
		expect(s.ok and s.at.y > -11.0 and s.at.y < -7.0 and absf(wrapf(s.yaw, -PI, PI)) < 0.01, "in front of the building, facing it")
	# down and up
	for from_yaw in [0.0, 2.5]:
		var map := Transform3D(Basis.from_euler(Vector3(-1.05, from_yaw, 0)), Vector3(60, 420, 90))
		for up in [-0.18, 1.5, -1.5]:
			var street := Transform3D(Basis.from_euler(Vector3(up, 0.4, 0)), Vector3(0, 1.8, 0))
			for down in [true, false]:
				var a := map if down else street
				var b := street if down else map
				var was := a
				for i in 101:
					var f: Transform3D = c.flight(a, b, i / 100.0, down)
					expect(f.basis.y.y > -0.001 and absf(f.basis.x.y) < 0.001, "never upside down or on its side")
					expect(f.origin.y >= 1.79 and f.origin.distance_to(was.origin) < 16.0, "no jump on the way")
					if f.origin.y < 60.0: expect(Vector2(f.origin.x, f.origin.z).length() < 9.0, "straight above the street among the roofs: %s" % f.origin)
					# half way, the person is in the picture (it is 72 degrees across)
					var k := i / 100.0 if down else 1.0 - i / 100.0
					if k > 0.35 and k < 0.6: expect((-f.basis.z).angle_to(Vector3(0, 1, 0) - f.origin) < deg_to_rad(20), "the person is in view on the way at %.2f" % k)
					was = f
				expect(c.flight(a, b, 0.0, down).is_equal_approx(a) and c.flight(a, b, 1.0, down).is_equal_approx(b), "starts and ends where it should")
	print("WALK DROP ", "ok" if failures == 0 else "%d failures" % failures)
	d.free(); c.marks.free(); c.free()
	quit(1 if failures else 0)
