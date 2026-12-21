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
		var slots: Array = w.roof_clearance[id][0][2]
		for j in slots.size():
			for k in j:
				assert(not slots[j].intersects(slots[k]))
	assert(single and paired)
	w.free()
	print("PASS single and paired plant runs on 32 rotated roof plates")
	quit()
