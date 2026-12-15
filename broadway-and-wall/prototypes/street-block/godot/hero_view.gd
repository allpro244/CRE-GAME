# The hero on a plain stage, for looking at the model and its animations without the city.
#   godot --path <dev> -s res://hero_view.gd -- --sheet=out.png [--anims=idle,walk] [--frames=4] [--yaw=30]
# Each row is an animation, each column a moment through it (0 .. end).
extends SceneTree

var CW := 300
var CH := 380

func _initialize() -> void:
	_run.call_deferred()


func _run() -> void:
	var out := "/tmp/hero_sheet.png"
	var anims: Array = []
	var cols := 5
	var yaw := 35.0
	var dist := 3.2
	var focus_h := 0.95
	var turn := 0     # --turn=N: one row, the first animation's first frame seen from N sides
	for a in OS.get_cmdline_user_args():
		var kv := a.split("=")
		if kv.size() < 2: continue
		match kv[0]:
			"--sheet": out = kv[1]
			"--anims": anims = Array(kv[1].split(","))
			"--frames": cols = int(kv[1])
			"--yaw": yaw = float(kv[1])
			"--dist": dist = float(kv[1])
			"--cell":
				var wh := kv[1].split("x")
				CW = int(wh[0]); CH = int(wh[1])
			"--turn": turn = int(kv[1])
			"--focus": focus_h = float(kv[1])

	var stage := Node3D.new()
	root.add_child(stage)
	var we := WorldEnvironment.new()
	var env := Environment.new()
	var sky := Sky.new()
	var sm := ProceduralSkyMaterial.new()
	sm.sky_top_color = Color(0.32, 0.45, 0.66)
	sm.sky_horizon_color = Color(0.72, 0.74, 0.76)
	sm.ground_horizon_color = Color(0.5, 0.5, 0.5)
	sky.sky_material = sm
	env.background_mode = Environment.BG_SKY
	env.sky = sky
	env.ambient_light_source = Environment.AMBIENT_SOURCE_SKY
	env.tonemap_mode = Environment.TONE_MAPPER_AGX
	env.glow_enabled = true
	env.glow_intensity = 0.6
	env.ssao_enabled = true
	we.environment = env
	stage.add_child(we)
	var sun := DirectionalLight3D.new()
	sun.rotation_degrees = Vector3(-42, 35, 0)
	sun.shadow_enabled = true
	sun.light_energy = 1.4
	stage.add_child(sun)
	var floor_mi := MeshInstance3D.new()
	var pm := PlaneMesh.new()
	pm.size = Vector2(40, 40)
	floor_mi.mesh = pm
	var fm := StandardMaterial3D.new()
	fm.albedo_color = Color(0.42, 0.42, 0.43)
	fm.roughness = 0.9
	floor_mi.material_override = fm
	stage.add_child(floor_mi)

	var hero := preload("res://hero.gd").new()
	stage.add_child(hero)
	if anims.is_empty():
		anims = hero.anim_names()
	var cam := Camera3D.new()
	cam.fov = 40
	stage.add_child(cam)
	cam.current = true
	var vp := root.get_viewport()
	root.size = Vector2i(CW, CH)

	if turn > 0:
		cols = turn
		anims = [anims[0]]
	var sheet := Image.create(CW * cols, CH * anims.size(), false, Image.FORMAT_RGBA8)
	for r in anims.size():
		var an: String = anims[r]
		var length: float = hero.anim_length(an)
		for c in cols:
			var t: float = 0.0 if turn > 0 else length * c / max(cols - 1, 1)
			hero.pose(an, t)
			var focus: Vector3 = hero.global_position + Vector3(0, focus_h + hero.pose_lift(an), 0)
			var y := deg_to_rad(yaw + (360.0 * c / cols if turn > 0 else 0.0))
			cam.look_at_from_position(focus + Vector3(sin(y) * dist, 0.35, -cos(y) * dist), focus, Vector3.UP)
			for i in 4:
				await process_frame
			var img := vp.get_texture().get_image()
			img.convert(Image.FORMAT_RGBA8)
			if img.get_width() != CW or img.get_height() != CH:
				img.resize(CW, CH)
			sheet.blit_rect(img, Rect2i(0, 0, CW, CH), Vector2i(c * CW, r * CH))
		print("SHEET row ", an)
	sheet.save_png(out)
	print("SHEET saved ", out)
	quit()
