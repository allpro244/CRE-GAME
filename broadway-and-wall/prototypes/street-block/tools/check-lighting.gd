# Run from street-block with a shell-dev project, e.g.
# godot --headless --path /tmp/gw --script "$PWD/tools/check-lighting.gd"
# Add -- --draw on a Forward+ desktop (omit --headless) to exercise GPU passes.
extends SceneTree

var failures := 0

func expect(ok: bool, label: String) -> void:
	if not ok:
		push_error(label)
		failures += 1

func _initialize() -> void:
	run.call_deferred()

# Probe placement and weight checks work on a dummy renderer too. Never
# override the live scene's software-renderer fallback to run this test.
func check_probe_box() -> void:
	var light = preload("res://atmosphere.gd").new()
	root.add_child(light)
	light.env = Environment.new()
	light.probes_enabled = false
	light._ensure_city_probe()
	expect(light.probe == null, "disabled city probe")
	light.probes_enabled = true
	light._ensure_city_probe()
	var probe: ReflectionProbe = light.probe
	expect(probe.size == Vector3(12000,600,12000), "city probe bounds")
	expect(probe.origin_offset == Vector3(0,70,0), "city capture offset")
	expect(probe.blend_distance == 300.0 and not probe.box_projection, "city probe fade")
	for i in 3:
		var previous := probe.global_position
		light._refresh_probe()
		var origin := probe.to_global(probe.origin_offset)
		expect(probe.global_position != previous and absf(origin.y-70.0)<0.01, "stable city capture on refresh")
		# Godot 4.8 Forward+ reflection_process(), inside the horizontal plateau.
		for sample in [[0.0,0.9], [100.0,0.4], [200.0,0.1], [300.0,0.0]]:
			var distance := probe.size.y*0.5 - absf(sample[0]-probe.global_position.y)
			var weight := probe.intensity * pow(clampf(distance/probe.blend_distance,0,1),2)
			expect(absf(weight-sample[1])<0.0001, "probe weight at %s m" % sample[0])
	light._wet = 1.0
	light._street_probe_step(Vector3.ZERO)
	var street: ReflectionProbe = light.street_probe
	expect(street.visible and street.box_projection and street.blend_distance==30.0, "wet street probe")
	expect(street.to_global(street.origin_offset).y==2.0, "street capture at eye height")
	light.free()


# Verify actual vertex data. A missing office flag silently gives a generated
# tower residential lighting, even if the material library itself is correct.
func check_window_data(data: PackedFloat32Array, office: bool, label: String) -> void:
	assert(data.size() > 0 and data.size()%4 == 0, label)
	for i in range(3, data.size(), 4):
		assert((data[i] > 3.5) == office, label)
		var seed := data[i] - (4.0 if office else 0.0)
		if seed > 1.5: seed -= 2.0
		assert(seed >= 0 and seed <= 1, label)

func check_window_use() -> void:
	const World = preload("res://world.gd")
	var world = World.new()
	root.add_child(world)
	world.P = {"buildings": [], "parcels": []}
	world._make_materials()
	for i in 3:
		var x := i*120+10
		world.P.buildings.append({"bbl":str(100010+i), "cls":["office","multifamily","hotel"][i],
			"year":1974,"tone":0,"roof":1,"deco":"","height":56.8,"base":0,"floors":16,
			"ring":[[x,10],[x+36,10],[x+36,39],[x,39]]})
	world._build_buildings()
	for i in 3:
		var label := str(world.P.buildings[i].cls)
		var mesh: ArrayMesh = world.chunks["%d,0" % i].mesh
		var found := false
		for surface in mesh.get_surface_count():
			if mesh.surface_get_material(surface) == world.wall_mat:
				check_window_data(mesh.surface_get_arrays(surface)[Mesh.ARRAY_CUSTOM0],i==0,label)
				found = true
		assert(found, label)
		var mb = World.MB.new()
		world.lot_ring["design"] = World._ring2(world.P.buildings[i].ring)
		world._dyn_building(mb,{"bbl":"design","cls":label,"design":{"facade":"breuer"},
			"year":2026,"h":56.8,"floors":16,"shops":false,"cov":1.0})
		check_window_data(mb.surf[world.wall_mat].c0,i==0,"design "+label)
	print("PASS generated and player office, apartment and hotel window flags")
	world.free()


func run() -> void:
	check_probe_box()
	check_window_use()
	var scene = load("res://shell.tscn").instantiate()
	root.add_child(scene)
	scene.set_process(false)
	scene.status.visible = false
	var bench = load("res://bench.gd").new(scene)
	scene.cam.look_at_from_position(Vector3(0, 5, 14), Vector3(0, 3, 0))
	var args := OS.get_cmdline_user_args()
	if args.has("--no-reflection-probes") or scene.atmo.software_renderer:
		expect(not scene.atmo.probes_enabled, "reflection probe fallback")
	var compatibility := RenderingServer.get_current_rendering_method() == "gl_compatibility"
	var forward := RenderingServer.get_current_rendering_method() == "forward_plus"
	var draw := args.has("--draw")
	# Test preset changes on both generic walls and fixed landmark materials.
	# Supply just the materials so the harness can skip building an entire map.
	scene.world = preload("res://world.gd").new()
	scene.add_child(scene.world)
	scene.atmo.world = scene.world
	var walls := ShaderMaterial.new()
	walls.shader = load("res://walls.gdshader")
	scene.world.wall_mat = walls
	scene.world.wall_mats["test"] = walls.duplicate()
	var water := ShaderMaterial.new()
	water.shader = load("res://water.gdshader")
	scene.atmo.water_mats.append(water)
	# A small sunlit block, a strip of pavement and open water for GPU checks.
	for i in 3:
		var mesh := MeshInstance3D.new()
		var box := BoxMesh.new()
		box.size = [Vector3(4, 7, 4), Vector3(15, 0.2, 16), Vector3(20000, 0.1, 20000)][i]
		mesh.mesh = box
		mesh.position = [Vector3(-3, 3.5, 0), Vector3(-5, 0, 2), Vector3(0, -0.2, 0)][i]
		if i == 1:
			var ground := ShaderMaterial.new()
			ground.shader = load("res://ground.gdshader")
			ground.set_shader_parameter("road", 1.0)
			mesh.material_override = ground
		if i == 2:
			mesh.material_override = water
			mesh.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		scene.add_child(mesh)
	for q in ["low", "medium", "high", "max", "extreme", "ultra", "medium", "low"]:
		scene.apply_graphics(q)
		var tier: int = scene.tier
		scene.apply_tier(tier) # shell.gd repeats this when it receives the city
		for wall in [walls, scene.world.wall_mats["test"]]:
			var occlusion: float = wall.get_shader_parameter("canyon_strength")
			expect((occlusion>0.0)==(q not in ["low","medium"]), q+" skyline occlusion")
			expect((wall.get_shader_parameter("indirect_fill")<1.0)==(forward and tier==2),q+" indirect energy")
			var strength: float = wall.get_shader_parameter("district_mix")
			expect(wall.get_shader_parameter("district_steps")=={"max":10,"extreme":12,"ultra":16}.get(q,8),q+" district reach")
			expect((strength > 0.0) == (q not in ["low","medium"]), q + " district reflections")
		var top := tier == 2
		expect(water.get_shader_parameter("cross_swell")==top,q+" additional swell")
		expect(water.get_shader_parameter("distant_sea") is Color,q+" sea tint")
		expect(water.get_shader_parameter("distant_sea")==scene.atmo.sky_mat.get_shader_parameter("distant_sea"),q+" matching horizon")
		var fsr: bool = forward and q == "medium" and not args.has("--no-fsr2")
		expect(is_equal_approx(root.scaling_3d_scale, float(scene.GRAPHICS[q][1])), q + " scale")
		expect((root.scaling_3d_mode == Viewport.SCALING_3D_MODE_FSR2) == fsr, q + " FSR2")
		var expected_filter := Viewport.ANISOTROPY_16X if tier==2 else (
			Viewport.ANISOTROPY_8X if q=="high" else Viewport.ANISOTROPY_4X)
		expect(root.anisotropic_filtering_level == expected_filter, q+" filtering")
		expect(scene.env.sky.radiance_size == (Sky.RADIANCE_SIZE_256 if tier==2 else Sky.RADIANCE_SIZE_128), q+" radiance")
		expect(root.use_taa == (tier > 0 and not fsr and not compatibility), q + " TAA")
		var auto_msaa := tier == 0 or (compatibility and root.scaling_3d_scale <= 1.0)
		expect(root.msaa_3d == (Viewport.MSAA_2X if auto_msaa else Viewport.MSAA_DISABLED), q+" geometry AA")
		var post: bool = forward and tier>=1
		expect(scene.atmo.photo_grade==post,q+" photographic grade")
		expect((scene.atmo.photo_clarity>0)==(post and q!="medium"),q+" no double sharpening")
		if post:
			expect(scene.atmo.photo_pass.visible and scene.atmo.photo_pass.get_parent().layer<0,q+" behind HUD")
			expect(scene.atmo.photo_pass.mouse_filter==Control.MOUSE_FILTER_IGNORE,q+" keeps map input")
		else:
			expect(scene.atmo.photo_pass==null or not scene.atmo.photo_pass.visible,q+" skip screen copy")
		var native_aa: bool = forward and q in ["high", "max"]
		expect(is_equal_approx(root.texture_mipmap_bias, 0.5 if native_aa else 0.0), q + " mip bias")
		expect(scene.atmo.shade_lit == top and scene.env.ssil_enabled == top and not scene.env.sdfgi_enabled, q + " GI")
		var shade_lights: bool = scene.atmo.sky_light != null and scene.atmo.sky_light.visible
		expect(shade_lights == (top and forward), q + " light in the shade")
		expect(scene.env.volumetric_fog_enabled == top, q + " fog")
		expect(scene.atmo.sky_mat.get_shader_parameter("cloud_steps") == (10 if q=="ultra" else 6), q+" cloud integration")
		expect(scene.env.volumetric_fog_length == (420.0 if q=="ultra" else 260.0),q+" shaft reach")
		expect(scene.atmo.sky_mat.get_shader_parameter("volume_enabled") == (top and not args.has("--flat-clouds")), q + " clouds")
		expect((scene.cam.attributes != null) == (forward and top and not args.has("--fixed-exposure")), q + " meter")
		expect(scene.sun.shadow_enabled == (tier > 0), q + " shadows")
		for weather in ["rain", "snow", "clear"]:
			scene.atmo.set_weather(weather)
			expect(water.get_shader_parameter("local_reflections") == (tier > 0), q + " reflections")
			expect((scene.sun.light_angular_distance > 0.0) == top, q + " penumbra")
		if top:
			var meter = scene.cam.attributes
			bench._switch_off(["cloudvolume", "exposure"])
			expect(scene.cam.attributes == null and not scene.atmo.sky_mat.get_shader_parameter("volume_enabled"), "disable atmosphere")
			bench._switch_on()
			expect(scene.cam.attributes == meter and scene.atmo.sky_mat.get_shader_parameter("volume_enabled") == (not args.has("--flat-clouds")), "restore atmosphere")
		if fsr:
			bench._switch_off(["fsr2"])
			expect(root.use_taa and root.scaling_3d_mode == Viewport.SCALING_3D_MODE_BILINEAR, "FSR2 comparison")
			bench._switch_on()
			expect(not root.use_taa and root.scaling_3d_mode == Viewport.SCALING_3D_MODE_FSR2, "restore FSR2")
		print("LIGHT ", q, " forward=", forward, " fsr=", fsr, " meter=", scene.cam.attributes != null)
		if draw and q in ["medium", "max", "low"]:
			for frame in 4:
				await RenderingServer.frame_post_draw
			var img := root.get_texture().get_image()
			expect(img != null and not img.is_empty(), q + " readback")
			if img != null:
				img.save_png("user://lighting-" + q + ".png")
	# The native override must survive tier reapplication and cannot
	# leave temporal AA stacked or add a second sharpener.
	scene._on_ipc('{"t":"graphics","q":"ultra","overrides":{"scale":100,"aa":"fsr2","sharpness":"soft"}}')
	scene.apply_tier(scene.tier)
	var native: bool = forward and not args.has("--no-fsr2")
	expect(is_equal_approx(root.scaling_3d_scale,1.0),"native AA scale")
	expect((root.scaling_3d_mode==Viewport.SCALING_3D_MODE_FSR2)==native and root.use_taa==(not native and not compatibility),"native AA history")
	if native:
		expect(is_zero_approx(scene.atmo.photo_clarity) and is_equal_approx(root.fsr_sharpness,1.0),"FSR filter")
	scene.apply_graphics("high",{"aa":"fsr2","scale":150})
	expect(root.use_taa==(not compatibility) and root.msaa_3d==Viewport.MSAA_DISABLED and root.scaling_3d_mode==Viewport.SCALING_3D_MODE_BILINEAR,"supersample fallback")
	scene.apply_graphics("high",{"disabled":["grade"],"sharpness":"off"})
	expect(scene.atmo.photo_pass==null or not scene.atmo.photo_pass.visible,"skip inactive finish")
	scene.apply_graphics("high",{"sharpness":"strong"})
	if forward:
		var mat: ShaderMaterial = scene.atmo.photo_mat
		scene.atmo.set_weather("clear")
		var clear_grade: float = mat.get_shader_parameter("grade")
		var amount: float = mat.get_shader_parameter("clarity")
		scene.atmo.set_weather("rain")
		expect(amount>0.8 and mat.get_shader_parameter("clarity")<amount,"rain restraint")
		expect(clear_grade>0.8 and mat.get_shader_parameter("grade")<clear_grade,"weather response")
		scene.apply_graphics("high",{"disabled":["grade"],"sharpness":"soft"})
		expect(is_zero_approx(mat.get_shader_parameter("grade")) and mat.get_shader_parameter("clarity")>0.0,"separate finish controls")
	# Exercise the desktop JSON path, including the tier reapplication on town rebuild.
	scene._on_ipc(JSON.stringify({"t":"graphics", "q":"ultra", "overrides":{
		"scale":125, "aa":"fxaa", "disabled":["shadows","gi","fog","ao","ssr","glow","exposure"]}}))
	scene.apply_tier(scene.tier)
	expect(is_equal_approx(root.scaling_3d_scale, 1.25), "custom scale")
	if RenderingServer.get_current_rendering_method() == "gl_compatibility":
		expect(root.msaa_3d == Viewport.MSAA_2X and not root.use_taa, "Compatibility AA fallback")
	else:
		expect(root.screen_space_aa == Viewport.SCREEN_SPACE_AA_FXAA and not root.use_taa, "FXAA only")
	expect(not scene.sun.shadow_enabled and scene.cam.attributes == null, "custom shadows and exposure")
	expect(not scene.atmo.shade_lit and not scene.env.ssil_enabled, "custom GI")
	expect(walls.get_shader_parameter("canyon_strength")==0.0,"custom AO off")
	expect(walls.get_shader_parameter("indirect_fill")==1.0,"custom GI off")
	expect(not scene.env.ssr_enabled and not scene.env.ssao_enabled, "custom screen effects")
	expect(not scene.env.volumetric_fog_enabled and not scene.env.glow_enabled, "custom fog and glow")
	scene.apply_graphics("medium", {"aa":"off"})
	expect(root.screen_space_aa == Viewport.SCREEN_SPACE_AA_DISABLED and root.msaa_3d == Viewport.MSAA_DISABLED
		and not root.use_taa and root.scaling_3d_mode == Viewport.SCALING_3D_MODE_BILINEAR, "AA off")
	scene._on_ipc('{"t":"graphics","q":"ultra"}')
	expect(is_equal_approx(root.scaling_3d_scale, 2.0) and scene.sun.shadow_enabled and scene.atmo.shade_lit
		and scene.env.ssr_enabled and scene.env.glow_enabled and scene.env.volumetric_fog_enabled, "reset overrides")
	# Office and apartment windows share the daylight signal. Lights
	# become legible as the sun falls toward the 4-degree evening limit.
	scene.atmo.set_season(9)
	scene.atmo.set_weather("fair")
	var previous_gain := -1.0
	for hour in [13.0,16.0,17.65,18.5,19.0]:
		scene.atmo.set_time_of_day(hour)
		var gain: float = walls.get_shader_parameter("room_gain")
		expect(gain >= previous_gain-0.001 and gain<=0.92, "daylight fade %s" % hour)
		expect(is_equal_approx(gain,scene.world.wall_mats["test"].get_shader_parameter("room_gain")), "landmark daylight")
		if hour==13.0: expect(gain<=0.12 and gain>=0.05,"subdued midday windows")
		if hour==17.65: expect(gain>0.2 and gain<0.4,"warmth before sunset")
		if hour==19.0: expect(gain>0.85,"late light returns")
		print("WINDOW hour=",hour," elevation=",scene.atmo.sun_el," gain=",gain)
		previous_gain = gain
	# Clear July afternoon, above the existing golden-hour adjustment.
	scene.apply_graphics("high")
	scene.atmo.set_season(7)
	scene.atmo.set_time_of_day(17.0)
	scene.atmo.set_weather("clear")
	scene.atmo.set_view_dist(30.0)
	var street_start: float = scene.env.fog_depth_begin
	var street_end: float = scene.env.fog_depth_end
	scene.atmo.set_view_dist(360.0)
	expect(scene.env.fog_depth_begin >= 560.0 and scene.env.fog_depth_end >= street_end, "clear blocks behind aerial focus")
	scene.atmo.set_view_dist(1600.0)
	expect(scene.env.fog_depth_begin >= 1400.0 and scene.env.fog_depth_end >= 6300.0, "map legibility")
	scene.atmo.set_view_dist(30.0)
	expect(is_equal_approx(scene.env.fog_depth_begin,street_start) and is_equal_approx(scene.env.fog_depth_end,street_end), "street haze restored")
	var reference: Color = scene.atmo._pal(scene.atmo.SUNCOL, scene.atmo.sun_el)
	var direct: Color = scene.sun.light_color
	var fill: Color = scene.env.ambient_light_color
	expect(direct.b < reference.b and fill.b > fill.r, "warm direct and cool shade")
	var luminance: float = direct.srgb_to_linear().get_luminance() * scene.sun.light_energy
	expect(is_equal_approx(luminance, scene.atmo.SUN_CLEAR * reference.srgb_to_linear().get_luminance()), "preserve direct luminance")
	# Avoid flat black and white intervals at either end of the grade.
	for gold in [0.0, 0.5, 1.0]:
		for cloud in [0.0, 1.0]:
			for contrast in [0.06, 0.18, 0.28]:
				scene.atmo._grade(gold,cloud,contrast)
				var curve: Gradient = scene.env.adjustment_color_correction.gradient
				var previous := curve.sample(0.0)
				for i in range(1,256):
					var value := curve.sample(i/255.0)
					expect(value.r>previous.r and value.g>previous.g and value.b>previous.b, "monotone film curve")
					previous=value
	var clear_depth: float = scene.atmo.sky_mat.get_shader_parameter("aerosol_depth")
	var wind: Vector2 = scene.atmo.sky_mat.get_shader_parameter("wind")
	expect(wind.x<0 and wind.y>0,"cloud sampling follows east and north shadow motion")
	for kind in ["overcast", "rain", "snow", "fog"]:
		scene.atmo.set_weather(kind)
		expect(scene.sun.light_color.is_equal_approx(reference), kind + " keeps sun palette")
		var depth: float = scene.atmo.sky_mat.get_shader_parameter("aerosol_depth")
		expect(depth>clear_depth and depth<=0.191,kind+" optical depth")
		expect(scene.env.fog_depth_begin<scene.env.fog_depth_end,kind+" visibility")
		if kind=="rain": expect(scene.env.volumetric_fog_anisotropy<0.36, "diffuse wet atmosphere")
	check_visibility(scene)
	# Exercise the desktop sky path as well as the preset sweep.
	scene.atmo.set_view_dist(280.0)
	for kind in ["snow","rain"]:
		var last_end := INF
		for amount in [0.1,0.5,1.0]:
			scene.atmo.set_sky({"month":1,"weather":kind,"precipitation":amount,"overcast":0.95,"snow":0.8})
			expect(scene.env.fog_depth_begin>=480.0,kind+" district foreground")
			expect(scene.env.fog_depth_end<last_end,kind+" responds to precipitation")
			expect(scene.env.fog_density<=0.69 and scene.env.fog_height_density==0.0,kind+" avoids stacked haze")
			last_end = scene.env.fog_depth_end
	scene.atmo.set_view_dist(285.0)
	expect(scene.env.fog_depth_begin>=505.0,"small zoom tracks focus")
	bench.free()
	print("LIGHT failures=", failures)
	quit(1 if failures else 0)


# Zoom, time and weather can all change independently. Ultra reaches
# farther into the scene without increasing total volumetric extinction.
func check_visibility(scene) -> void:
	var checked := 0
	var depths := {}
	for quality in ["low","medium","high","max","extreme","ultra"]:
		scene.apply_graphics(quality)
		for month in [1,4,7,10]:
			scene.atmo.set_season(month)
			for weather in ["clear","fair","overcast","rain","snow","fog"]:
				scene.atmo.set_weather(weather)
				for hour in [7.0,13.0,17.65,18.42,19.0]:
					scene.atmo.set_time_of_day(hour)
					var e: Environment = scene.env
					var key := [month,weather,hour]
					var depth := e.volumetric_fog_length*e.volumetric_fog_density
					var sea: Color = scene.atmo.sky_mat.get_shader_parameter("distant_sea")
					var glare: float = scene.atmo.sky_mat.get_shader_parameter("sea_glare")
					expect(sea.get_luminance()>0.0 and sea.get_luminance()<1.0,"bounded sea")
					expect(glare>=0.0 and glare<=0.541,"bounded sea glare")
					if weather=="rain": expect(glare<0.001,"rain cuts sea glare")
					for mat in scene.atmo.water_mats:
						expect(mat.get_shader_parameter("distant_sea")==sea and is_equal_approx(mat.get_shader_parameter("sea_glare"),glare),"sky and sea agree")
					var label: String = quality + " " + str(key)
					if quality=="max": depths[key]=depth
					if quality=="ultra": expect(absf(depths[key]-depth)<0.0001,label+" optical depth")
					expect(depth>=0.0 and depth<0.5,label+" volume")
					expect(scene.sun.light_energy>0.0 and is_finite(scene.sun.light_energy),label+" direct sun")
					if weather in ["clear","fair"]:
						expect(is_equal_approx(scene.sun.shadow_opacity,1.0),label+" direct shadow")
					elif weather in ["overcast","rain","snow"]:
						expect(scene.sun.shadow_opacity<0.18,label+" diffuse shadow")
					for dist in [0.0,180.0,380.0,650.0,1600.0]:
						scene.atmo.set_view_dist(dist)
						expect(e.fog_depth_begin>=0.0 and e.fog_depth_end>e.fog_depth_begin,label+" range "+str(dist))
						expect(e.fog_density<=1.0 and e.fog_density>=0.0,label+" density "+str(dist))
						if weather!="fog":
							expect(e.fog_depth_begin>=dist+200.0,label+" clear beyond focus")
							expect(e.fog_depth_end-e.fog_depth_begin>=2000.0,label+" gradual skyline falloff")
						elif dist==0.0:
							expect(e.fog_depth_end<500.0,label+" deliberate street fog")
						checked+=1
	print("Visibility cases ",checked)
