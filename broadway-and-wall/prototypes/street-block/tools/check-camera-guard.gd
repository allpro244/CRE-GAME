extends SceneTree

# A camera value that is not a finite number is refused, logged with who set it, and the last good one kept.
#   godot --headless --path /tmp/godot-dev --script "$PWD/tools/check-camera-guard.gd"
class View:
	extends "res://shell.gd"
	func _ready() -> void:
		set_process(false)

var failures := 0

func expect(ok: bool, label: String) -> void:
	if not ok:
		push_error(label)
		failures += 1

func sound(v: Node) -> bool:
	return v.cam.global_transform.is_finite() and is_finite(v.cam.fov) and v.focus.is_finite() and is_finite(v.dist) \
		and v.dist > 0.0 and is_finite(v.yaw) and is_finite(v.pitch_off) and is_finite(v.sun.directional_shadow_max_distance)

# city.gd's own camera steps of a frame, in its order
func frame(v: Node) -> void:
	v.camera_by = "a flight to a building"
	v._fly_step(0.1)
	v.camera_by = "the keys or the map camera"
	v._advance_orbit(0.1)
	v._place_map_camera()
	v._hold_camera()
	v.camera_by = v.CAMERA_ELSEWHERE

func _initialize() -> void:
	run.call_deferred()

func run() -> void:
	var v := View.new()
	root.add_child(v)
	v.V = {"camera": {"eye": 1.8, "min_dist": 12.0, "max_dist": 6000.0}}
	v.cam = Camera3D.new()
	v.cam.fov = 72.0
	v.sun = DirectionalLight3D.new()
	v.add_child(v.sun)
	v.add_child(v.cam)
	v.focus = Vector3(10, 0, 20); v.dist = 300.0; v.yaw = 0.4
	frame(v)
	var good: Transform3D = v.cam.global_transform
	expect(v.camera_refused.is_empty(), "good values are not refused")
	for bad in [NAN, INF, -INF]:
		for name in ["dist", "yaw", "pitch_off", "orbit_lens", "orbit_mix", "walk_pitch"]:
			var was: float = v.get(name)
			v.set(name, bad)
			expect(v.get(name) == was, "%s keeps its value over %s" % [name, bad])
		v.focus = Vector3(bad, 0, 0)
		expect(v.focus.x == 10.0 and v.focus.z == 20.0, "focus keeps its value over %s" % bad)
		v.focus.x = bad
		expect(v.focus.x == 10.0, "one part of focus keeps its value over %s" % bad)
		v.walk_pos = Vector3(0, bad, 0)
		expect(v.walk_pos == Vector3.ZERO, "walk_pos keeps its value over %s" % bad)
		frame(v)
		expect(sound(v) and v.cam.global_transform.is_equal_approx(good), "the camera stays put over %s" % bad)
	v.dist = 0.0
	expect(v.dist == 300.0, "a zoom of nothing is refused")
	# a flight between bad places: what a broken building box would ask for
	for to in [{"focus": Vector3(NAN, 0, 0), "dist": 200.0}, {"focus": Vector3.ZERO, "dist": 0.0}, {"focus": Vector3.ZERO, "dist": -5.0}]:
		v.fly_from = {"focus": v.focus, "dist": v.dist}; v.fly_to = to; v.fly_t = 0.0
		for i in 12:
			frame(v)
			expect(sound(v), "sound in a flight to %s" % to)
		expect(v.fly_t >= 1.0, "the flight ends")
	# the camera or its lens moved straight, past the values above
	good = v.cam.global_transform
	v.cam.global_transform = Transform3D(good.basis, Vector3(0, NAN, 0))
	v._hold_camera()
	expect(v.cam.global_transform.is_equal_approx(good), "a bad camera is put back")
	v.cam.fov = NAN
	v._hold_camera()
	expect(is_finite(v.cam.fov), "a bad lens is put back")
	expect(v.camera_refused.has("a flight to a building / focus") and v.camera_refused.has("a flight to a building / dist"), "the flight is named")
	# and it still moves when asked properly
	v.focus = Vector3(100, 0, 100); v.dist = 500.0
	frame(v)
	expect(sound(v) and not v.cam.global_transform.is_equal_approx(good), "good values move it again")
	# the opening shot looks along the town; the flight after it goes back to looking down, and keeps the player's own turn
	v.pitch_off = 0.1
	v.opening_shot = Vector3(50, 0, 50)
	v._open_on_town()
	for i in 80: frame(v)
	expect(is_equal_approx(v.tilt, -0.35) and is_equal_approx(v.dist, 520.0), "the opening shot is tilted")
	v._fly_to(Vector3(20, 0, 20), 300.0, 0.0, 0.9)
	for i in 12: frame(v)
	expect(is_zero_approx(v.tilt) and is_equal_approx(v.pitch_off, 0.1), "the next flight takes the tilt away and nothing else")
	# A deep wing and a tower share one deed. Both fit the map beside a panel.
	v.cam.keep_aspect = Camera3D.KEEP_WIDTH
	v.marks = preload("res://lot_marks.gd").new()
	v.add_child(v.marks)
	v.marks.set_parcels([{"bbl": "lot", "ring": [[0,0],[20,0],[20,20],[0,20]]}])
	var wing := AABB(Vector3(-10,0,-85), Vector3(20,12,170))
	var tower := AABB(Vector3(-10,12,-10), Vector3(20,115,20))
	for box in [wing, tower]:
		var r := PackedVector2Array()
		for i in [0,1,5,4]:
			var p: Vector3 = box.get_endpoint(i)
			r.append(Vector2(p.x, p.z))
		v.B.append({"aabb": box, "ring": r, "b": {"height": box.end.y}})
	v.by_bbl = {"a": [0], "b": [0,1]}
	var size := root.get_visible_rect().size
	for deed in ["a", "b"]:
		var bounds := wing if deed == "a" else wing.merge(tower)
		v._mark_site([deed])
		for off in [0.0, 0.2, -0.2]:
			v._fly(deed, off)
			for i in 12: frame(v)
			var center: Vector2 = v.cam.unproject_position(bounds.get_center()) / size
			expect(center.distance_to(Vector2(0.5 + off, 0.5)) < 0.001, "property centered in free map")
			for i in 8:
				var at: Vector2 = v.cam.unproject_position(bounds.get_endpoint(i)) / size
				expect(absf(at.x - center.x) < 0.5 - absf(off) and absf(at.y - 0.5) < 0.5, "corner in frame")
			v.marks.point_to_site(v.cam, true)
			expect(v.marks.pointer.visible and v.marks.tip.y > bounds.end.y, "pointer on highest roof")
	v.focus.x += v.dist
	frame(v)
	expect(v.focus.y < 2.0, "panning away restores map height")
	v._mark_site(["lot"])
	v._fly("lot")
	for i in 12: frame(v)
	expect(v.focus.is_equal_approx(Vector3(10, v.focus.y, -10)), "vacant lot centered")
	expect(is_equal_approx(v.marks.tip.y, v.marks.LIFT), "vacant lot marked at ground level")
	v.marks.set_parcels([{"bbl": "L", "ring": [[0,0],[40,0],[40,8],[8,8],[8,40],[0,40]]}])
	v._mark_site(["L"])
	expect(v.marks.lot_at(Vector2(v.marks.tip.x, v.marks.tip.z)) == "L", "pointer stays inside an L-shaped lot")
	v._mark_site([])
	v.marks.point_to_site(v.cam, true)
	expect(not v.marks.pointer.visible, "clearing selection removes pointer")
	v.transit.free()
	v.free()
	print("CAMERA GUARD failures=%d" % failures)
	quit(1 if failures else 0)
