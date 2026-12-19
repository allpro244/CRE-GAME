# Unedited viewport readbacks. Positions in the game payload's east/north metres.
extends SceneTree
const VIEWS = [
	["downtown", -1720, -3790, 285, -1300, -3050, 52, 16.4],
	["midtown", -1415, 1770, 193, -520, 2360, 108, 17.55],
	["avenues", 790, 2380, 342, 490, 1810, 22, 14.5],
	["harbor", -2220, -4020, 96, -1220, -3100, 91, 17.2],
	["uptown", 1090, 1560, 221, 1510, 2410, 109, 17.9],
]
func _initialize() -> void:
	run.call_deferred()

# Build a sector of the full city on software-rendering workers. Include
# complete lots and a margin behind and beside the camera for shadows.
func in_sector(ring: Array, views: Array, height: float) -> bool:
	for v in views:
		var eye := Vector2(v[1],v[2])
		var direction := (Vector2(v[4],v[5])-eye).normalized()
		for xy in ring:
			var rel := Vector2(xy[0],xy[1])-eye
			var depth := rel.dot(direction)
			if depth < -180 or absf(rel.cross(direction))>maxf(depth,0)*0.82+200: continue
			if depth<1650 or (depth<3200 and height>=45) or height>=100: return true
	return false

func run() -> void:
	var payload = JSON.parse_string(FileAccess.get_file_as_string("/tmp/manny.json"))
	assert(payload.parcels.size()==18931 and payload.buildings.size()==19892)
	var views: Array = [VIEWS[0],VIEWS[3]] if OS.get_environment("DISTRICT")=="south" else [VIEWS[1],VIEWS[2]]
	if OS.get_environment("DISTRICT")=="quick": views=[VIEWS[0]]
	var lots := {}
	for b in payload.buildings:
		if in_sector(b.ring,views,b.height): lots[b.bbl]=true
	payload.buildings = payload.buildings.filter(func(b): return lots.has(b.bbl))
	payload.parcels = payload.parcels.filter(func(p): return lots.has(p.bbl) or in_sector(p.ring,views,0.0))
	for k in payload.linew:
		var lines := []
		var widths := []
		for i in payload.lines[k].size():
			if in_sector(payload.lines[k][i],views,0.0):
				lines.append(payload.lines[k][i])
				widths.append(payload.linew[k][i])
		payload.lines[k]=lines
		payload.linew[k]=widths
	for k in payload.points:
		payload.points[k]=payload.points[k].filter(func(x): return in_sector([x],views,0.0))
	print("Sector ",payload.parcels.size()," lots, ",payload.buildings.size()," volumes")
	if DisplayServer.get_name()=="headless":
		print("Verified Manhattan payload")
		quit()
		return
	seed(18591)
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
		for frame in (2 if views.size()==1 else 5): await RenderingServer.frame_post_draw
		var shot := root.get_texture().get_image()
		if shot.save_jpg("/tmp/images/"+v[0]+".jpg",0.96)!=OK:
			quit(1)
			return
		print("Captured ",v[0]," ",shot.get_size()," draws ",Performance.get_monitor(Performance.RENDER_TOTAL_DRAW_CALLS_IN_FRAME))
	quit()
