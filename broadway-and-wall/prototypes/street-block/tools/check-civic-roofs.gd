# Civic roofs follow the decoration stream in citygen.mjs. Check both
# orientations and every steeple joint without loading a complete city.
extends SceneTree
const World = preload("res://world.gd")

func _initialize() -> void:
	var w = World.new()
	w.roofs_mat = ShaderMaterial.new()
	assert(World._civic_family(14.0)==World._civic_family(29.0))
	assert(World._civic_family(11.5)==World._civic_family(31.5))
	assert(World._civic_family(14.0)!=World._civic_family(11.5))
	var samples := [[3.1,4.4,7.4,5.0],[14.0,15.8,33.4,17.4],[11.5,13.2,25.4,13.2],
		[34.0,37.5,5.4,5.4],[37.5,41.0,1.6,1.6],[31.5,37.0,4.6,4.6],
		[37.0,42.0,2.9,2.9],[42.0,46.5,1.3,1.3],[18.0,24.0,3.2,3.2]]
	for sample in samples:
		var x: float = sample[2]/2
		var y: float = sample[3]/2
		var local := PackedVector2Array([Vector2(x,y),Vector2(-x,y),Vector2(-x,-y),Vector2(x,-y)])
		for angle in [0.0,0.61,1.7]:
			var frame := Transform2D(angle,Vector2(-243.1,291.2))
			var r := frame*local
			if angle>1.0: r.reverse()
			var b := {"r2":r,"base":sample[0],"height":sample[1]}
			var mb = World.MB.new()
			w._civic_roof(mb,b)
			var surface: Dictionary = mb.surf[w.roofs_mat]
			var peak := 0.0
			for v in surface.v:
				var point := frame.affine_inverse()*Vector2(v.x,-v.z)
				assert(absf(point.x)<=x+0.001 and absf(point.y)<=y+0.001)
				assert(v.y>=sample[0]-0.001)
				peak=maxf(v.y,peak)
			assert(is_equal_approx(peak,sample[1]))
			for i in range(0,surface.idx.size(),3):
				var a: int = surface.idx[i]
				var e: Vector3 = surface.v[surface.idx[i+1]]-surface.v[a]
				var f: Vector3 = surface.v[surface.idx[i+2]]-surface.v[a]
				assert(e.cross(f).dot(surface.n[a])<0.0)
	var tower := {"bbl":"office","height":104.0,"base":65.0,"cls":"office"}
	var wide := World._ring2([[0,0],[46,0],[46,18],[0,18]])
	var profile: Dictionary = w._skyline_profile(tower,wide,"fluted#steel")
	assert(profile.part=="OffsetPlant")
	assert(w._skyline_profile(tower,wide,"fluted#steel")==profile)
	var slim := World._ring2([[0,0],[46,0],[46,7],[0,7]])
	assert(w._skyline_profile(tower,slim,"fluted#steel").is_empty())
	w.free()
	print("PASS 27 civic roof fits, triangle winding, glass tower equipment and clearance")
	quit()
