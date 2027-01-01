# Run from street-block with a shell-dev project, e.g.
# godot --headless --path /tmp/gw --script "$PWD/tools/check-lighting.gd"
# Add -- --draw on a Forward+ desktop (omit --headless) to exercise GPU passes.
# First the look there was before the photographic one (Settings, City look: Before), then the new one, and back again.
extends SceneTree

const PhotoLook := preload("res://photo_look.gd")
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
	PhotoLook.told = true      # (this check says which look, not a preset)
	scene.atmo.set_photo(false)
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
	await check_presets(scene, bench, walls, water, draw)
	check_before(scene, bench, walls)
	await check_photo(scene, bench, walls, water, draw)
	check_sun_layers(scene)
	bench.free()
	print("LIGHT failures=", failures)
	quit(1 if failures else 0)


# every setting, in the look that is on
func check_presets(scene, bench, walls: ShaderMaterial, water: ShaderMaterial, draw: bool) -> void:
	var args := OS.get_cmdline_user_args()
	var compatibility := RenderingServer.get_current_rendering_method() == "gl_compatibility"
	var forward := RenderingServer.get_current_rendering_method() == "forward_plus"
	var photo: bool = PhotoLook.on
	scene.atmo.set_view_dist(120.0)      # (near enough for the shade of corners and the light spread from walls)
	for q in ["low", "medium", "high", "max", "extreme", "ultra", "medium", "low"]:
		scene.apply_graphics(q)
		var tier: int = scene.tier
		scene.apply_tier(tier) # shell.gd repeats this when it receives the city
		for wall in [walls, scene.world.wall_mats["test"]]:
			var occlusion: float = wall.get_shader_parameter("canyon_strength")
			# (from Max up every spot of the new look has its own shade, and nothing stands in for it: city_light.gd)
			var own: bool = scene.atmo.street_light_on
			expect(own == (photo and tier==2 and scene.atmo.CityLight.possible()), q+" light of the streets")
			expect((occlusion>0.0)==(q not in ["low","medium"] and not own), q+" skyline occlusion")
			expect((wall.get_shader_parameter("indirect_fill")<1.0)==((forward and tier==2) or own),q+" indirect energy")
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
		if not photo: expect(scene.atmo.photo_grade==post,q+" photographic grade")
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
		expect(shade_lights == (top and forward and not scene.atmo.street_light_on), q + " light in the shade")
		expect(scene.env.volumetric_fog_enabled == (top and not photo), q + " fog")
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


func check_before(scene, bench, walls: ShaderMaterial) -> void:
	var args := OS.get_cmdline_user_args()
	var compatibility := RenderingServer.get_current_rendering_method() == "gl_compatibility"
	var forward := RenderingServer.get_current_rendering_method() == "forward_plus"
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


# everything that a look sets: the environment, the sun, the lights of the shade, the sky and the walls
func settings_of(scene, walls: ShaderMaterial) -> Dictionary:
	var out := {}
	var atmo = scene.atmo
	for part in [["env", scene.env], ["sun", scene.sun], ["probe", atmo.probe], ["sky light", atmo.sky_light], ["bounce", atmo.bounce_light], ["meter", scene.cam.attributes]]:
		if part[1] == null: continue
		for p in part[1].get_property_list():
			if p.usage & PROPERTY_USAGE_STORAGE and not p.name.begins_with("global_") and p.name != "script": out[part[0] + " " + p.name] = part[1].get(p.name)
	for mat in [["sky", atmo.sky_mat], ["walls", walls]]:
		for u in mat[1].shader.get_shader_uniform_list():
			if u.name != "shore_seen": out[mat[0] + " " + u.name] = mat[1].get_shader_parameter(u.name)      # (the new look's sky alone reads that one)
	return out


# (a grade is a table made anew: the same when it hands on the same colours)
func alike(a, b) -> bool:
	if a is GradientTexture1D and b is GradientTexture1D:
		for i in 33:
			if not a.gradient.sample(i / 32.0).is_equal_approx(b.gradient.sample(i / 32.0)): return false
		return true
	if typeof(a) != typeof(b): return false
	if a is float: return absf(a - b) < 1e-5
	return a.is_equal_approx(b) if a is Color else a == b


func check_photo(scene, bench, walls: ShaderMaterial, water: ShaderMaterial, draw: bool) -> void:
	var atmo = scene.atmo
	# its camera: nothing darker comes out lighter, black and white are reached
	var last := -1.0
	for i in 400:
		var code: float = PhotoLook.developed(i / 400.0 * PhotoLook.CLIP)
		expect(code >= last and code >= 0.0 and code <= 1.0, "the curve of the camera rises")
		last = code
	expect(PhotoLook.developed(0.0) == 0.0 and last > 0.995, "black and white")
	# its day: New York's measured light, whatever the sun's height, in both airs; the lower the sun the redder, the clearer the air the bluer the shade
	for air in 2:
		var warm := INF
		for k in PhotoLook.HEIGHT.size():
			var el: float = PhotoLook.HEIGHT[k]
			var day: Dictionary = PhotoLook.day(el, Vector3(0, sin(deg_to_rad(el)), cos(deg_to_rad(el))), 0.0, air)
			for one in [["beam", day.sun], ["dome", day.dome_light]]:
				var lux: float = one[1].dot(Vector3(0.2126, 0.7152, 0.0722)) * PhotoLook.KLX
				expect(absf(lux / PhotoLook.AIRS[air][one[0]][k] - 1.0) < 0.03, "%s at %s degrees, air %s: %.1f" % [one[0], el, air, lux])
			var red: float = day.sun.x / day.sun.z
			expect(red < warm, "a higher sun is whiter")
			warm = red
			var hazy: Dictionary = PhotoLook.day(el, day.dir, 0.0, 0.0)
			expect(air == 0 or day.dome_light.z / day.dome_light.x > hazy.dome_light.z / hazy.dome_light.x, "a clearer sky is bluer")
	expect(PhotoLook.clearness(0.6) > 0.999 and PhotoLook.clearness(2.0) == 0.0, "a clear day's air and a dull one's")
	# Before and back: the same settings to the last figure, from every quality
	atmo.set_sky({})      # (the weather is told by its name again)
	scene.apply_graphics("high")
	atmo.set_photo(true)
	for q in ["low", "medium", "high", "max", "ultra"]:
		for hour in [9.0, 13.0, 17.5]:
			for kind in ["clear", "overcast"]:
				atmo.set_photo(false)
				scene.apply_graphics(q)
				atmo.set_season(7)
				atmo.set_view_dist(450.0)
				atmo.set_time_of_day(hour)
				atmo.set_weather(kind)
				var was := settings_of(scene, walls)
				atmo.set_photo(true)
				expect(atmo.env.tonemap_mode == Environment.TONE_MAPPER_LINEAR, q + " has the camera's curve")
				atmo.set_photo(false)
				var now := settings_of(scene, walls)
				for k in was:
					if not alike(was[k], now.get(k)): expect(false, "%s at %s, %s: %s was %s and is %s" % [q, hour, kind, k, was[k], now.get(k)])
	atmo.set_photo(true)
	await check_presets(scene, bench, walls, water, draw)
	for q in ["low", "medium", "high", "max", "extreme", "ultra"]:
		scene.apply_graphics(q)
		for month in [1, 4, 7, 10]:
			atmo.set_season(month)
			for kind in ["clear", "fair", "overcast", "rain", "snow", "fog"]:
				atmo.set_weather(kind)
				for hour in [7.0, 13.0, 17.65, 19.0]:
					atmo.set_time_of_day(hour)
					var label := "%s, month %s, %s, %s" % [q, month, kind, hour]
					var e: Environment = scene.env
					expect(scene.sun.light_energy > 0.0 and is_finite(scene.sun.light_energy), label + " sun")
					expect(e.ambient_light_energy > 0.0 and is_finite(e.ambient_light_energy), label + " shade")
					# the haze is one pass over the picture, or the engine's fog where that cannot run; never both, and no cut to it
					var passes: bool = not atmo.compositor.compositor_effects.is_empty()
					expect(passes != e.fog_enabled, label + " one haze")
					if e.fog_enabled:
						var lost: float = PhotoLook.lost(atmo._haze, PhotoLook.clearness(atmo._haze, atmo.month))
						var off := 0.0
						for thick: float in [0.0, 0.03, 0.1, 0.25, 0.5, 1.0, 1.7]:      # (the engine's own sum, scene_forward_clustered.glsl)
							var way: float = e.fog_depth_begin + thick / lost
							off = maxf(off, absf(pow(smoothstep(e.fog_depth_begin, e.fog_depth_end, way), e.fog_depth_curve) * e.fog_density - (1.0 - exp(-thick))))
						expect(e.fog_mode == Environment.FOG_MODE_DEPTH and e.fog_depth_begin >= 0.0 and off < 0.13, label + " haze as the pass lays it: %.2f off" % off)
					for dist in [0.0, 30.0, 120.0, 450.0, 1600.0]:
						atmo.set_view_dist(dist)
						expect(e.tonemap_exposure > 0.1 and e.tonemap_exposure < 9.0, label + " exposure from %s m" % dist)
						var meter = scene.cam.attributes
						if meter: expect(meter.auto_exposure_min_sensitivity < meter.auto_exposure_max_sensitivity and meter.auto_exposure_scale > 0.0, label + " meter")
	# each part can be left out alone and comes back (the benchmark times them so)
	scene.apply_graphics("ultra")
	atmo.set_view_dist(450.0)
	var whole := settings_of(scene, walls)
	for part in PhotoLook.PARTS:
		bench._switch_off(["photo" + part])
		expect(not PhotoLook.has(part), part + " left out")
		bench._switch_on()
		expect(PhotoLook.has(part), part + " is back")
		var again := settings_of(scene, walls)
		for k in whole:
			if not alike(whole[k], again.get(k)): expect(false, "%s: %s was %s and is %s" % [part, k, whole[k], again.get(k)])


# Seen from above the sun's shadow map is one layer that ends just past the last ground in the picture; near a street, on foot
# and in the look before there are four.
func check_sun_layers(scene) -> void:
	var sun: DirectionalLight3D = scene.sun
	root.size = Vector2i(1280, 720)      # (a window without a screen is square)
	for q in ["medium", "high", "max", "ultra"]:
		scene.atmo.set_photo(true)
		scene.apply_graphics(q)
		for from in [[1500.0, 62.0, true], [450.0, 61.0, true], [120.0, 47.0, true], [60.0, 40.0, false], [26.0, 5.0, false]]:
			var label := "%s from %d m" % [q, from[0]]
			var down := deg_to_rad(from[1])
			var eye: Vector3 = Vector3(0, sin(down), cos(down)) * from[0]
			scene.cam.look_at_from_position(eye, Vector3.ZERO)
			scene._set_map_lighting_range(from[0])
			expect((sun.directional_shadow_mode == DirectionalLight3D.SHADOW_ORTHOGONAL) == from[2], label + ": the sun's layers")
			if not from[2]: continue
			var reach := sun.directional_shadow_max_distance
			var full := [600.0, 1500.0, 3000.0][scene.tier] as float
			var ground := Vector3(0, 0, eye.z - (reach - eye.y * sin(down)) / cos(down))      # (as deep into the picture as the layer goes)
			expect(reach >= minf(full, from[0] * 2.5) or scene.cam.unproject_position(ground).y < 0.0, label + ": no ground in the picture without shadow")
			expect(reach < from[0] * 1.75, label + ": and little drawn for nothing (%.0f m)" % reach)
			scene._set_map_lighting_range(0.0)
			expect(sun.directional_shadow_mode == DirectionalLight3D.SHADOW_PARALLEL_4_SPLITS, label + ": on foot")
			scene.atmo.set_photo(false)
			scene._set_map_lighting_range(from[0])
			expect(sun.directional_shadow_mode == DirectionalLight3D.SHADOW_PARALLEL_4_SPLITS and sun.directional_shadow_blend_splits and is_equal_approx(sun.directional_shadow_max_distance, clampf(from[0] * 2.5, 120.0, full)), label + ": the look before")
			scene.atmo.set_photo(true)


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
