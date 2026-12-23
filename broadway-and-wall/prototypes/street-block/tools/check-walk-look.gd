extends SceneTree

# Walk mode's eye (walk_camera.gd): it looks fully up and fully down without a flip, the person never stands in the
# middle of the picture, the eye never goes into a wall or the ground, and it never jumps.
#   godot --headless --path /tmp/godot-dev --script "$PWD/tools/check-walk-look.gd"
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
	func walk_key(_k: Key, _c: String) -> bool: return false
	func _ground_y(_p: Vector3) -> float: return 0.0
	func block(x0: float, z0: float, x1: float, z1: float, h: float, y0 := 0.0) -> void:
		B.append({"ring": PackedVector2Array([Vector2(x0, z0), Vector2(x1, z0), Vector2(x1, z1), Vector2(x0, z1)]),
			"y0": y0, "y1": h, "aabb": AABB(Vector3(x0, y0, z0), Vector3(x1 - x0, h - y0, z1 - z0)), "b": {"bbl": ""}})

var failures := 0

func expect(ok: bool, label: String) -> void:
	if not ok:
		failures += 1
		if failures < 20: push_error(label)

func _initialize() -> void:
	run.call_deferred()

func inside(t: Town, p: Vector3) -> bool:
	for x in t.B:
		if p.y > x["y0"] and p.y < x["y1"] and Geometry2D.is_point_in_polygon(Vector2(p.x, p.z), x["ring"]): return true
	return false

func run() -> void:
	var t := Town.new()
	root.add_child(t)
	t.add_child(t.cam)
	t.block(-20, -40, 20, -6, 300.0)          # the tower, north of the street
	t.block(-60, -40, -22.5, -6, 40.0)        # an alley 2.5 m wide beside it
	t.block(-60, 8, 60, 40, 60.0)             # across the street
	var h: Node3D = load("res://hero.gd").new()
	t.add_child(h)
	h.begin(t, Vector3(0, 0, 0))
	var spots := {"the street": Vector3(0, 0, 1), "the foot of the tower": Vector3(3, 0, -5.6), "the alley": Vector3(-21.2, 0, -20), "the roof": Vector3(0, 300, -20)}
	for name in spots:
		h.pos = spots[name]; h.vel = Vector3.ZERO; h.state = h.GROUND; h._was = h.pos; h.at = h.pos; h.eye.reset()
		for first in [false, true]:
			h.eye.first = first
			t.yaw = 0.0; t.walk_pitch = 0.0
			for i in 60: h.step(1.0 / 60.0)
			var was: Vector3 = h.eye.eye
			var worst := 0.0
			var where := ""
			# all the way round at every height, no faster than a quick hand: a turn a second
			for up in [0.0, 0.5, 1.0, 9.0, -0.6, -9.0]:
				for i in 40:
					t.walk_pitch = clampf(move_toward(t.walk_pitch, up, 0.05), -h.eye.LOOK_LIMIT, h.eye.LOOK_LIMIT)
					h.step(1.0 / 60.0)
					worst = maxf(worst, t.cam.global_position.distance_to(was))
					was = t.cam.global_position
				for i in 80:
					t.yaw += TAU / 80.0
					h.step(1.0 / 60.0)
					var cam: Transform3D = t.cam.global_transform
					var at := "%s, %s person, %d degrees up, facing %d" % [name, "first" if first else "third", rad_to_deg(t.walk_pitch), rad_to_deg(wrapf(t.yaw, 0, TAU))]
					var want := Vector3(-sin(t.yaw) * cos(t.walk_pitch), sin(t.walk_pitch), -cos(t.yaw) * cos(t.walk_pitch))
					expect((-cam.basis.z).distance_to(want) < 0.002, "looks where it is told: " + at)
					expect(absf(cam.basis.x.y) < 0.0001 and cam.basis.x.dot(Vector3(cos(t.yaw), 0, -sin(t.yaw))) > 0.999, "no roll and no flip: " + at)
					expect(not inside(t, cam.origin) and cam.origin.y > h.pos.y + 0.2, "the eye is clear of walls and ground: " + at)
					# (ten centimetres of glass round it, so no wall is cut open by the edge of the picture)
					for a in 8: expect(not inside(t, cam.origin + Vector3(cos(a * TAU / 8), 0, sin(a * TAU / 8)) * 0.1), "a wall is not cut open: " + at)
					var clear: float = h.eye.body_angle(cam.origin, -cam.basis.z, h.pos)
					expect(clear > h.eye.CLEAR_DEG or h.eye.body < 0.05, "nobody in the middle of the picture (%.1f, %.2f drawn): %s" % [clear, h.eye.body, at])
					if cam.origin.distance_to(was) > worst: where = at
					worst = maxf(worst, cam.origin.distance_to(was))
					was = cam.origin
			expect(rad_to_deg(asin(-t.cam.global_transform.basis.z.y)) < -89.5, "looks straight down")
			print("%s, %s person: the eye moved at most %.2f m a frame" % [name, "first" if first else "third", worst] + "  " + where)
			expect(worst < (0.05 if first else 0.62), "the eye never jumps at " + name)
	# straight up at the foot of the tower: its top is in the picture, and nobody else is
	h.pos = spots["the foot of the tower"]; h._was = h.pos; h.at = h.pos; h.eye.reset(); h.eye.first = false
	t.yaw = 0.0
	t.walk_pitch = h.eye.LOOK_LIMIT
	for i in 90: h.step(1.0 / 60.0)
	expect(rad_to_deg(asin(-t.cam.global_transform.basis.z.y)) > 89.5, "looks straight up")
	expect(h.eye.body == 0.0, "the person is out of the way")
	expect(t.cam.global_position.y < 1.2 or t.cam.global_position.distance_to(h.pos) < 1.8, "the eye is low and close")
	expect(t.cam.is_position_in_frustum(Vector3(3, 299.9, -6.01)), "the top of the tower is in the picture")
	print("WALK LOOK ", "ok" if failures == 0 else "%d failures" % failures)
	quit(1 if failures else 0)
