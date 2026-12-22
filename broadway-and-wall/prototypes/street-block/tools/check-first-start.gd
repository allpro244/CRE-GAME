# Does the start menu's early loading (shell.gd _load_ahead) finish on a PC with no shaders kept yet? It once never did:
# every thread of Godot's pool waited for a shader that the same pool had to compile, and the game stopped for good.
# Needs a real renderer (Xvfb will do) and an empty folder for what Godot keeps, or nothing is compiled:
#   XDG_DATA_HOME=$(mktemp -d) godot --path /tmp/gw --script "$PWD/tools/check-first-start.gd"
extends SceneTree
const LIMIT := 240             # seconds, on the cloud's software renderer
var shell: Node
var clock := Thread.new()
var t0 := 0

func _initialize() -> void:
	# the picture behind the menu: a shadowed sun, a sky and something for them to light
	var cam := Camera3D.new()
	cam.position = Vector3(0, 2, 8)
	var sun := DirectionalLight3D.new()
	sun.shadow_enabled = true
	var air := WorldEnvironment.new()
	air.environment = Environment.new()
	air.environment.background_mode = Environment.BG_SKY
	air.environment.sky = Sky.new()
	air.environment.sky.sky_material = ProceduralSkyMaterial.new()
	air.environment.ssao_enabled = true
	air.environment.sdfgi_enabled = true
	var box := MeshInstance3D.new()
	box.mesh = BoxMesh.new()
	box.material_override = StandardMaterial3D.new()
	for n in [cam, sun, air, box]: root.add_child(n)
	shell = load("res://shell.gd").new()
	shell._load_ahead()
	t0 = Time.get_ticks_msec()
	clock.start(_give_up)

func _give_up() -> void:
	for s in LIMIT:
		OS.delay_msec(1000)
		if shell == null: return
	print("FAIL the early loading stands still after %d s" % LIMIT)
	OS.kill(OS.get_process_id())

func _process(_d: float) -> bool:
	if get_frame() < 4: return false          # (the picture first: what it needs is what the files' shaders are compiled for)
	shell._ask_ahead()
	if not shell.ahead_next.is_empty() or shell.ahead.any(func(f): return ResourceLoader.load_threaded_get_status(f) == ResourceLoader.THREAD_LOAD_IN_PROGRESS): return false
	print("PASS %d files read ahead in %.1f s, %d at a time" % [shell.ahead.size(), (Time.get_ticks_msec() - t0) / 1000.0, OS.get_processor_count() / 2])
	shell._ahead_done()
	shell.free()
	shell = null
	clock.wait_to_finish()
	return true
