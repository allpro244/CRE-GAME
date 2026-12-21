# With a display, run Godot --rendering-method gl_compatibility --resolution
# 640x400 --path PROJECT --script /absolute/path/to/check-window-daylight.gd.
# No sky probe or height field is bound. Only the room lighting can vary.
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
	camera.position=Vector3(52,21,70)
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
	quit()
