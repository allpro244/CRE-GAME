# Generated architecture never changes the priced footprint. Exercise both
# ends of the scale and diagonal lots without requiring a saved city.
extends SceneTree
const World = preload("res://world.gd")

func _initialize() -> void:
	var w := World.new()
	w._load_finish_meshes()
	for part in ["SlabPier","SlabCoping","PairedBlade"]:
		var mesh: Mesh = w.finish_meshes[part]
		assert(mesh.get_surface_count()==1 and mesh.get_faces().size()<600)
	var slab := World._ring2([[0,0],[74,0],[74,16],[0,16]])
	var narrow := World._ring2([[0,0],[74,0],[74,7],[0,7]])
	var glass := World._ring2([[0,0],[55,0],[55,19],[0,19]])
	var tests := 0
	for levels in [5,10,15,25,35,50,70]:
		for family in World.FAC.FAMS:
			var b := {"bbl":"test","base":0.0,"floors":levels,"height":levels*3.55,"cls":"office","year":1986}
			var saved := b.duplicate(true)
			var template := slab.duplicate()
			var a: Dictionary = w._skyline_profile(b,slab,family)
			assert(a==w._skyline_profile(b,slab,family))
			assert(b==saved and slab==template)
			if levels==5: assert(a.is_empty())
			if a.get("part")=="TwinServices":
				assert(levels in [10,15] and a.pods.size()==2)
				for pod in a.pods:
					assert(pod[0].y==b.height)
					assert(absf(pod[0].x-37.0)+pod[2]*12.0<36.0 and pod[2]*5.5<7.0)
			tests+=1
	var office := {"bbl":"slab","cls":"office","base":0.0,"height":56.8,"year":1981}
	assert(w._skyline_profile(office,slab,"parkstone#pearl").part=="TwinServices")
	assert(w._skyline_profile(office,narrow,"parkstone#pearl").is_empty())
	var tower := {"bbl":"shaft","height":106.5,"base":71.0,"cls":"office","year":1996}
	var rake: Dictionary = w._skyline_profile(tower,glass,"fluted")
	assert(rake.part=="RakedGlass" and rake.blades and rake.shoulder>tower.base)
	for i in 4:
		var p: Vector3 = rake.rim[i]
		assert(p.y>=tower.height and p.y<tower.height+10.0)
		assert(Vector2(p.x,-p.z).is_equal_approx(glass[i]))
	w._glass_blades(glass[0],glass[1],71.0,106.5,rake,{"bay":3.0,"fh":3.55})
	for pair in w.finish_batch.PairedBlade:
		var xf: Transform3D = pair[0]
		assert(xf.origin.y==tower.base)
		assert(is_equal_approx((xf*Vector3.UP).y,w._rim_point(Vector2(xf.origin.x,-xf.origin.z),rake).y-0.22))
	w.free()
	print("PASS ",tests," family/height profile checks, kit bounds, service clearance and glass alignment")
	quit()
