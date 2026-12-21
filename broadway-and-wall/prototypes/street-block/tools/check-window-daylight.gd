# With a display, run Godot --rendering-method gl_compatibility --resolution
# 640x400 --path PROJECT --script /absolute/path/to/check-window-daylight.gd.
# First isolate the room from the environment. Then bind a narrow nearby facade.
extends SceneTree

const World = preload("res://world.gd")
var wall: ShaderMaterial

func _initialize() -> void:
	if DisplayServer.get_name()=="headless":
		print("SKIP window pixel comparisons require a display")
		quit()
		return
	run.call_deferred()

func capture(clear: float, blend: float, direction: float) -> Image:
	wall.set_shader_parameter("district_mix",blend)
	wall.set_shader_parameter("district_clear",clear)
	wall.set_shader_parameter("district_sun",Vector3(0.1,0.75,direction).normalized())
	await RenderingServer.frame_post_draw
	await RenderingServer.frame_post_draw
	return root.get_texture().get_image()

func run() -> void:
	root.use_taa=false
	RenderingServer.global_shader_parameter_add("city_season", RenderingServer.GLOBAL_VAR_TYPE_FLOAT, 0.35)
	var world := World.new()
	root.add_child(world)
	world.P={"buildings":[],"parcels":[]}
	world._make_materials()
	wall=world.wall_mat
	var mb := World.MB.new()
	var index := 0
	for family in ["brick","madison","avenue","fluted"]:
		var x := index*27.0
		var ring := World._ring2([[x,0],[x+24,0],[x+24,16],[x,16]])
		world._volume(mb,ring,0,42.6,family,Color.WHITE,false,false,true,0,1975,str(index),-1,true,false,false,index>0)
		index+=1
	var block := MeshInstance3D.new()
	block.mesh=mb.commit()
	root.add_child(block)
	var camera := Camera3D.new()
	camera.environment=Environment.new()
	camera.environment.ambient_light_source=Environment.AMBIENT_SOURCE_COLOR
	camera.environment.ambient_light_color=Color(0.32,0.32,0.32)
	camera.projection=Camera3D.PROJECTION_ORTHOGONAL
	camera.size=maxf(52,110.0*root.size.y/root.size.x)
	root.add_child(camera)
	camera.position=Vector3(52,21,350)
	var clear := await capture(1.0,0.0,0.8)
	var probes := await capture(1.0,0.56,0.8)
	var cloud := await capture(0.0,0.0,0.8)
	var reverse := await capture(0.0,0.0,-0.8)
	# A blank, uncompiled or constant shader must not pass the comparisons.
	if clear.get_data()==cloud.get_data() or clear.get_data()!=probes.get_data() or cloud.get_data()!=reverse.get_data():
		push_error("Check clear/cloud contrast, probe independence and diffuse sky symmetry")
		quit(1)
		return
	print("PASS clear and cloud differ, probe weight leaves rooms alone, overcast ignores sun azimuth")
	# A 4 m deep building across a narrow alley falls before the old
	# 10 m + normal offset sample. Hold its height and layout fixed.
	# Only its reflected paint can change when we exchange the materials.
	var field := World.ReflectionField.new(Rect2(-20,-64,144,128))
	var strip := World._ring2([[-10,-8],[116,-8],[116,-4],[-10,-4]])
	var grid := World.ReflectionField.bay_grid(strip,world.style_info.madison)
	var images := []
	for paint in [Color(0.8,0.2,0.12),Color(0.12,0.2,0.8)]:
		field.replace("across",[[strip,48.0,paint,grid]])
		field.flush()
		wall.set_shader_parameter("city_heights",field.texture)
		wall.set_shader_parameter("city_bays",field.grid_texture)
		wall.set_shader_parameter("city_boxes",field.boxes_texture)
		wall.set_shader_parameter("has_city_boxes",true)
		wall.set_shader_parameter("field_bounds",Vector4(-20,-64,144,128))
		wall.set_shader_parameter("field_texel",field.texel)
		images.append(await capture(1.0,0.92,-0.8))
	var changed := 0
	var pixels: int = images[0].get_width()*images[0].get_height()
	for y in images[0].get_height():
		for x in images[0].get_width():
			var a: Color = images[0].get_pixel(x,y)
			var b: Color = images[1].get_pixel(x,y)
			if a.r>b.r+0.01 and b.b>a.b+0.01: changed+=1
	print("Nearby reflected finish visible on ",changed," of ",pixels," pixels")
	if changed<pixels*0.01:
		push_error("Near street disappeared from the reflective office glazing")
		quit(1)
		return
	print("PASS nearby wall paint changes reflection with the height field held fixed")
	wall.set_shader_parameter("has_city_boxes",false)
	var coarse := await capture(1.0,0.92,-0.8)
	if coarse.get_data()==images[1].get_data():
		push_error("Fitted wall plane had no visible effect")
		quit(1)
		return
	print("PASS fitted wall plane changes the reflected facade")
	# The 24 m Madison test wall has six bays, twelve lites. Sample
	# individual lites well inside the frame, then return from a wider
	# view. A suite must hold its roller and circuit through a lens change.
	camera.position=Vector3(39,21,70)
	camera.size=32.0
	var close := await capture(1.0,0.0,0.8)
	camera.size=72.0
	var wide := await capture(1.0,0.0,0.8)
	camera.size=32.0
	var back := await capture(1.0,0.0,0.8)
	var varied := 0
	var drift := 0.0
	for level in range(3,9):
		var dark := 1.0
		var bright := 0.0
		for lite in 12:
			var probe := Vector3(28+2*lite,level*World.FLOOR_M+2.32,0)
			var pt := Vector2i(camera.unproject_position(probe))
			var a := close.get_pixelv(pt).get_luminance()
			bright=maxf(bright,a)
			dark=minf(dark,a)
			drift=maxf(drift,absf(back.get_pixelv(pt).get_luminance()-a))
		if bright-dark>0.025: varied+=1
	print("Office floors with varying lites ",varied," of 6, return drift ",drift)
	if varied<3 or drift>0.01 or wide.get_data()==close.get_data():
		push_error("Check office suite variation and repeatability across zoom")
		quit(1)
		return
	print("PASS Madison suite variation and lens return")
	quit()
