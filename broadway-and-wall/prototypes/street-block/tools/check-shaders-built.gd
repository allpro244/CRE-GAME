# Builds every shader of the project as a game on a graphics card does, and says which ones the card's own compiler refuses.
# check-shaders.gd reads them in Godot's language only, and that lets some mistakes through: a function's variable with the name of a
# uniform of the file that includes it, for one. Needs a picture driver, so not --headless (in the cloud: xvfb-run):
#   xvfb-run -a godot --path /tmp/godot-dev --script "$PWD/tools/check-shaders-built.gd" 2>&1 | grep "^BUILD\|^REFUSED\|^BUILT" | tail -3
# It ends with "BUILT 53 shaders, failures=0". The engine may go down with a refused shader: then the last BUILD line names it.
extends SceneTree


class Listen extends Logger:
	var said := PackedStringArray()
	var lock := Mutex.new()
	func _log_error(_function: String, _file: String, _line: int, code: String, rationale: String, _editor: bool, _type: int, _trace: Array[ScriptBacktrace]) -> void:
		lock.lock()
		said.append(rationale if rationale != "" else code)
		lock.unlock()
	func _log_message(_message: String, _error: bool) -> void: pass
	func take() -> PackedStringArray:
		lock.lock()
		var all := said
		said = PackedStringArray()
		lock.unlock()
		return all


func _initialize() -> void: run.call_deferred()


func run() -> void:
	var ear := Listen.new()
	OS.add_logger(ear)
	var only := ",".join(OS.get_cmdline_user_args())
	var world := WorldEnvironment.new()
	world.environment = Environment.new()
	world.environment.background_mode = Environment.BG_SKY
	world.environment.sky = Sky.new()
	root.add_child(world)
	var eye := Camera3D.new()
	root.add_child(eye)
	for i in 3: await process_frame
	ear.take()
	var bad := 0
	var n := 0
	for f in DirAccess.get_files_at("res://"):
		if f.get_extension() != "gdshader" or (only != "" and not f in only.split(",")): continue
		n += 1
		printerr("BUILD " + f)
		var m := ShaderMaterial.new()
		m.shader = load("res://" + f)
		var on: Node
		match m.shader.get_mode():
			Shader.MODE_SPATIAL:
				on = MeshInstance3D.new()
				on.mesh = BoxMesh.new()
				on.material_override = m
				on.position.z = 50.0      # (behind the eye: its material is made ready, and nothing is drawn)
			Shader.MODE_CANVAS_ITEM:
				on = ColorRect.new()
				on.material = m
			Shader.MODE_PARTICLES:
				on = GPUParticles3D.new()
				on.process_material = m
			Shader.MODE_SKY: world.environment.sky.sky_material = m
			Shader.MODE_FOG:
				on = FogVolume.new()
				on.material = m
		if on: root.add_child(on)
		for i in 3: await process_frame
		var why := PackedStringArray()
		for s in ear.take():
			for l in s.split("\n"):
				if l.begins_with("ERROR: 0:") or "Error compiling" in l or "not compile" in l or "\"shader\" is null" in l: why.append(l)
		if not why.is_empty():
			bad += 1
			print("REFUSED %s: %s" % [f, " | ".join(why.slice(0, 4))])
		if on: on.free()
		world.environment.sky.sky_material = null
	print("BUILT %d shaders, failures=%d" % [n, bad])
	quit(1 if bad else 0)
