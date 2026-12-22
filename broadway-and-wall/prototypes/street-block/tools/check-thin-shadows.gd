extends SceneTree

# Thin mouldings leave the sun's far shadow layers, deep ones never do, and nothing changes close up.
#   godot --headless --path /tmp/godot-dev --script "$PWD/tools/check-thin-shadows.gd"
const World = preload("res://world.gd")
var failures := 0

func expect(ok: bool, label: String) -> void:
	if not ok:
		push_error(label)
		failures += 1

func _initialize() -> void:
	run.call_deferred()

func run() -> void:
	var cam := Camera3D.new()
	cam.keep_aspect = Camera3D.KEEP_WIDTH
	cam.fov = 72.0
	cam.far = 9000.0
	root.add_child(cam)
	var sun := DirectionalLight3D.new()
	sun.directional_shadow_mode = DirectionalLight3D.SHADOW_PARALLEL_4_SPLITS
	sun.directional_shadow_blend_splits = true
	sun.shadow_normal_bias = 1.4
	sun.directional_shadow_split_1 = 0.06
	sun.directional_shadow_split_2 = 0.18
	sun.directional_shadow_split_3 = 0.45
	var size := Vector2(2560,1440)
	var reach := func(far: float, atlas := 8192.0) -> float:
		sun.directional_shadow_max_distance = far
		return World.thin_shadow_reach(cam,sun,size,atlas)
	expect(reach.call(120.0)==INF,"at street level every box casts")
	expect(reach.call(1125.0)>200.0 and reach.call(1125.0)<520.0,"in the orbit view thin boxes stop casting past the near layers")
	expect(reach.call(1125.0,4096.0)<=reach.call(1125.0),"a coarser map drops them no later")
	sun.shadow_normal_bias = 0.0
	expect(reach.call(3000.0)==INF,"with no offset from the wall nothing is lost, so nothing is dropped")
	sun.shadow_normal_bias = 1.4
	sun.directional_shadow_mode = DirectionalLight3D.SHADOW_PARALLEL_2_SPLITS
	expect(reach.call(1125.0)==INF,"other shadow set-ups are left alone")
	sun.directional_shadow_mode = DirectionalLight3D.SHADOW_PARALLEL_4_SPLITS
	# boxes are kept apart by how far they stick out
	var mb = World.MB.new()
	mb.batch = true
	mb.box(0,Vector3.RIGHT,Vector3.UP,Vector3(0,0,0.1),Vector3.ZERO,Color.WHITE)
	mb.box(0,Vector3.RIGHT,Vector3.UP,Vector3(0,0,0.5),Vector3.ZERO,Color.WHITE)
	mb.box(2,Vector3(0.02,0,0),Vector3.UP,Vector3(0,0,0.02),Vector3.ZERO,Color.WHITE)
	expect(mb.boxes[0].size()==16 and mb.boxes[3].size()==16 and mb.boxes[8].size()==16 and mb.boxes[2].is_empty(),"thin, deep and fine boxes in their own lists")
	mb.box(0,Vector3(3,0,0),Vector3(0,0.05,0),Vector3(0,0,0.1),Vector3.ZERO,Color.WHITE)
	mb.box(0,Vector3(3,0,0),Vector3(0,0.05,0),Vector3(0,0,0.5),Vector3.ZERO,Color.WHITE)
	expect(mb.boxes[6].size()==16 and mb.boxes[3].size()==32,"a low course is fine, a deep one never is")
	var ultra := World.fine_reach(cam,size,2.0)
	expect(ultra>450.0 and ultra<600.0,"at Ultra fine boxes are drawn to about 530 m")
	expect(is_equal_approx(World.fine_reach(cam,size,1.0)*2.0,ultra),"half as far when half as many pixels are drawn")
	cam.fov = 20.0
	expect(World.fine_reach(cam,size,2.0)>3.0*ultra,"and much farther through the long lens")
	cam.fov = 72.0
	# near ones cast, far ones do not, and the switch puts all of them back
	var world := World.new()
	root.add_child(world)
	world.set_process(false)
	var nodes := []
	for z in [-50.0,-900.0]:
		var node := MeshInstance3D.new()
		node.mesh = BoxMesh.new()
		world.add_child(node)
		node.position.z = z
		nodes.append(node)
		world.thin_boxes.append([node,Vector3.ZERO,-1.0,false])
	sun.directional_shadow_max_distance = 1125.0
	world.step_thin_shadows(cam,sun,8192.0)
	expect(nodes[0].cast_shadow==1 and nodes[1].cast_shadow==0,"near casts, far does not")
	world.thin_cut = false
	world.step_thin_shadows(cam,sun,8192.0)
	expect(nodes[1].cast_shadow==1,"the switch restores every shadow")
	world.thin_cut = true
	cam.position.z = -880.0
	world.step_thin_shadows(cam,sun,8192.0)
	expect(nodes[0].cast_shadow==0 and nodes[1].cast_shadow==1,"and it follows the camera")
	world.thin_boxes[0][3] = true
	cam.position.z = 9000.0
	world.step_thin_shadows(cam,sun,8192.0)
	expect(not nodes[0].visible and nodes[1].visible,"a fine box far away is not drawn, any other is")
	world.fine_cut = false
	world.step_thin_shadows(cam,sun,8192.0)
	expect(nodes[0].visible,"the switch draws them all again")
	world.fine_cut = true
	nodes[0].free()
	cam.position.z = 0.0
	world.step_thin_shadows(cam,sun,8192.0)
	expect(world.thin_boxes.size()==1,"a rebuilt cell's boxes are forgotten")
	print("THIN SHADOWS failures=%d" % failures)
	quit(1 if failures else 0)
