# Unedited viewport readbacks. Positions in the game payload's east/north metres.
extends SceneTree
const VIEWS = [
	["skyline", -2050, -120, 128, -1290, 320, 84, 17.45],
	["aerial", -320, -450, 235, -60, -120, 45, 15.3],
	["district", -430, -610, 130, -65, -90, 78, 17.3],
	["terraces", -1390, -120, 240, -1330, 255, 60, 16.55],
]

func _initialize() -> void:
	run.call_deferred()

func run() -> void:
	var payload = JSON.parse_string(FileAccess.get_file_as_string("/tmp/giant.json"))
	assert(payload.parcels.size()==4075 and payload.buildings.size()==5301)
	var views: Array = VIEWS
	if DisplayServer.get_name()=="headless":
		print("Verified Caldthorpe Head payload")
		quit()
		return
	seed(2026)
	var scene = load("res://shell.tscn").instantiate()
	root.add_child(scene)
	scene.set_process(false)
	scene.status.visible = false
	scene._apply_city(payload)
	scene.apply_graphics("high")
	for label in scene.district_labels + scene.near_labels + scene.badges + scene.place_labels + scene.civic_labels:
		label.visible = false
	for v in views:
		var eye := Vector3(v[1],v[3],-v[2])
		var aim := Vector3(v[4],v[6],-v[5])
		scene.cam.look_at_from_position(eye,aim,Vector3.UP)
		scene.atmo.set_time_of_day(v[7])
		scene._set_map_lighting_range(eye.distance_to(aim))
		scene.world.rebuild_due_cells(false)
		print("Rendering ",v[0])
		for frame in 5: await RenderingServer.frame_post_draw
		var shot := root.get_texture().get_image()
		if shot.save_jpg("/tmp/images/"+v[0]+".jpg",0.96)!=OK:
			quit(1)
			return
		print("Captured ",v[0]," ",shot.get_size()," draws ",Performance.get_monitor(Performance.RENDER_TOTAL_DRAW_CALLS_IN_FRAME))
	quit()
