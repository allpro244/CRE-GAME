extends SceneTree

# Walk mode's legs (hero.gd): W goes where the player looks, a wall stops a walk and a run climbs it, letting go of the
# keys holds on, nothing gets stuck or falls through the ground, and no key stays down once the window has lost the
# keyboard (city.gd).
#   godot --headless --path /tmp/godot-dev --script "$PWD/tools/check-walk-move.gd"
class Town:
	extends Node3D
	var B := []
	var cam := Camera3D.new()
	var world = null
	var life = null
	var yaw := 0.0
	var walk_pitch := 0.0
	var walk_pos := Vector3.ZERO
	var drag_l := false
	var drag_r := false
	var walk_keys := []
	func walk_key(_k: Key, c: String) -> bool: return c in walk_keys
	func _ground_y(_p: Vector3) -> float: return 0.0
	func block(x0: float, z0: float, x1: float, z1: float, h: float) -> void:
		B.append({"ring": PackedVector2Array([Vector2(x0, z0), Vector2(x1, z0), Vector2(x1, z1), Vector2(x0, z1)]),
			"y0": 0.0, "y1": h, "aabb": AABB(Vector3(x0, 0, z0), Vector3(x1 - x0, h, z1 - z0)), "b": {"bbl": ""}})

class TownThatBuilds:
	extends "res://city.gd"
	func _ready() -> void: pass
	func _process(_d: float) -> void: pass

static func volume(bbl: String, x0: float, z0: float, x1: float, z1: float, h: float) -> Dictionary:
	return {"ring": PackedVector2Array([Vector2(x0, z0), Vector2(x1, z0), Vector2(x1, z1), Vector2(x0, z1)]),
		"y0": 0.0, "y1": h, "aabb": AABB(Vector3(x0, 0, z0), Vector3(x1 - x0, h, z1 - z0)), "b": {"bbl": bbl}}

var failures := 0
var t: Town
var h: Node3D

func expect(ok: bool, label: String) -> void:
	if not ok:
		failures += 1
		if failures < 20: push_error(label)

func _initialize() -> void:
	run.call_deferred()

func stand(p: Vector3, yaw: float) -> void:
	h.pos = p; h._was = p; h.at = p; h.vel = Vector3.ZERO; h.state = h.GROUND; h.land_t = 9.0
	t.yaw = yaw; t.walk_pitch = 0.0; t.walk_keys = []

func go(keys: Array, secs: float) -> void:
	t.walk_keys = keys
	for i in int(secs * 60.0): h.step(1.0 / 60.0)

func run() -> void:
	t = Town.new()
	root.add_child(t)
	t.add_child(t.cam)
	t.block(-20, -40, 20, -10, 30.0)
	t.block(-60, -40, -20.5, -10, 30.0)      # a gap half a metre wide between the two
	h = load("res://hero.gd").new()
	t.add_child(h)
	h.begin(t, Vector3.ZERO)

	# forward is where the player looks, whichever way that is, and sideways is square to it
	for deg in [0, 45, 135, 200, 300]:
		var yaw := deg_to_rad(deg)
		var fwd := Vector3(-sin(yaw), 0, -cos(yaw))
		for pair in [["KeyW", fwd], ["ArrowUp", fwd], ["KeyS", -fwd], ["KeyD", Vector3(cos(yaw), 0, -sin(yaw))], ["ArrowLeft", Vector3(-cos(yaw), 0, sin(yaw))]]:
			stand(Vector3(0, 0, 60), yaw)
			go([pair[0]], 1.0)
			var went: Vector3 = h.pos - Vector3(0, 0, 60)
			expect(went.length() > 3.0 and went.normalized().dot(pair[1]) > 0.999, "%s walks the right way facing %d" % [pair[0], deg])
	stand(Vector3(0, 0, 60), 0.0); go(["KeyW"], 2.0)
	var walked: float = 60.0 - h.pos.z
	stand(Vector3(0, 0, 60), 0.0); go(["KeyW", "ShiftLeft"], 2.0)
	expect(60.0 - h.pos.z > walked * 1.4, "Shift runs")
	go([], 0.6)
	var stopped: Vector3 = h.pos
	go([], 0.5)
	expect(h.pos.distance_to(stopped) < 0.001, "no drift with no key down")

	# drawn smoothly at a frame rate that does not divide the body's own steps
	stand(Vector3(0, 0, 60), 0.0); go(["KeyW"], 1.0)
	var was: Vector3 = h.at
	for i in 120:
		h.step(1.0 / 97.0)
		expect(absf(h.at.distance_to(was) - 5.2 / 97.0) < 0.002, "the body is drawn moving evenly: %.4f" % h.at.distance_to(was))
		was = h.at

	# up and down again
	stand(Vector3(0, 0, 60), 0.0)
	t.walk_keys = ["Space"]
	var high := 0.0
	for i in 90:
		h.step(1.0 / 60.0)
		if i == 5: t.walk_keys = []
		high = maxf(high, h.pos.y)
	expect(high > 0.8 and h.pos.y == 0.0, "Space jumps, and the ground is there after")

	# a walk into a wall stops at it; a run climbs, holds on with the keys let go, comes down, and goes over the top
	stand(Vector3(0, 0, -5), 0.0); go(["KeyW"], 3.0)
	expect(h.state == h.GROUND and h.pos.y == 0.0 and h.pos.z > -10.0, "walking into a wall only stops")
	stand(Vector3(0, 0, 0), 0.0); go(["KeyW", "ShiftLeft"], 2.0)
	expect(h.state == h.WALL and h.pos.y > 2.0, "running into a wall climbs it")
	go([], 0.5)
	var held: float = h.pos.y
	go([], 8.0)
	expect(h.state == h.WALL and absf(h.pos.y - held) < 0.05, "letting go of the keys holds on")
	go(["KeyD"], 1.0)
	expect(h.pos.x > 2.0 and absf(h.pos.y - held) < 0.3, "sideways goes along the wall")
	go(["KeyS"], 12.0)
	expect(h.state == h.GROUND and h.pos.y == 0.0, "back goes down to the street")
	stand(Vector3(0, 0, 0), 0.0); go(["KeyW", "ShiftLeft"], 7.0)
	expect(h.pos.y >= 29.9, "the top of the wall is a roof to stand on: %.1f m" % h.pos.y)

	# never inside a building or under the ground, wherever a fool runs
	var rng := RandomNumberGenerator.new()
	rng.seed = 7
	stand(Vector3(-20.2, 0, -8), 0.0)
	for k in 300:
		t.yaw = rng.randf_range(-PI, PI)
		var keys := ["KeyW"]
		if rng.randf() < 0.5: keys.append("ShiftLeft")
		if rng.randf() < 0.3: keys.append("Space")
		if rng.randf() < 0.2: keys.append("MouseRight")
		go(keys, 0.3)
		expect(h.pos.is_finite() and h.pos.y > -0.01, "under the ground")
		for x in t.B:
			expect(h.pos.y >= float(x["y1"]) - 0.3 or not Geometry2D.is_point_in_polygon(Vector2(h.pos.x, h.pos.z), x["ring"]), "inside a building at %s" % h.pos)
		if h.pos.length() > 90.0: stand(Vector3(0, 0, 0), 0.0)
	# out of the gap by itself
	stand(Vector3(-20.25, 0, -14), PI); go(["KeyW"], 3.0)
	expect(h.pos.z > -9.0 or h.pos.y > 0.0, "a way out of the gap between two buildings: %s" % h.pos)

	# a building goes up where they stand: they are put out of it. One comes down from under them: they land in the street
	var c2 := TownThatBuilds.new()
	c2.cam = Camera3D.new()
	c2.add_child(c2.cam)
	root.add_child(c2)
	var h2: Node3D = load("res://hero.gd").new()
	c2.hero = h2
	c2.add_child(h2)
	c2._put_volumes("far", [volume("far", 100, 100, 130, 130, 20.0)])
	h2.begin(c2, Vector3(3, 0, 4), true)
	for big in [12.0, 40.0]:
		h2.move_to(Vector3(3, 0, 4))
		c2._put_volumes("new", [volume("new", -big, -big, big, big, 25.0)])
		for i in 30: h2.step(1.0 / 60.0)
		expect(maxf(absf(h2.pos.x), absf(h2.pos.z)) > big and h2.pos.y < 0.5, "still inside the new building %d m wide: %s" % [big * 2.0, h2.pos])
		h2.move_to(Vector3(0, 0, 0)); h2.pos = Vector3(0, 25.0, 0)
		for i in 10: h2.step(1.0 / 60.0)
		expect(h2.pos.y > 24.0, "stands on the new roof: %s" % h2.pos)
		c2._put_volumes("new", [])
		for i in 300: h2.step(1.0 / 60.0)
		expect(h2.pos.y == 0.0 and h2.state == h2.GROUND, "down to the street when it goes: %s" % h2.pos)
	c2.queue_free()

	# another window takes the keyboard
	var city: Node = load("res://city.gd").new()
	city.walk_keys = ["KeyW", "MouseRight"]
	city.walk_page = true
	city.drag_r = true
	city.walking = true
	city._notification(Node.NOTIFICATION_APPLICATION_FOCUS_OUT)
	expect(city.walk_keys.is_empty() and not city.drag_r, "every key is let go when the window loses the keyboard")
	city.free()
	print("WALK MOVE ", "ok" if failures == 0 else "%d failures" % failures)
	quit(1 if failures else 0)
