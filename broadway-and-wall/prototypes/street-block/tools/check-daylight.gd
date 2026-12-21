# A linear mean must survive a mortar line at the centre of a photograph.
# Also exercise the service aisle on an oblique building without a GPU.
extends SceneTree

const World = preload("res://world.gd")

func _initialize() -> void:
	var layer := Image.create(1024,1024,false,Image.FORMAT_RGBA8)
	layer.fill(Color("333333"))
	layer.fill_rect(Rect2i(512,0,512,1024), Color("cccccc"))
	layer.fill_rect(Rect2i(510,0,4,1024), Color.BLACK)
	var expected := (Color("333333").srgb_to_linear().r+Color("cccccc").srgb_to_linear().r)*0.5
	assert(World.FAC.mean_albedo(layer).distance_to(Vector3.ONE*expected)<0.003)
	print("PASS wall texture linear mean")

	var w = World.new()
	var plate := PackedVector2Array([Vector2(-24,-15),Vector2(24,-15),Vector2(24,15),Vector2(-24,15)])
	var frame := Transform2D(0.61,Vector2(90,-75))
	var ring := frame*plate
	w.P={"buildings":[]}
	w.roofs_mat=ShaderMaterial.new()
	var paired := false
	var single := false
	for i in 32:
		var id := str(1000210000+i)
		var building := {"bbl":id,"height":12.0,"floors":3,"year":1999,"cls":"retail",
			"tone":0,"deco":"","base":0.0,"roof":1,"r2":ring}
		w.prop_xf.clear()
		w.prop_own.clear()
		w._roof_kit(building,ring)
		var banks := {}
		var cabinets := 0
		for group in w.prop_xf.rtu.values():
			for xf in group:
				var size: float = xf.basis.get_scale().x
				assert(size>=0.78 and size<=1.001)
				assert(is_equal_approx(xf.origin.y,12.0))
				var local := frame.affine_inverse()*Vector2(xf.origin.x,-xf.origin.z)
				assert(absf(local.x)<22.3 and absf(local.y)<14.0)
				banks[signf(local.y)]=true
				cabinets+=1
		assert(cabinets==5)
		if World._h(id+":spine")<0.5:
			assert(banks.size()==2)
			paired=true
		else:
			assert(banks.size()==1)
			single=true
		# Every triangle has the same maintenance strip, with the same
		# sign convention as deck_m in the roof shader (world Z is south).
		var mb := World.MB.new()
		w._roof(mb,ring,12.0,Color.WHITE,"concrete",1999,id,0,0)
		var plan: Array = w.roof_clearance[id][0]
		var aisle: Vector2 = plan[3]
		assert(Geometry2D.is_point_in_polygon(aisle,ring))
		var surface: Dictionary = mb.surf[w.roofs_mat]
		var angle: float = surface.uv2[0].y*TAU
		var deck_y := -Vector2(sin(angle),cos(angle)).dot(aisle)
		for uv in surface.uv: assert(is_equal_approx(uv.x,deck_y))
		var slots: Array = plan[2]
		for j in slots.size():
			for k in j:
				assert(not slots[j].intersects(slots[k]))
	assert(single and paired)
	# A twin condenser has two fan stacks in one batch, within the
	# service footprint of a single packaged unit. Never mix the models
	# across a bank, even after the orientation or lot id changes.
	var cooler := w._load_prop("res://kit/twin_cooler.glb")
	assert(cooler.size()==1 and cooler[0][0].get_surface_count()==1)
	var box: AABB = cooler[0][1]*cooler[0][0].get_aabb()
	assert(box.position.x>=-1.8 and box.end.x<=1.8 and box.position.z>=-1.0 and box.end.z<=1.0)
	assert(box.position.y>=-0.001 and box.end.y<1.8)
	var twins := 0
	for i in 32:
		var building := {"bbl":str(1000220000+i),"height":12.0,"floors":3,"year":1999,"cls":"office",
			"tone":0,"deco":"","base":0.0,"roof":1,"r2":ring}
		w.prop_xf.clear()
		w.prop_own.clear()
		w._roof_kit(building,ring)
		assert(w.prop_xf.has("rtu")!=w.prop_xf.has("twin_cooler"))
		if w.prop_xf.has("twin_cooler"): twins+=1
	assert(twins>0 and twins<32)
	print("PASS aligned walk pads, condenser clearance and per-building equipment")
	var banks := 0
	for i in 32:
		var building := {"bbl":str(1000230000+i),"height":29.0,"floors":8,"year":1999,"cls":"office",
			"tone":0,"deco":"","base":0.0,"roof":1,"r2":ring}
		w._block_families[building.bbl]="breuer"
		w.prop_xf.clear()
		w.prop_own.clear()
		w._roof_kit(building,ring)
		assert(w.prop_xf.has("air_bank")!=w.prop_xf.has("cooling_tower"))
		if w.prop_xf.has("air_bank"): banks+=1
	assert(banks>0 and banks<32)
	print("PASS ",banks," air-cooled banks on 32 rotated office roofs")
	w.free()
	print("PASS single and paired plant runs on 32 rotated roof plates")
	quit()
