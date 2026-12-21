extends SceneTree

# Use the actual map placement, lens messages, ray picker and panel flight.
class Orbit:
	extends "res://shell.gd"
	func _ready() -> void:
		set_process(false)


func _initialize() -> void:
	run.call_deferred()


func run() -> void:
	var view := Orbit.new()
	root.add_child(view)
	view.V = {"camera":{"eye":1.8}}
	view.cam = Camera3D.new()
	view.cam.keep_aspect = Camera3D.KEEP_WIDTH
	view.cam.fov = 72.0
	view.sun = DirectionalLight3D.new()
	view.add_child(view.sun)
	view.add_child(view.cam)
	view.dist = 135.0
	view.yaw = 0.0
	view.B = [{"aabb":AABB(Vector3(-10,0,-10),Vector3(20,75,20)),
		"ring":PackedVector2Array([Vector2(-10,-10),Vector2(10,-10),Vector2(10,10),Vector2(-10,10)]),
		"y0":0.0,"y1":75.0}]
	view._place_map_camera()
	var pose := view.cam.global_transform
	for lens in [38,20,72]:
		view._on_ipc_msg("",{"t":"orbitLens","degrees":lens})
		for frame in 50:
			view._advance_orbit(1.0/60.0)
			view._place_map_camera()
			var width := view.cam.global_position.distance_to(view.focus)*tan(deg_to_rad(0.5*view.cam.fov))
			assert(is_equal_approx(width,view.dist*tan(deg_to_rad(36.0))))
		assert(is_equal_approx(view.cam.fov,float(lens)))
		assert(view._pick(root.get_visible_rect().size*0.5) == 0)
		assert(view._flight_fov() == 72.0)
	assert(view.cam.global_transform.is_equal_approx(pose))
	view._on_ipc_msg("",{"t":"orbitLens","degrees":20})
	view._advance_orbit(2.0)
	for distance in [4.0,1500.0]:
		view.dist = distance
		view._place_map_camera()
		assert(view.cam.fov == 72.0)
	view.transit.free()
	view.free()
	print("PASS orbit framing, picking, flight scale, reset and zoom extremes")
	quit()
