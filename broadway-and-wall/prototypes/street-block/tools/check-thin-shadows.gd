extends SceneTree

# Thin mouldings leave the sun's far shadow layers, deep ones never do, and nothing changes close up.
#   godot --headless --path /tmp/godot-dev --script "$PWD/tools/check-thin-shadows.gd"
const World = preload("res://world.gd")
const PhotoLook = preload("res://photo_look.gd")
var failures := 0

func expect(ok: bool, label: String) -> void:
	if not ok:
		push_error(label)
		failures += 1

func _initialize() -> void:
	run.call_deferred()

func run() -> void:
	PhotoLook.on = false      # the look before; the new one's finer layers are at the end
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
	expect(mb.boxes[0].size()==16 and mb.boxes[3].size()==16 and mb.boxes[2].size()==16 and mb.boxes[5].is_empty(),"thin and deep boxes in their own lists")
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
		world.thin_boxes.append([node,Vector3.ZERO,-1.0])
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
	nodes[0].free()
	cam.position.z = 0.0
	world.step_thin_shadows(cam,sun,8192.0)
	expect(world.thin_boxes.size()==1,"a rebuilt cell's boxes are forgotten")
	# the new look's finer layers, as atmosphere.gd sets them: thin boxes cast all along a street, and none is drawn from the
	# air, where the map cannot hold so thin a shadow
	PhotoLook.on = true
	sun.directional_shadow_blend_splits = false
	sun.directional_shadow_pancake_size = 200.0
	sun.shadow_bias = 0.015
	sun.shadow_normal_bias = 1.2
	sun.directional_shadow_split_1 = 0.2
	sun.directional_shadow_split_2 = 0.32
	sun.directional_shadow_split_3 = 0.5
	expect(reach.call(120.0)==INF,"the new look, at street level: every box casts")
	expect(reach.call(300.0)>100.0,"the new look, over a block: thin boxes cast where the camera looks (%.0f m)" % reach.call(300.0))
	expect(reach.call(1125.0)==0.0,"the new look, from the air: no thin box is drawn into the map")
	# where its first three layers end (atmosphere.gd): from above the spot one looks at says that, along a street the nearest
	# ground in the picture does, or a walker in front of the eye has no shadow
	var ends := preload("res://atmosphere.gd").layer_ends
	expect(ends.call(400.0, 0.0) == PackedFloat32Array([200.0, 320.0, 500.0]), "no ground in the picture: by the spot alone")
	expect(ends.call(400.0, 130.0) == ends.call(400.0, 0.0), "from above nothing changes")
	for spot: float in [4.0, 40.0, 414.0, 659.0]:
		for from: float in [2.0, 21.0, 60.0]:
			var at: PackedFloat32Array = ends.call(spot, from)
			expect(at[0] < at[1] and at[1] < at[2] and at[2] <= 1.25 * spot, "each layer ends past the last (%s, %s: %s)" % [spot, from, at])
	expect(ends.call(414.0, 21.0)[0] < 60.0, "along a street the first layer is a short one (%.0f m)" % ends.call(414.0, 21.0)[0])
	sun.directional_shadow_mode = DirectionalLight3D.SHADOW_ORTHOGONAL
	sun.directional_shadow_max_distance = 594.0
	var one: Array = World.shadow_layers(cam,sun,size,8192.0)
	expect(one.size()==1 and one[0][0]>0.3 and one[0][0]<0.7 and one[0][1]==0.0,"from above there is one layer, with the map to itself (%s)" % [one])
	print("THIN SHADOWS failures=%d" % failures)
	quit(1 if failures else 0)
