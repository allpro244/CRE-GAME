# Map depth, commercial roof slopes and Blender service envelopes.
extends SceneTree
const City = preload("res://city.gd")
const World = preload("res://world.gd")

func _initialize() -> void:
	run.call_deferred()

func run() -> void:
	var field := World.ReflectionField.new(Rect2(-384,-384,768,768))
	var lot := World._ring2([[1,1],[31,1],[31,18],[1,18]])
	var eye := Vector3(14,300,-7)
	assert(City._map_near(2,0)==0.1 and City._map_near(48,0)==0.1)
	assert(City._map_near(300,0)>2.0 and City._map_near(2300,0)==16.0)
	field.replace("a",[[lot,295.0]])
	field.flush()
	assert(City._map_near(eye.y,field.nearby_top(eye))==0.1)
	assert(field.nearby_top(Vector3(-20,300,-7))==295.0)
	assert(field.nearby_top(Vector3(-100,300,-7))==0.0)
	field.replace("a",[])
	field.flush()
	assert(field.nearby_top(eye)==0.0)
	print("PASS map near plane, tower across tile edge and demolition")
	var w := World.new()
	root.add_child(w)
	w.P={"buildings":[],"parcels":[]}
	w._make_materials()
	w._proc_props()
	var slots := {
		"shed_stair":Vector2(1.9,2.2), "monitor_stair":Vector2(1.9,2.2),
		"machine_room":Vector2(2.5,2.9), "intake_house":Vector2(2.5,2.9),
		"cooling_tower":Vector2(2.8,1.9), "air_bank":Vector2(2.8,1.9)
	}
	for kind in slots:
		var bounds := AABB()
		for part in w.prop_meshes[kind]:
			bounds=bounds.merge(part[1]*part[0].get_aabb())
		var limit: Vector2 = slots[kind]
		assert(bounds.position.x>=-limit.x and bounds.end.x<=limit.x)
		assert(bounds.position.z>=-limit.y and bounds.end.z<=limit.y)
		assert(bounds.position.y>=-0.001 and bounds.end.y>2.5)
		print("PASS ",kind," ",bounds)
	# The timber shell uses isolated staves. An inward quad reveals
	# the dark lining in one vertical stripe. Inspect the imported GLB.
	var corners := 0
	for part in w.prop_meshes.tank:
		var mesh: Mesh = part[0]
		if mesh.resource_name!="tank_timber": continue
		var arrays := mesh.surface_get_arrays(0)
		var xyz: PackedVector3Array = arrays[Mesh.ARRAY_VERTEX]
		var normal: PackedVector3Array = arrays[Mesh.ARRAY_NORMAL]
		for i in xyz.size():
			var radius := Vector2(xyz[i].x,xyz[i].z)
			if absf(xyz[i].y-3.10)<0.01:
				assert(radius.dot(Vector2(normal[i].x,normal[i].z))>1.7)
				corners+=1
	assert(corners==56)
	print("PASS 28 outward timber staves")
	var types := {}
	var modern := {}
	assert(w._access_kit("machine_room","waffle",1980)=="machine_room_precast")
	assert(w._access_kit("bulkhead","madison",1980)=="vented_stair")
	for i in 80:
		var lot_id := str(1000100000+i)
		var part := w._access_kit("bulkhead","brick",1920,lot_id)
		assert(part==w._access_kit("bulkhead","brick",1920,lot_id))
		assert(w._access_kit("machine_room","brick",1920,lot_id)=="machine_room")
		assert(w._access_kit("bulkhead","brick",1997,lot_id)!="shed_stair")
		types[part]=true
		modern[w._access_kit("machine_room","waffle",1980,lot_id)]=true
		modern[w._access_kit("bulkhead","madison",1980,lot_id)]=true
	for part in ["machine_room_precast","intake_house","vented_stair","monitor_stair"]:
		assert(modern.has(part))
	assert(types.has("shed_stair") and types.has("bulkhead"))
	for kind in ["sawtooth","factory_gable"]:
		for angle in [0.0,0.47,1.69]:
			var ring := Transform2D(angle,Vector2(35.0,19.0))*lot
			for reverse in [false,true]:
				if reverse: ring.reverse()
				var roof := World.MB.new()
				w._pitched(roof,ring,12.0,kind,3.5,Color.WHITE)
				var skin: Dictionary = roof.surf[w.roofs_mat]
				for i in skin.v.size():
					assert(skin.n[i].y>0.8 and skin.n[i].y<0.999)
					assert(roundi(skin.c[i].a*255.0)==7)
					var edge := Vector3(cos(skin.uv2[i].y*TAU),0,sin(skin.uv2[i].y*TAU))
					assert(absf(edge.dot(skin.n[i]))<0.001)
				for i in range(0,skin.idx.size(),3):
					var a: int = skin.idx[i]
					var b: Vector3 = skin.v[skin.idx[i+1]]-skin.v[a]
					var c: Vector3 = skin.v[skin.idx[i+2]]-skin.v[a]
					assert(b.cross(c).dot(skin.n[a])<0.0)
	print("PASS stair selection and 12 industrial roof fits, seam bearing, slope and winding")
	quit()
