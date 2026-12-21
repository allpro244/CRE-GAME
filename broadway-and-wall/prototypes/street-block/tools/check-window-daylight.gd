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
	# The same alley with a non-rectangular neighbour. Hold its height,
	# pigment and lighting fixed while changing only the fit.
	var elbow := World._ring2([[-10,-14],[16,-14],[16,-9],[116,-9],[116,-4],[-10,-4]])
	field.replace("across",[[elbow,48.0,Color(0.48,0.3,0.16),grid]])
	field.flush()
	var approximate := await capture(1.0,0.92,-0.8)
	wall.set_shader_parameter("has_city_boxes",true)
	var fitted := await capture(1.0,0.92,-0.8)
	wall.set_shader_parameter("has_city_boxes",false)
	if approximate.get_data()==fitted.get_data():
		push_error("Irregular wall plane had no visible effect")
		quit(1)
		return
	print("PASS fitted irregular wall changes the reflected facade")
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
	# Three copies of one office, viewed from the map. Force all three
	# finishes in turn. Each tower must match its own seed's choice
	# exactly and respond to a change of coating without moving a blind.
	var table: Array = wall.get_shader_parameter("fam_glazing")
	var filters: PackedVector3Array = wall.get_shader_parameter("glass_filters")
	var optics: PackedVector4Array = wall.get_shader_parameter("glass_optics")
	for name in world.style_info:
		var info: Dictionary = world.style_info[name]
		if not info.curtain and info.kind not in [World.FAC.K_RIBBON,World.FAC.K_MIDC]: continue
		var row: Vector4 = table[world.fam_id[name]]
		assert(row.x!=row.y and row.y!=row.z and row.x!=row.z)
		assert((row.w>0.0)==name.begins_with("terraces"))
		for slot in 3:
			var finish: String = World.FAC.GLASS_BY_DESIGN[name][slot]
			assert(filters[int(row[slot])]==World.FAC.GLAZING[finish][0])
			assert(optics[int(row[slot])]==World.FAC.GLAZING[finish][1])
	var offices := World.MB.new()
	for i in 3:
		var x := i*32.0
		var ring := World._ring2([[x,0],[x+28,0],[x+28,16],[x,16]])
		world._volume(offices,ring,0,49.7,"harbor",Color(0.5,0.5,0.5,0.1+0.4*i),false,false,true,0,1995,str(i),-1,true,false,false,true)
	block.mesh=offices.commit()
	camera.size=102.0
	camera.position=Vector3(46,25,180)
	var original := await capture(1.0,0.0,0.8)
	var fid: int = world.fam_id.harbor
	var row: Vector4 = table[fid]
	for i in 3:
		var forced := table.duplicate()
		forced[fid]=Vector4(row[i],row[i],row[i],0.0)
		wall.set_shader_parameter("fam_glazing",forced)
		var sample := await capture(1.0,0.0,0.8)
		for j in 3:
			var pt := Vector2i(camera.unproject_position(Vector3(14+32*j,25,0)))
			var area := Rect2i(pt-Vector2i(36,64),Vector2i(72,128))
			var same := original.get_region(area).get_data()==sample.get_region(area).get_data()
			if same!=(i==j):
				push_error("Incorrect glass finish at map scale for tower %d and coating %d" % [j,i])
				quit(1)
				return
	print("PASS glazing schedule, privacy aprons and three distinct stable coatings on the same facade")
	# Orthographic projection keeps the same lites the same size while
	# changing only viewing distance. Check suite contrast and round trip.
	wall.set_shader_parameter("fam_glazing",table)
	camera.size=34.0
	var spreads := []
	for distance in [32.0,220.0,32.0]:
		camera.position=Vector3(46,25,distance)
		var frame := await capture(1.0,0.0,0.8)
		var spread := 0.0
		for floor_index in range(4,11):
			var lo := 1.0
			var hi := 0.0
			for pane in 18:
				var at := Vector3(32.0+28.0*(pane+0.5)/18.0,floor_index*World.FLOOR_M+2.5,0)
				var value := frame.get_pixelv(Vector2i(camera.unproject_position(at))).get_luminance()
				lo=minf(lo,value)
				hi=maxf(hi,value)
			spread+=hi-lo
		spreads.append(spread/7.0)
	print("Harbor mean within-floor luminance range, near / far / return ",spreads)
	if spreads[0]<=0.01 or spreads[1]>=spreads[0] or absf(spreads[0]-spreads[2])>0.001:
		push_error("Check daylight shade visibility and distance filtering")
		quit(1)
		return
	quit()
